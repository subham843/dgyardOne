import type { InvoiceBusinessProfile } from './invoice-print';

export type TallyNormalSide = 'DR' | 'CR';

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
  periodLabel?: string | null;
  normalSide: TallyNormalSide;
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

export function getBalanceSide(balance: number, normalSide: TallyNormalSide): 'Dr' | 'Cr' {
  if (balance === 0) return normalSide === 'DR' ? 'Dr' : 'Cr';
  if (normalSide === 'DR') return balance >= 0 ? 'Dr' : 'Cr';
  return balance >= 0 ? 'Cr' : 'Dr';
}

export function formatTallyBalance(balance: number, normalSide: TallyNormalSide): string {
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

  // Tally balances total Dr == total Cr when Opening Balance + Closing c/f are included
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

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildTallyLedgerPrintHtml(
  ledger: TallyLedgerData,
  business?: InvoiceBusinessProfile | null,
): string {
  const totals = computeTallyTotals(ledger);
  const company = business?.name?.trim() || 'CosmoTrack ERP';
  const addrParts = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((p) => Boolean(p && String(p).trim()))
    .join(', ');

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
  <title>${escapeHtml(ledger.accountName)} - ${escapeHtml(ledger.title)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.4;
      background: #ffffff;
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
    .company-left { flex: 1; }
    .company-name {
      font-size: 17px;
      font-weight: 800;
      letter-spacing: -0.2px;
      text-transform: uppercase;
      color: #0f172a;
    }
    .company-meta { font-size: 10.5px; color: #334155; margin-top: 2px; }
    .doc-badge {
      border: 1px solid #334155;
      padding: 4px 10px;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.6px;
      text-transform: uppercase;
      background: #f8fafc;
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
      <div class="company-left">
        <div class="company-name">${escapeHtml(company)}</div>
        ${addrParts ? `<div class="company-meta">${escapeHtml(addrParts)}</div>` : ''}
        <div class="company-meta">
          ${business?.gstin ? `GSTIN: <strong>${escapeHtml(business.gstin)}</strong>` : ''}
          ${business?.gstin && business?.phone ? ' &nbsp;|&nbsp; ' : ''}
          ${business?.phone ? `Ph: ${escapeHtml(business.phone)}` : ''}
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
          <td class="col-part">Total (Tallied)</td>
          <td class="col-vtype"></td>
          <td class="col-vno"></td>
          <td class="col-num">${formatTallyAmount(totals.grandTotal)}</td>
          <td class="col-num">${formatTallyAmount(totals.grandTotal)}</td>
          <td class="col-bal">${escapeHtml(formatTallyBalance(ledger.closingBalance, ledger.normalSide))}</td>
        </tr>
      </tbody>
    </table>

    <div class="footer-sign">
      <div>Generated via CosmoTrack ERP • Power By D.G.Yard • E. &amp; O.E.</div>
      <div class="sign-line">Authorised Signatory</div>
    </div>
  </div>
</body>
</html>`;
}

export function printTallyLedger(
  ledger: TallyLedgerData,
  business?: InvoiceBusinessProfile | null,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const html = buildTallyLedgerPrintHtml(ledger, business);

  // Use hidden iframe so popup blockers never stop Ledger printing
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
