const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const forge = require('node-forge');
const { PDFDocument } = require('pdf-lib');
const { addSignaturePlaceholder, signPdfBuffer } = require('./dsc-signer');

function createTestCertAndKey() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const attrs = [{ name: 'commonName', value: 'D.G.Yard One Test Signer' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { cert, privateKey: keys.privateKey };
}

test('signPdfBuffer embeds valid detached PKCS#7 signature covering exact ByteRange', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  page.drawText('Test GST Invoice INV-0001', { x: 40, y: 780, size: 16 });
  const rawPdf = Buffer.from(await doc.save());

  const placeholderPdf = await addSignaturePlaceholder(rawPdf, {
    signerName: 'Test Director',
    reason: 'Invoice Authentication',
    location: 'Mumbai',
  });
  assert.ok(placeholderPdf.includes('/Type /Sig'));
  assert.ok(placeholderPdf.includes('/SubFilter /adbe.pkcs7.detached'));

  const { cert, privateKey } = createTestCertAndKey();

  const signedPdf = await signPdfBuffer(rawPdf, {
    signerName: 'D.G.Yard One Test Signer',
    reason: 'GST Tax Invoice Certification',
    location: 'India',
    signFn: async (bytesToSign) => {
      const p7 = forge.pkcs7.createSignedData();
      p7.content = forge.util.createBuffer(bytesToSign.toString('binary'), 'raw');
      p7.addCertificate(cert);
      p7.addSigner({
        key: privateKey,
        certificate: cert,
        digestAlgorithm: forge.pki.oids.sha256,
        authenticatedAttributes: [
          { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
          { type: forge.pki.oids.messageDigest },
          { type: forge.pki.oids.signingTime, value: new Date() },
        ],
      });
      p7.sign({ detached: true });
      const derBytes = forge.asn1.toDer(p7.toAsn1()).getBytes();
      return Buffer.from(derBytes, 'binary');
    },
  });

  // Extract ByteRange and Contents directly from final PDF bytes
  const brMatch = signedPdf.toString('latin1').match(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/);
  assert.ok(brMatch, 'ByteRange must exist in signed PDF');
  const [b0, b1, b2, b3] = brMatch.slice(1).map(Number);
  assert.equal(b2 + b3, signedPdf.length);

  const hexSlice = signedPdf.subarray(b1 + 1, b2 - 1).toString('ascii');
  assert.match(hexSlice, /^[0-9a-f]+$/i);

  // Verify ByteRange integrity using Windows .NET SignedCms if on Windows
  if (process.platform === 'win32') {
    const derTrimmedHex = hexSlice.replace(/(00)+$/, '');
    const sigBuf = Buffer.from(derTrimmedHex.length % 2 === 0 ? derTrimmedHex : `${derTrimmedHex}0`, 'hex');
    const signedBytes = Buffer.concat([
      signedPdf.subarray(b0, b0 + b1),
      signedPdf.subarray(b2, b2 + b3),
    ]);

    const tmpData = path.join(os.tmpdir(), `dgyard-ver-data-${Date.now()}.bin`);
    const tmpSig = path.join(os.tmpdir(), `dgyard-ver-sig-${Date.now()}.p7s`);
    fs.writeFileSync(tmpData, signedBytes);
    fs.writeFileSync(tmpSig, sigBuf);
    try {
      const out = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `Add-Type -AssemblyName System.Security; $ci = New-Object System.Security.Cryptography.Pkcs.ContentInfo -ArgumentList (,[System.IO.File]::ReadAllBytes('${tmpData}')); $cms = New-Object System.Security.Cryptography.Pkcs.SignedCms -ArgumentList $ci, $true; $cms.Decode([System.IO.File]::ReadAllBytes('${tmpSig}')); $cms.CheckSignature($true); 'VERIFIED'`,
        ],
        { encoding: 'utf8' },
      );
      assert.match(out, /VERIFIED/);
    } finally {
      fs.unlinkSync(tmpData);
      fs.unlinkSync(tmpSig);
    }
  }
});
