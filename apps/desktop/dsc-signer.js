const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } = require('pdf-lib');

const SIGNATURE_MAX_BYTES = 16384; // 32768 hex chars handles large hardware token chains cleanly
const BYTERANGE_PLACEHOLDER_NUM = 9999999999;

function runPowerShellJson(script, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('Windows Certificate Store / USB DSC Token signing is supported on Windows PCs.'));
      return;
    }
    const tmpScript = path.join(
      os.tmpdir(),
      `dgyard-dsc-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`,
    );
    fs.writeFileSync(tmpScript, script, 'utf8');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmpScript],
      { windowsHide: false, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        try {
          fs.unlinkSync(tmpScript);
        } catch {
          // ignore cleanup failure
        }
        if (err) {
          const msg = (stderr || stdout || err.message || 'PowerShell signing error').trim();
          reject(new Error(msg));
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
}

async function listWindowsDscCertificates() {
  if (process.platform !== 'win32') {
    return { supported: false, certificates: [] };
  }

  const psScript = `
$ErrorActionPreference = 'Stop'
$now = Get-Date
$certs = Get-ChildItem -Path Cert:\\CurrentUser\\My | Where-Object { $_.HasPrivateKey -and $_.NotAfter -gt $now }
$list = @()
foreach ($c in $certs) {
  $provider = ''
  try {
    $rsa = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($c)
    if ($null -ne $rsa) {
      if ($rsa -is [System.Security.Cryptography.RSACng]) {
        $provider = $rsa.Key.Provider.Provider
      } elseif ($rsa.PSObject.Properties['CspKeyContainerInfo']) {
        $provider = $rsa.CspKeyContainerInfo.ProviderName
      }
    }
  } catch {}
  $isHw = ($provider -match 'ePass|ProxKey|WatchData|Token|Smart Card|SafeNet|Aladdin|Feitian|Gemalto|EnterSafe|TrustKey|Hyper')
  $cn = $c.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
  $issuerCn = $c.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $true)
  $list += [PSCustomObject]@{
    thumbprint = $c.Thumbprint
    commonName = $cn
    subject = $c.Subject
    issuer = $issuerCn
    serialNumber = $c.SerialNumber
    validFrom = $c.NotBefore.ToString('o')
    validTo = $c.NotAfter.ToString('o')
    providerName = $provider
    isHardwareToken = [bool]$isHw
  }
}
$list | Sort-Object -Property @{Expression='isHardwareToken';Descending=$true}, @{Expression='validTo';Descending=$true} | ConvertTo-Json -Depth 3
`;

  const raw = await runPowerShellJson(psScript, 20000);
  if (!raw) return { supported: true, certificates: [] };
  const parsed = JSON.parse(raw);
  const certificates = Array.isArray(parsed) ? parsed : [parsed];
  return { supported: true, certificates };
}

function formatPdfDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yr = date.getUTCFullYear();
  const mo = pad(date.getUTCMonth() + 1);
  const dy = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mm = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return `D:${yr}${mo}${dy}${hh}${mm}${ss}Z`;
}

/**
 * Adds an ISO 32000-1 /Type /Sig placeholder dictionary and AcroForm widget to an existing PDF.
 */
async function addSignaturePlaceholder(pdfBuffer, { reason, location, contactInfo, signerName } = {}) {
  const pdfDoc = await PDFDocument.load(pdfBuffer, { updateMetadata: false });
  const pages = pdfDoc.getPages();
  if (pages.length === 0) throw new Error('Cannot sign an empty PDF.');
  const firstPage = pages[0];

  const byteRangePlaceholder = PDFArray.withContext(pdfDoc.context);
  byteRangePlaceholder.push(PDFNumber.of(0));
  byteRangePlaceholder.push(PDFNumber.of(BYTERANGE_PLACEHOLDER_NUM));
  byteRangePlaceholder.push(PDFNumber.of(BYTERANGE_PLACEHOLDER_NUM));
  byteRangePlaceholder.push(PDFNumber.of(BYTERANGE_PLACEHOLDER_NUM));

  const sigDictMap = {
    Type: PDFName.of('Sig'),
    Filter: PDFName.of('Adobe.PPKLite'),
    SubFilter: PDFName.of('adbe.pkcs7.detached'),
    ByteRange: byteRangePlaceholder,
    Contents: PDFHexString.of('0'.repeat(SIGNATURE_MAX_BYTES * 2)),
    M: PDFString.of(formatPdfDate(new Date())),
  };
  if (signerName) sigDictMap.Name = PDFString.of(String(signerName).slice(0, 120));
  if (reason) sigDictMap.Reason = PDFString.of(String(reason).slice(0, 200));
  if (location) sigDictMap.Location = PDFString.of(String(location).slice(0, 120));
  if (contactInfo) sigDictMap.ContactInfo = PDFString.of(String(contactInfo).slice(0, 120));

  const signatureDict = pdfDoc.context.obj(sigDictMap);
  const signatureDictRef = pdfDoc.context.register(signatureDict);

  const widgetDict = pdfDoc.context.obj({
    Type: PDFName.of('Annot'),
    Subtype: PDFName.of('Widget'),
    FT: PDFName.of('Sig'),
    Rect: [0, 0, 0, 0],
    V: signatureDictRef,
    T: PDFString.of('Signature1'),
    F: 4,
    P: firstPage.ref,
  });
  const widgetRef = pdfDoc.context.register(widgetDict);

  const existingAnnots = firstPage.node.get(PDFName.of('Annots'));
  if (existingAnnots instanceof PDFArray) {
    existingAnnots.push(widgetRef);
  } else {
    firstPage.node.set(PDFName.of('Annots'), pdfDoc.context.obj([widgetRef]));
  }

  let acroForm = pdfDoc.catalog.get(PDFName.of('AcroForm'));
  if (!acroForm) {
    const acroDict = pdfDoc.context.obj({
      Fields: [widgetRef],
      SigFlags: 3,
    });
    pdfDoc.catalog.set(PDFName.of('AcroForm'), pdfDoc.context.register(acroDict));
  } else {
    const resolvedAcro = pdfDoc.context.lookup(acroForm);
    resolvedAcro.set(PDFName.of('SigFlags'), PDFNumber.of(3));
    const fields = resolvedAcro.get(PDFName.of('Fields'));
    if (fields instanceof PDFArray) {
      fields.push(widgetRef);
    } else {
      resolvedAcro.set(PDFName.of('Fields'), pdfDoc.context.obj([widgetRef]));
    }
  }

  const saved = await pdfDoc.save({ useObjectStreams: false });
  return Buffer.from(saved);
}

