import {
  type InvoiceBusinessProfile,
  type InvoiceMarginPreset,
  type InvoiceOrientation,
  type InvoicePagePreset,
  resolvePageCssDimensions,
} from './invoice-print';

export type LedgerNormalSide = 'DR' | 'CR';

export interface LedgerPageSetup {
  preset: InvoicePagePreset;
  customWidthMm: number;
  customHeightMm: number;
  orientation: InvoiceOrientation;
  margin: InvoiceMarginPreset;
  showLogo: boolean;
}

export interface TallyLedgerEntry {
  id: string;
  date: string;
  particulars: string;
  vchType: string;
  vchNo: string;
  narration?: string | null;
  debit: number;
  credit: number;
  runningBalance: number;
}

export interface TallyLedgerData {
  title: string;
  accountName: string;
  accountMeta?: string | null;
  accountEmail?: string | null;
  accountPhone?: string | null;
  periodLabel?: string | null;
  normalSide: LedgerNormalSide;
  openingBalance: number;
  closingBalance: number;
  entries: TallyLedgerEntry[];
}

export function formatTallyDate(value: string): string {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTallyAmount(amount: number): string {
  return Math.abs(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function getBalanceSide(balance: number, normalSide: LedgerNormalSide): 'Dr' | 'Cr' {
  if (balance === 0) return normalSide === 'DR' ? 'Dr' : 'Cr';
  if (normalSide === 'DR') return balance >= 0 ? 'Dr' : 'Cr';
  return balance >= 0 ? 'Cr' : 'Dr';
}

export function formatTallyBalance(balance: number, normalSide: LedgerNormalSide): string {
  const side = getBalanceSide(balance, normalSide);
  return `₹${formatTallyAmount(balance)} ${side}`;
}

export function formatTallyVoucherType(raw: string | null | undefined): string {
  const map: Record<string, string> = {
    SALES_INVOICE: 'Sales',
    PAYMENT: 'Receipt',
    CREDIT_NOTE: 'Credit Note',
    PURCHASE_BILL: 'Purchase',
    SUPPLIER_PAYMENT: 'Payment',
    PURCHASE_RETURN: 'Debit Note',
    MANUAL_JOURNAL: 'Journal',
    OPENING_BALANCE: 'Opening',
    EXPENSE: 'Payment',
    CONTRA: 'Contra',
  };
  if (!raw) return 'Journal';
  return map[raw] ?? raw.replace(/_/g, ' ');
}

export function deriveTallyParticulars(
  vchTypeRaw: string,
  debit: number,
  credit: number,
  narration?: string | null,
): { label: string; sub: string | null } {
  const cleanType = formatTallyVoucherType(vchTypeRaw);
  const prefix = debit > 0 ? 'To' : 'By';
  let counterLedger = cleanType;

  if (vchTypeRaw === 'SALES_INVOICE') counterLedger = 'Sales Account';
  else if (vchTypeRaw === 'PAYMENT') counterLedger = 'Cash / Bank A/c';
  else if (vchTypeRaw === 'CREDIT_NOTE') counterLedger = 'Sales Return / Credit Note';
  else if (vchTypeRaw === 'PURCHASE_BILL') counterLedger = 'Purchase Account';
  else if (vchTypeRaw === 'SUPPLIER_PAYMENT') counterLedger = 'Cash / Bank A/c';
  else if (vchTypeRaw === 'PURCHASE_RETURN') counterLedger = 'Purchase Return / Debit Note';
  else if (narration && narration.trim()) {
    counterLedger = narration.trim();
  }

  return {
    label: `${prefix} ${counterLedger}`,
    sub: narration && narration.trim() && counterLedger !== narration.trim() ? narration.trim() : null,
  };
}

export function computeTallyTotals(ledger: TallyLedgerData) {
  const totalDebit = ledger.entries.reduce((s, e) => s + Number(e.debit || 0), 0);
  const totalCredit = ledger.entries.reduce((s, e) => s + Number(e.credit || 0), 0);
  const openingSide = getBalanceSide(ledger.openingBalance, ledger.normalSide);
  const closingSide = getBalanceSide(ledger.closingBalance, ledger.normalSide);
  const openingAbs = Math.abs(ledger.openingBalance);
  const closingAbs = Math.abs(ledger.closingBalance);

  const drWithOpen = totalDebit + (openingSide === 'Dr' ? openingAbs : 0);
  const crWithOpen = totalCredit + (openingSide === 'Cr' ? openingAbs : 0);
  const closingOnDr = closingSide === 'Cr' ? closingAbs : 0;
  const closingOnCr = closingSide === 'Dr' ? closingAbs : 0;
  const grandTotalDr = drWithOpen + closingOnDr;
  const grandTotalCr = crWithOpen + closingOnCr;

  return {
    totalDebit,
    totalCredit,
    openingSide,
    closingSide,
    openingAbs,
    closingAbs,
    closingOnDr,
    closingOnCr,
    grandTotal: Math.max(grandTotalDr, grandTotalCr),
  };
}

export function filterLedgerByDateRange(
  ledger: TallyLedgerData,
  fromDateStr?: string,
  toDateStr?: string,
): TallyLedgerData {
  const fromTrim = fromDateStr?.trim() || '';
  const toTrim = toDateStr?.trim() || '';
  if (!fromTrim && !toTrim) return ledger;

  const fromMs = fromTrim ? new Date(`${fromTrim}T00:00:00.000`).getTime() : null;
  const toMs = toTrim ? new Date(`${toTrim}T23:59:59.999`).getTime() : null;

  let periodOpening = ledger.openingBalance;
  const filteredEntries: TallyLedgerEntry[] = [];

  for (const entry of ledger.entries) {
    const t = new Date(entry.date).getTime();
    if (Number.isNaN(t)) {
      filteredEntries.push(entry);
      continue;
    }
    if (fromMs !== null && t < fromMs) {
      periodOpening = entry.runningBalance;
      continue;
    }
    if (toMs !== null && t > toMs) {
      continue;
    }
    filteredEntries.push(entry);
  }

  const periodClosing =
    filteredEntries.length > 0
      ? filteredEntries[filteredEntries.length - 1].runningBalance
      : periodOpening;

  const labelFrom = fromTrim ? formatTallyDate(`${fromTrim}T00:00:00.000`) : 'Start';
  const labelTo = toTrim ? formatTallyDate(`${toTrim}T00:00:00.000`) : 'Today';

  return {
    ...ledger,
    openingBalance: periodOpening,
    closingBalance: periodClosing,
    entries: filteredEntries,
    periodLabel: `${labelFrom} to ${labelTo}`,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const DEFAULT_PAGE_SETUP: LedgerPageSetup = {
  preset: 'A4',
  customWidthMm: 210,
  customHeightMm: 297,
  orientation: 'portrait',
  margin: 'normal',
  showLogo: true,
};

export function buildTallyLedgerPrintHtml(
  ledger: TallyLedgerData,
  business?: InvoiceBusinessProfile | null,
  setup: LedgerPageSetup = DEFAULT_PAGE_SETUP,
): string {
  const totals = computeTallyTotals(ledger);
  const pageCss = resolvePageCssDimensions({
    ...setup,
    showHsn: false,
    showFreeQty: false,
    showGstSplit: false,
    showTerms: true,
    copyLabel: '',
  });
  const company = business?.name?.trim() || 'D.G.Yard One';
  const addrParts = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((p) => Boolean(p && String(p).trim()))
    .join(', ');
  const logoHtml =
    setup.showLogo && business?.logoDataUrl
      ? `<div class="logo-box"><img src="${escapeHtml(business.logoDataUrl)}" alt="${escapeHtml(company)}" /></div>`
      : '';

  if (pageCss.isThermal) {
    const entriesHtml = ledger.entries
      .map((row) => {
        const amtStr =
          row.debit > 0
            ? `Dr ₹${formatTallyAmount(row.debit)}`
            : `Cr ₹${formatTallyAmount(row.credit)}`;
        return `
          <div class="th-entry">
            <div class="th-row"><span>${escapeHtml(formatTallyDate(row.date))} • ${escapeHtml(row.vchNo)}</span><strong>${escapeHtml(amtStr)}</strong></div>
            <div>${escapeHtml(row.particulars)} (${escapeHtml(row.vchType)})</div>
            ${row.narration ? `<div class="th-sub">${escapeHtml(row.narration)}</div>` : ''}
            <div class="th-bal">Bal: ${escapeHtml(formatTallyBalance(row.runningBalance, ledger.normalSide))}</div>
          </div>`;
      })
      .join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>&nbsp;</title>
  <style>
    @page { size: ${pageCss.cssSize}; margin: 0; }
    @page {
      @top-left { content: none; }
      @top-center { content: none; }
      @top-right { content: none; }
      @bottom-left { content: none; }
      @bottom-center { content: none; }
      @bottom-right { content: none; }
    }
    * { box-sizing: border-box; }
    body { font-family: monospace; color: #0f172a; margin: 0; padding: ${pageCss.marginCss}; font-size: 10.5px; line-height: 1.35; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .head { text-align: center; border-bottom: 1px dashed #64748b; padding-bottom: 6px; margin-bottom: 6px; }
    .logo-box img { max-height: 44px; max-width: 120px; object-fit: contain; margin-bottom: 4px; }
    .co-name { font-size: 13px; font-weight: 800; text-transform: uppercase; }
    .meta { font-size: 9.5px; }
    .badge { display: inline-block; border: 1px solid #0f172a; padding: 2px 6px; margin-top: 4px; font-size: 9.5px; font-weight: 800; }
    .sec { border-bottom: 1px dashed #64748b; padding: 5px 0; font-size: 10px; }
    .th-row { display: flex; justify-content: space-between; gap: 6px; }
    .th-entry { border-bottom: 1px dotted #cbd5e1; padding: 4px 0; font-size: 10px; }
    .th-sub { font-size: 9px; color: #475569; }
    .th-bal { text-align: right; font-weight: 700; font-size: 9.5px; }
    .foot { text-align: center; font-size: 9px; margin-top: 8px; color: #475569; }
  </style>
</head>
<body>
  <div class="head">
    ${logoHtml}
    <div class="co-name">${escapeHtml(company)}</div>
    ${business?.tagline ? `<div class="meta">${escapeHtml(business.tagline)}</div>` : ''}
    ${addrParts ? `<div class="meta">${escapeHtml(addrParts)}</div>` : ''}
    ${business?.phone ? `<div class="meta">Ph: ${escapeHtml(business.phone)}</div>` : ''}
    ${business?.gstin ? `<div class="meta"><strong>GSTIN: ${escapeHtml(business.gstin)}</strong></div>` : ''}
    <div class="badge">${escapeHtml(ledger.title)}</div>
  </div>
  <div class="sec">
    <div><strong>A/c:</strong> ${escapeHtml(ledger.accountName)}</div>
    ${ledger.accountMeta ? `<div class="meta">${escapeHtml(ledger.accountMeta)}</div>` : ''}
    <div class="meta">Period: ${escapeHtml(ledger.periodLabel || 'All Transactions')}</div>
    <div class="th-row" style="margin-top:4px;"><span>Opening Bal:</span><strong>${escapeHtml(formatTallyBalance(ledger.openingBalance, ledger.normalSide))}</strong></div>
  </div>
  <div>${entriesHtml || '<div class="sec">No voucher entries.</div>'}</div>
  <div class="sec">
    <div class="th-row"><span>Total Debit:</span><span>₹${formatTallyAmount(totals.totalDebit)}</span></div>
    <div class="th-row"><span>Total Credit:</span><span>₹${formatTallyAmount(totals.totalCredit)}</span></div>
    <div class="th-row" style="font-size:11.5px;margin-top:3px;"><strong>Closing Balance:</strong><strong>${escapeHtml(formatTallyBalance(ledger.closingBalance, ledger.normalSide))}</strong></div>
  </div>
  <div class="foot">D.G.Yard One • Universal Business ERP</div>
</body>
</html>`;
  }

  const openingDrHtml = totals.openingSide === 'Dr' && totals.openingAbs > 0 ? formatTallyAmount(totals.openingAbs) : '';
  const openingCrHtml = totals.openingSide === 'Cr' && totals.openingAbs > 0 ? formatTallyAmount(totals.openingAbs) : '';

  const rowsHtml = ledger.entries
    .map((row) => {
      const subHtml = row.narration
        ? `<div class="sub-note">${escapeHtml(row.narration)}</div>`
        : '';
      return `
        <tr>
          <td class="col-date">${escapeHtml(formatTallyDate(row.date))}</td>
          <td class="col-part">
            <div class="part-main">${escapeHtml(row.particulars)}</div>
            ${subHtml}
          </td>
          <td class="col-vtype">${escapeHtml(row.vchType)}</td>
          <td class="col-vno">${escapeHtml(row.vchNo)}</td>
          <td class="col-num">${row.debit > 0 ? formatTallyAmount(row.debit) : ''}</td>
          <td class="col-num">${row.credit > 0 ? formatTallyAmount(row.credit) : ''}</td>
          <td class="col-bal">${escapeHtml(formatTallyBalance(row.runningBalance, ledger.normalSide))}</td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>&nbsp;</title>
  <style>
    @page { size: ${pageCss.cssSize}; margin: 0; }
    @page {
      @top-left { content: none; }
      @top-center { content: none; }
      @top-right { content: none; }
      @bottom-left { content: none; }
      @bottom-center { content: none; }
      @bottom-right { content: none; }
    }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: ${pageCss.marginCss};
      font-size: 11px;
      line-height: 1.4;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      border: 1.5px solid #1e293b;
      padding: 14px;
    }
    .company-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 1.5px solid #1e293b;
      padding-bottom: 10px;
      margin-bottom: 10px;
      gap: 12px;
    }
    .company-brand {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      flex: 1;
    }
    .logo-box {
      width: 78px;
      height: 64px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 4px;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .logo-box img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .company-left { flex: 1; }
    .company-name {
      font-size: 17px;
      font-weight: 800;
      letter-spacing: -0.2px;
      text-transform: uppercase;
      color: #0f172a;
    }
    .company-tagline { font-size: 10.5px; color: #475569; margin-top: 1px; }
    .company-meta { font-size: 10.5px; color: #334155; margin-top: 2px; }
    .doc-badge {
      border: 1px solid #334155;
      padding: 4px 10px;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.6px;
      text-transform: uppercase;
      background: #f8fafc;
      white-space: nowrap;
    }
    .party-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      padding-bottom: 8px;
      margin-bottom: 8px;
      border-bottom: 1px solid #cbd5e1;
    }
    .party-lbl { font-size: 9.5px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .party-name { font-size: 14px; font-weight: 800; color: #0f172a; }
    .party-sub { font-size: 10.5px; color: #334155; margin-top: 1px; }
    .period-box { text-align: right; font-size: 10.5px; color: #334155; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 4px;
      font-size: 10.5px;
    }
    th, td {
      border: 1px solid #94a3b8;
      padding: 5px 7px;
      vertical-align: top;
    }
    thead th {
      background: #f1f5f9;
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      color: #1e293b;
      letter-spacing: 0.3px;
    }
    .col-date { width: 78px; white-space: nowrap; }
    .col-part { }
    .col-vtype { width: 76px; white-space: nowrap; }
    .col-vno { width: 88px; white-space: nowrap; font-weight: 600; }
    .col-num { width: 86px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .col-bal { width: 102px; text-align: right; white-space: nowrap; font-weight: 700; font-variant-numeric: tabular-nums; }
    .part-main { font-weight: 600; color: #0f172a; }
    .sub-note { font-size: 9.5px; color: #475569; margin-top: 1px; font-style: italic; }
    .row-opening td { background: #f8fafc; font-weight: 700; }
    .row-total td { background: #f8fafc; font-weight: 700; border-top: 1.5px solid #475569; }
    .row-closing td { font-weight: 700; color: #1e293b; }
    .row-grand td {
      background: #eef2ff;
      font-weight: 800;
      border-top: 1.5px solid #1e293b;
      border-bottom: 2px double #1e293b;
    }
    .footer-sign {
      margin-top: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      font-size: 10px;
      color: #475569;
    }
    .sign-line {
      text-align: right;
      min-width: 170px;
      border-top: 1px solid #64748b;
      padding-top: 4px;
      font-weight: 700;
      color: #0f172a;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="company-head">
      <div class="company-brand">
        ${logoHtml}
        <div class="company-left">
          <div class="company-name">${escapeHtml(company)}</div>
          ${business?.legalName && business.legalName !== business.name ? `<div class="company-tagline">${escapeHtml(business.legalName)}</div>` : ''}
          ${business?.tagline ? `<div class="company-tagline">${escapeHtml(business.tagline)}</div>` : ''}
          ${addrParts ? `<div class="company-meta">${escapeHtml(addrParts)}</div>` : ''}
          <div class="company-meta">
            ${business?.gstin ? `GSTIN: <strong>${escapeHtml(business.gstin)}</strong>` : ''}
            ${business?.gstin && business?.phone ? ' &nbsp;|&nbsp; ' : ''}
            ${business?.phone ? `Ph: ${escapeHtml(business.phone)}` : ''}
            ${business?.email ? ` &nbsp;|&nbsp; ${escapeHtml(business.email)}` : ''}
          </div>
        </div>
      </div>
      <div class="doc-badge">${escapeHtml(ledger.title)}</div>
    </div>

    <div class="party-bar">
      <div>
        <div class="party-lbl">Ledger Account</div>
        <div class="party-name">${escapeHtml(ledger.accountName)}</div>
        ${ledger.accountMeta ? `<div class="party-sub">${escapeHtml(ledger.accountMeta)}</div>` : ''}
      </div>
      <div class="period-box">
        <div><strong>Period:</strong> ${escapeHtml(ledger.periodLabel || 'All Transactions')}</div>
        <div><strong>Printed:</strong> ${escapeHtml(formatTallyDate(new Date().toISOString()))}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="col-date">Date</th>
          <th class="col-part">Particulars</th>
          <th class="col-vtype">Vch Type</th>
          <th class="col-vno">Vch No.</th>
          <th class="col-num">Debit (₹)</th>
          <th class="col-num">Credit (₹)</th>
          <th class="col-bal">Balance</th>
        </tr>
      </thead>
      <tbody>
        <tr class="row-opening">
          <td class="col-date">Opening</td>
          <td class="col-part">${totals.openingSide === 'Dr' ? 'To Opening Balance' : 'By Opening Balance'}</td>
          <td class="col-vtype">—</td>
          <td class="col-vno">—</td>
          <td class="col-num">${openingDrHtml}</td>
          <td class="col-num">${openingCrHtml}</td>
          <td class="col-bal">${escapeHtml(formatTallyBalance(ledger.openingBalance, ledger.normalSide))}</td>
        </tr>
        ${
          ledger.entries.length === 0
            ? '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:12px;">No vouchers recorded in this period.</td></tr>'
            : rowsHtml
        }
        <tr class="row-total">
          <td class="col-date"></td>
          <td class="col-part">Current Total</td>
          <td class="col-vtype"></td>
          <td class="col-vno"></td>
          <td class="col-num">${formatTallyAmount(totals.totalDebit)}</td>
          <td class="col-num">${formatTallyAmount(totals.totalCredit)}</td>
          <td class="col-bal"></td>
        </tr>
        <tr class="row-closing">
          <td class="col-date">Closing</td>
          <td class="col-part">${totals.closingSide === 'Dr' ? 'By Closing Balance c/f' : 'To Closing Balance c/f'}</td>
          <td class="col-vtype"></td>
          <td class="col-vno"></td>
          <td class="col-num">${totals.closingOnDr > 0 ? formatTallyAmount(totals.closingOnDr) : ''}</td>
          <td class="col-num">${totals.closingOnCr > 0 ? formatTallyAmount(totals.closingOnCr) : ''}</td>
          <td class="col-bal">${escapeHtml(formatTallyBalance(ledger.closingBalance, ledger.normalSide))}</td>
        </tr>
        <tr class="row-grand">
          <td class="col-date"></td>
          <td class="col-part">Grand Total</td>
          <td class="col-vtype"></td>
          <td class="col-vno"></td>
          <td class="col-num">${formatTallyAmount(totals.grandTotal)}</td>
          <td class="col-num">${formatTallyAmount(totals.grandTotal)}</td>
          <td class="col-bal">${escapeHtml(formatTallyBalance(ledger.closingBalance, ledger.normalSide))}</td>
        </tr>
      </tbody>
    </table>

    <div class="footer-sign">
      <div>Generated via D.G.Yard One • E. &amp; O.E.</div>
      <div class="sign-line">Authorised Signatory</div>
    </div>
  </div>
</body>
</html>`;
}

export function printTallyLedger(
  ledger: TallyLedgerData,
  business?: InvoiceBusinessProfile | null,
  setup: LedgerPageSetup = DEFAULT_PAGE_SETUP,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const html = buildTallyLedgerPrintHtml(ledger, business, setup);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const trigger = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };

  window.setTimeout(trigger, 180);
}
