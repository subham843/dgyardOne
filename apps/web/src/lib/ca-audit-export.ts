export interface CaAuditPackPayload {
  generatedAt: string;
  period: { from: string; to: string };
  gstr3b: {
    gstin: string;
    legalName: string;
    gstScheme: string;
    table3_1: Record<string, number>;
    table4_itc: Record<string, number>;
    taxPayable: Record<string, number>;
  };
  salesRegister: Array<Record<string, unknown>>;
  purchaseRegister: Array<Record<string, unknown>>;
  expenseRegister: Array<Record<string, unknown>>;
  outstandingDealers: Array<Record<string, unknown>>;
  stockValuation: Array<Record<string, unknown>>;
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildWorksheetXml(name: string, headers: string[], rows: Array<Array<unknown>>): string {
  const safeName = name.slice(0, 31).replace(/[\\/*?:\[\]]/g, '-');
  const headerXml = `<Row ss:StyleID="hdr">${headers
    .map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('')}</Row>`;
  const bodyXml = rows
    .map(
      (r) =>
        `<Row>${r
          .map((cell) => {
            const isNum = typeof cell === 'number' && Number.isFinite(cell);
            return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeXml(
              isNum ? cell : cell ?? '',
            )}</Data></Cell>`;
          })
          .join('')}</Row>`,
    )
    .join('');

  return `<Worksheet ss:Name="${escapeXml(safeName)}"><Table>${headerXml}${bodyXml}</Table></Worksheet>`;
}

export function downloadCaAuditWorkbook(pack: CaAuditPackPayload): void {
  if (typeof window === 'undefined') return;

  const summaryRows: Array<Array<unknown>> = [
    ['Company', pack.gstr3b.legalName || 'D.G.Yard One'],
    ['GSTIN', pack.gstr3b.gstin || 'Unregistered'],
    ['GST Scheme', pack.gstr3b.gstScheme],
    ['Period', `${pack.period.from} to ${pack.period.to}`],
    ['Generated At', new Date(pack.generatedAt).toLocaleString('en-IN')],
    ['--- GSTR-3B TABLE 3.1 (OUTWARD) ---', ''],
    ['Outward Taxable Supplies', pack.gstr3b.table3_1.outwardTaxableSupplies],
    ['Outward GST Total', pack.gstr3b.table3_1.outwardTaxTotal],
    ['Outward CGST', pack.gstr3b.table3_1.outwardCgst],
    ['Outward SGST', pack.gstr3b.table3_1.outwardSgst],
    ['Exempt / Nil Supplies', pack.gstr3b.table3_1.exemptZeroRatedSupplies],
    ['Reverse Charge (RCM) Liability', pack.gstr3b.table3_1.inwardRcmLiability],
    ['--- GSTR-3B TABLE 4 (ELIGIBLE ITC) ---', ''],
    ['Purchase Input Tax Credit', pack.gstr3b.table4_itc.purchaseInputTax],
    ['Expense Input Tax Credit', pack.gstr3b.table4_itc.expenseInputTax],
    ['ITC Reversed on Returns', pack.gstr3b.table4_itc.itcReversedReturns],
    ['Net Eligible ITC', pack.gstr3b.table4_itc.netEligibleItc],
    ['--- NET TAX PAYABLE ---', ''],
    ['Net Cash GST Payable', pack.gstr3b.taxPayable.netCashGstPayable],
    ['ITC Carry Forward', pack.gstr3b.taxPayable.itcCarryForward],
    ['Composition Tax (CMP-08)', pack.gstr3b.taxPayable.compositionTaxPayable],
  ];

  const worksheets = [
    buildWorksheetXml('GSTR-3B Summary', ['Metric', 'Value'], summaryRows),
    buildWorksheetXml(
      'Sales Register',
      ['Invoice #', 'Date', 'Party', 'GSTIN', 'Taxable', 'GST', 'Total', 'Paid'],
      pack.salesRegister.map((r) => [
        r.invoiceNumber,
        r.date,
        r.party,
        r.gstin,
        Number(r.taxable ?? 0),
        Number(r.tax ?? 0),
        Number(r.total ?? 0),
        Number(r.paid ?? 0),
      ]),
    ),
    buildWorksheetXml(
      'Purchase Register',
      ['Bill #', 'Supplier Inv #', 'Date', 'Supplier', 'GSTIN', 'Taxable', 'GST', 'Total', 'Paid'],
      pack.purchaseRegister.map((r) => [
        r.billNumber,
        r.supplierInvoice,
        r.date,
        r.supplier,
        r.gstin,
        Number(r.taxable ?? 0),
        Number(r.tax ?? 0),
        Number(r.total ?? 0),
        Number(r.paid ?? 0),
      ]),
    ),
    buildWorksheetXml(
      'Expense Register',
      ['Date', 'Category', 'Vendor', 'Bill #', 'GST ITC', 'Amount', 'Payment Mode'],
      pack.expenseRegister.map((r) => [
        r.date,
        r.category,
        r.vendor,
        r.billNumber,
        Number(r.tax ?? 0),
        Number(r.amount ?? 0),
        r.mode,
      ]),
    ),
    buildWorksheetXml(
      'Party Outstandings',
      ['Shop / Party Name', 'Mobile', 'Credit Limit', 'Outstanding Balance'],
      pack.outstandingDealers.map((d) => [
        d.shopName,
        d.mobile,
        Number(d.creditLimit ?? 0),
        Number(d.outstanding ?? 0),
      ]),
    ),
    buildWorksheetXml(
      'Stock Valuation',
      ['SKU', 'Product', 'Stock Qty', 'Cost Valuation', 'Retail Valuation'],
      pack.stockValuation.map((s) => [
        s.sku,
        s.name,
        Number(s.currentStock ?? 0),
        Number(s.costValuation ?? 0),
        Number(s.retailValuation ?? 0),
      ]),
    ),
  ];

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="hdr">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#312E81" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 ${worksheets.join('\n')}
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `CA-Audit-Pack-${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