/**
 * Computes a detached PKCS#7/CMS SHA-256 signature using a Windows Cert:\CurrentUser\My certificate
 * (automatically triggers hardware USB Token PIN prompt if backed by ePass/ProxKey/SmartCard CSP).
 */
async function signBytesWithWindowsCert(bytesToSign, thumbprint) {
  const cleanThumb = String(thumbprint || '').replace(/[^a-f0-9]/gi, '').toUpperCase();
  if (!cleanThumb) throw new Error('Valid certificate thumbprint is required.');

  const tmpPayload = path.join(
    os.tmpdir(),
    `dgyard-sign-in-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`,
  );
  fs.writeFileSync(tmpPayload, bytesToSign);

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$cert = Get-Item -Path ("Cert:\\CurrentUser\\My\\" + '${cleanThumb}') -ErrorAction Stop
$bytes = [System.IO.File]::ReadAllBytes('${tmpPayload.replace(/'/g, "''")}')
$contentInfo = New-Object System.Security.Cryptography.Pkcs.ContentInfo -ArgumentList (,$bytes)
$cms = New-Object System.Security.Cryptography.Pkcs.SignedCms -ArgumentList $contentInfo, $true
$signer = New-Object System.Security.Cryptography.Pkcs.CmsSigner -ArgumentList $cert
$signer.DigestAlgorithm = New-Object System.Security.Cryptography.Oid "2.16.840.1.101.3.4.2.1"
$signer.IncludeOption = [System.Security.Cryptography.X509Certificates.X509IncludeOption]::WholeChain
$cms.ComputeSignature($signer, $false)
$encoded = $cms.Encode()
[Convert]::ToBase64String($encoded)
`;

  try {
    const b64 = await runPowerShellJson(psScript, 120000);
    if (!b64) throw new Error('Empty signature returned from Windows Certificate Store.');
    return Buffer.from(b64, 'base64');
  } finally {
    try {
      fs.unlinkSync(tmpPayload);
    } catch {
      // ignore cleanup error
    }
  }
}

async function signPdfBuffer(pdfBuffer, options) {
  const pdfWithPlaceholder = await addSignaturePlaceholder(pdfBuffer, options);
  const pdfLatin = pdfWithPlaceholder.toString('latin1');
  const brRegex = /\/ByteRange\s*\[\s*0\s+9999999999\s+9999999999\s+9999999999\s*\]/;
  const brMatch = brRegex.exec(pdfLatin);
  if (!brMatch) {
    throw new Error('Could not locate PDF signature ByteRange placeholder.');
  }
  const byteRangePos = brMatch.index;
  const placeholderLen = brMatch[0].length;

  const contentsMarker = Buffer.from('/Contents <');
  const contentsMarkerPos = pdfWithPlaceholder.indexOf(contentsMarker, byteRangePos);
  if (contentsMarkerPos === -1) {
    throw new Error('Could not locate PDF signature Contents placeholder.');
  }

  const contentsHexStart = contentsMarkerPos + '/Contents '.length; // includes leading '<'
  const contentsEnd = pdfWithPlaceholder.indexOf('>', contentsHexStart) + 1;
  const byteRange = [
    0,
    contentsHexStart,
    contentsEnd,
    pdfWithPlaceholder.length - contentsEnd,
  ];

  const byteRangeStr = `/ByteRange [${byteRange.join(' ')}]`;
  if (byteRangeStr.length > placeholderLen) {
    throw new Error('ByteRange exceeds placeholder allocation.');
  }
  const paddedByteRange = byteRangeStr.padEnd(placeholderLen, ' ');
  pdfWithPlaceholder.write(paddedByteRange, byteRangePos, 'ascii');

  const bytesToSign = Buffer.concat([
    pdfWithPlaceholder.subarray(byteRange[0], byteRange[0] + byteRange[1]),
    pdfWithPlaceholder.subarray(byteRange[2], byteRange[2] + byteRange[3]),
  ]);

  const customSignFn = options && typeof options.signFn === 'function' ? options.signFn : null;
  const derSig = customSignFn
    ? await customSignFn(bytesToSign)
    : await signBytesWithWindowsCert(bytesToSign, options.thumbprint);

  const hexCapacity = contentsEnd - contentsHexStart - 2; // inside '<' and '>'
  const hexSig = Buffer.from(derSig).toString('hex');
  if (hexSig.length > hexCapacity) {
    throw new Error(`Signature chain (${hexSig.length / 2} bytes) exceeds ${SIGNATURE_MAX_BYTES} byte limit.`);
  }

  const paddedHex = hexSig.padEnd(hexCapacity, '0');
  pdfWithPlaceholder.write(paddedHex, contentsHexStart + 1, 'ascii');
  return pdfWithPlaceholder;
}

module.exports = {
  listWindowsDscCertificates,
  addSignaturePlaceholder,
  signBytesWithWindowsCert,
  signPdfBuffer,
};
