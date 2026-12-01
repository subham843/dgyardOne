import { existsSync } from 'fs';
import { resolve } from 'path';
import { PrismaClient, UserRoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

for (const envPath of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
    break;
  }
}

const prisma = new PrismaClient();

async function nextSeq(businessId: string, docType: string, prefix: string): Promise<string> {
  const seq = await prisma.documentSequence.upsert({
    where: { businessId_docType: { businessId, docType } },
    update: { lastNumber: { increment: 1 } },
    create: { businessId, docType, prefix, lastNumber: 1 },
  });
  return `${seq.prefix}${String(seq.lastNumber).padStart(5, '0')}`;
}

async function main() {
  const business = await prisma.business.findFirst({
    include: {
      branches: { where: { isDefault: true }, take: 1 },
      godowns: { where: { isDefault: true }, take: 1 },
      roles: true,
    },
  });

  if (!business || !business.branches[0] || !business.godowns[0]) {
    throw new Error('Run base prisma:seed first before seeding test data.');
  }

  const businessId = business.id;
  const branchId = business.branches[0].id;
  const godownId = business.godowns[0].id;
  const roleByCode = new Map(business.roles.map((r) => [r.code, r.id]));

  const existingSuppliers = await prisma.supplier.count({ where: { businessId } });
  if (existingSuppliers > 0) {
    console.log('Test data already seeded (suppliers exist). Skipping duplicate insertion.');
    return;
  }

  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const todayDateOnly = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
  const daysFromNow = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d;
  };

  // 1. Staff Members (All Roles)
  const testPassHash = await bcrypt.hash('Test@1234', 10);
  const staffDefs: Array<{
    name: string;
    mobile: string;
    role: UserRoleCode;
    empCode: string;
    designation: string;
    consent: boolean;
  }> = [
    {
      name: 'Ramesh Gupta',
      mobile: '9876543211',
      role: 'ACCOUNTANT',
      empCode: 'EMP-002',
      designation: 'Senior Accountant',
      consent: false,
    },
    {
      name: 'Priya Sharma',
      mobile: '9876543212',
      role: 'SALES_MANAGER',
      empCode: 'EMP-003',
      designation: 'Area Sales Manager',
      consent: true,
    },
    {
      name: 'Neha Verma',
      mobile: '9876543213',
      role: 'TELECALLER',
      empCode: 'EMP-004',
      designation: 'Order Booking Telecaller',
      consent: false,
    },
    {
      name: 'Amit Kumar',
      mobile: '9876543214',
      role: 'SALES_REP',
      empCode: 'EMP-005',
      designation: 'Field Sales Executive',
      consent: true,
    },
    {
      name: 'Vikash Yadav',
      mobile: '9876543215',
      role: 'SALES_REP',
      empCode: 'EMP-006',
      designation: 'Field Sales Executive',
      consent: true,
    },
    {
      name: 'Suresh Patel',
      mobile: '9876543216',
      role: 'STORE_MANAGER',
      empCode: 'EMP-007',
      designation: 'Godown Incharge',
      consent: false,
    },
  ];

  const memberByRole = new Map<string, string>();
  const ownerMember = await prisma.businessMember.findFirst({
    where: { businessId, role: { code: 'OWNER' } },
  });
  if (ownerMember) memberByRole.set('OWNER', ownerMember.id);

  const salesReps: string[] = [];
  for (const s of staffDefs) {
    const profile = await prisma.profile.upsert({
      where: { mobile: s.mobile },
      update: {},
      create: {
        fullName: s.name,
        mobile: s.mobile,
        passwordHash: testPassHash,
        isActive: true,
      },
    });
    const member = await prisma.businessMember.upsert({
      where: { businessId_profileId: { businessId, profileId: profile.id } },
      update: {},
      create: {
        businessId,
        profileId: profile.id,
        roleId: roleByCode.get(s.role)!,
        branchId,
        godownId,
        employeeCode: s.empCode,
        designation: s.designation,
        locationConsent: s.consent,
        isActive: true,
      },
    });
    memberByRole.set(s.role, member.id);
    if (s.role === 'SALES_REP') salesReps.push(member.id);
  }

  // 2. Companies, Brands, Categories, Units
  const hul = await prisma.company.create({ data: { businessId, name: 'Hindustan Unilever' } });
  const lorealCo = await prisma.company.create({ data: { businessId, name: "L'Oreal India" } });
  const himalayaCo = await prisma.company.create({ data: { businessId, name: 'Himalaya Wellness' } });

  const lakme = await prisma.brand.create({ data: { businessId, name: 'Lakme', companyId: hul.id } });
  const ponds = await prisma.brand.create({ data: { businessId, name: "Pond's", companyId: hul.id } });
  const garnier = await prisma.brand.create({ data: { businessId, name: 'Garnier', companyId: lorealCo.id } });
  const loreal = await prisma.brand.create({ data: { businessId, name: "L'Oreal Paris", companyId: lorealCo.id } });
  const himalaya = await prisma.brand.create({ data: { businessId, name: 'Himalaya', companyId: himalayaCo.id } });

  const catSkin = await prisma.category.create({ data: { businessId, name: 'Skincare' } });
  const catMakeup = await prisma.category.create({ data: { businessId, name: 'Makeup' } });
  const catHair = await prisma.category.create({ data: { businessId, name: 'Hair Care' } });
  const subSerum = await prisma.category.create({ data: { businessId, name: 'Serums', parentId: catSkin.id } });
  const subLip = await prisma.category.create({ data: { businessId, name: 'Lipsticks', parentId: catMakeup.id } });

  const pcsUnit = await prisma.unit.findUnique({
    where: { businessId_shortCode: { businessId, shortCode: 'PCS' } },
  });

  // 3. Products
  const productData = [
    {
      name: 'Lakme 9to5 Primer Matte Lipstick',
      sku: 'LKM-LIP-01',
      barcode: '890103085101',
      hsnCode: '3304',
      companyId: hul.id,
      brandId: lakme.id,
      categoryId: catMakeup.id,
      subcategoryId: subLip.id,
      purchasePrice: 280,
      dealerPrice: 340,
      sellingPrice: 380,
      mrp: 450,
      minStockLevel: 15,
      initialQty: 60,
      batchNo: 'LKM-B2611',
      expiryDays: 400,
    },
    {
      name: 'Lakme Eyeconic Kajal Twin Pack',
      sku: 'LKM-KAJ-02',
      barcode: '890103085102',
      hsnCode: '3304',
      companyId: hul.id,
      brandId: lakme.id,
      categoryId: catMakeup.id,
      subcategoryId: null,
      purchasePrice: 110,
      dealerPrice: 135,
      sellingPrice: 150,
      mrp: 199,
      minStockLevel: 20,
      initialQty: 80,
      batchNo: 'LKM-K2610',
      expiryDays: 25, // Triggers Near Expiry Alert
    },
    {
      name: 'Garnier Vitamin C Bright Serum 30ml',
      sku: 'GRN-SER-03',
      barcode: '890152640103',
      hsnCode: '3304',
      companyId: lorealCo.id,
      brandId: garnier.id,
      categoryId: catSkin.id,
      subcategoryId: subSerum.id,
      purchasePrice: 310,
      dealerPrice: 375,
      sellingPrice: 420,
      mrp: 549,
      minStockLevel: 10,
      initialQty: 45,
      batchNo: 'GRN-S2611',
      expiryDays: 320,
    },
    {
      name: "Pond's Bright Beauty Face Wash 100g",
      sku: 'PND-FW-04',
      barcode: '890103085104',
      hsnCode: '3304',
      companyId: hul.id,
      brandId: ponds.id,
      categoryId: catSkin.id,
      subcategoryId: null,
      purchasePrice: 120,
      dealerPrice: 145,
      sellingPrice: 165,
      mrp: 199,
      minStockLevel: 25,
      initialQty: 90,
      batchNo: 'PND-F2611',
      expiryDays: 280,
    },
    {
      name: "L'Oreal Paris Total Repair 5 Shampoo 340ml",
      sku: 'LOR-SHP-05',
      barcode: '890152640105',
      hsnCode: '3305',
      companyId: lorealCo.id,
      brandId: loreal.id,
      categoryId: catHair.id,
      subcategoryId: null,
      purchasePrice: 220,
      dealerPrice: 265,
      sellingPrice: 295,
      mrp: 369,
      minStockLevel: 12,
      initialQty: 40,
      batchNo: 'LOR-H2611',
      expiryDays: 500,
    },
    {
      name: 'Himalaya Purifying Neem Face Wash 150ml',
      sku: 'HIM-NFW-06',
      barcode: '890113850106',
      hsnCode: '3304',
      companyId: himalayaCo.id,
      brandId: himalaya.id,
      categoryId: catSkin.id,
      subcategoryId: null,
      purchasePrice: 105,
      dealerPrice: 130,
      sellingPrice: 145,
      mrp: 185,
      minStockLevel: 30,
      initialQty: 12, // Below minStockLevel -> Triggers Low Stock Alert
      batchNo: 'HIM-N2609',
      expiryDays: 210,
    },
  ];

  const createdProducts: Array<{
    id: string;
    name: string;
    purchasePrice: number;
    dealerPrice: number;
    batchId: string;
  }> = [];

  for (const pd of productData) {
    const product = await prisma.product.create({
      data: {
        businessId,
        name: pd.name,
        sku: pd.sku,
        barcode: pd.barcode,
        hsnCode: pd.hsnCode,
        companyId: pd.companyId,
        brandId: pd.brandId,
        categoryId: pd.categoryId,
        subcategoryId: pd.subcategoryId,
        unitId: pcsUnit?.id ?? null,
        taxPercent: 18,
        purchasePrice: pd.purchasePrice,
        dealerPrice: pd.dealerPrice,
        sellingPrice: pd.sellingPrice,
        mrp: pd.mrp,
        minStockLevel: pd.minStockLevel,
        trackBatches: true,
      },
    });

    const batch = await prisma.productBatch.create({
      data: {
        businessId,
        productId: product.id,
        batchNumber: pd.batchNo,
        manufacturingDate: daysFromNow(-60),
        expiryDate: daysFromNow(pd.expiryDays),
        purchaseCost: pd.purchasePrice,
      },
    });

    await prisma.inventoryBalance.create({
      data: {
        businessId,
        godownId,
        productId: product.id,
        batchId: batch.id,
        quantity: pd.initialQty,
      },
    });

    await prisma.stockMovement.create({
      data: {
        businessId,
        godownId,
        productId: product.id,
        batchId: batch.id,
        movementType: 'PURCHASE_IN',
        quantityDelta: pd.initialQty,
        referenceType: 'GOODS_RECEIPT',
        remarks: 'Initial test stock receipt',
      },
    });

    createdProducts.push({
      id: product.id,
      name: product.name,
      purchasePrice: pd.purchasePrice,
      dealerPrice: pd.dealerPrice,
      batchId: batch.id,
    });
  }

  // 4. Suppliers + Purchase Orders + GRN + Purchase Bills + Payment
  const sup1 = await prisma.supplier.create({
    data: {
      businessId,
      name: 'Shree Balaji Beauty Agencies',
      contactPerson: 'Rajesh Agrawal',
      mobile: '9835011221',
      gstin: '10AABCS1429B1Z5',
      city: 'Patna',
      state: 'Bihar',
      openingBalance: 5000,
    },
  });
  const sup2 = await prisma.supplier.create({
    data: {
      businessId,
      name: 'Metro Cosmetic Hub',
      contactPerson: 'Anil Sinha',
      mobile: '9835011222',
      gstin: '20AAACM8812C1Z9',
      city: 'Ranchi',
      state: 'Jharkhand',
      openingBalance: 0,
    },
  });
  await prisma.supplier.create({
    data: {
      businessId,
      name: 'Aone Wellness Distributors',
      contactPerson: 'Manoj Verma',
      mobile: '9835011223',
      city: 'Kolkata',
      state: 'West Bengal',
      openingBalance: 2500,
    },
  });

  const poNum = await nextSeq(businessId, 'PURCHASE_ORDER', 'PO-');
  const po1 = await prisma.purchaseOrder.create({
    data: {
      businessId,
      branchId,
      supplierId: sup1.id,
      poNumber: poNum,
      orderDate: daysFromNow(-2),
      status: 'RECEIVED',
      totalAmount: 30208,
      items: {
        create: [
          {
            productId: createdProducts[0].id,
            quantity: 60,
            rate: 280,
            taxPercent: 18,
            totalAmount: 19824,
          },
          {
            productId: createdProducts[1].id,
            quantity: 80,
            rate: 110,
            taxPercent: 18,
            totalAmount: 10384,
          },
        ],
      },
    },
  });

  const grnNum = await nextSeq(businessId, 'GOODS_RECEIPT', 'GRN-');
  const grn1 = await prisma.goodsReceipt.create({
    data: {
      businessId,
      godownId,
      supplierId: sup1.id,
      purchaseOrderId: po1.id,
      grnNumber: grnNum,
      receivedDate: now,
      items: {
        create: [
          {
            productId: createdProducts[0].id,
            batchNumber: 'LKM-B2611',
            receivedQty: 60,
            unitCost: 280,
          },
          {
            productId: createdProducts[1].id,
            batchNumber: 'LKM-K2610',
            receivedQty: 80,
            unitCost: 110,
          },
        ],
      },
    },
  });

  const pb1Num = await nextSeq(businessId, 'PURCHASE_BILL', 'PB-');
  const pb1 = await prisma.purchaseBill.create({
    data: {
      businessId,
      branchId,
      supplierId: sup1.id,
      goodsReceiptId: grn1.id,
      billNumber: pb1Num,
      supplierInvoiceNumber: 'SBBA/26-27/104',
      purchaseDate: now,
      subtotal: 25600,
      discountAmount: 0,
      taxAmount: 4608,
      totalAmount: 30208,
      paidAmount: 15000,
      status: 'PARTIALLY_PAID',
      items: {
        create: [
          {
            productId: createdProducts[0].id,
            batchNumber: 'LKM-B2611',
            quantity: 60,
            purchaseRate: 280,
            taxAmount: 3024,
            totalAmount: 19824,
          },
          {
            productId: createdProducts[1].id,
            batchNumber: 'LKM-K2610',
            quantity: 80,
            purchaseRate: 110,
            taxAmount: 1584,
            totalAmount: 10384,
          },
        ],
      },
    },
  });

  const pb2Num = await nextSeq(businessId, 'PURCHASE_BILL', 'PB-');
  await prisma.purchaseBill.create({
    data: {
      businessId,
      branchId,
      supplierId: sup2.id,
      billNumber: pb2Num,
      supplierInvoiceNumber: 'MCH/26/889',
      purchaseDate: daysFromNow(-1),
      subtotal: 22750,
      discountAmount: 0,
      taxAmount: 4095,
      totalAmount: 26845,
      paidAmount: 0,
      status: 'POSTED',
      items: {
        create: [
          {
            productId: createdProducts[2].id,
            batchNumber: 'GRN-S2611',
            quantity: 45,
            purchaseRate: 310,
            taxAmount: 2511,
            totalAmount: 16461,
          },
          {
            productId: createdProducts[4].id,
            batchNumber: 'LOR-H2611',
            quantity: 40,
            purchaseRate: 220,
            taxAmount: 1584,
            totalAmount: 10384,
          },
        ],
      },
    },
  });

  const spNum = await nextSeq(businessId, 'SUPPLIER_PAYMENT', 'SP-');
  await prisma.supplierPayment.create({
    data: {
      businessId,
      supplierId: sup1.id,
      paymentNumber: spNum,
      paymentDate: now,
      paymentMode: 'BANK_TRANSFER',
      amount: 15000,
      referenceNo: 'NEFT8823410',
      remarks: `Part payment against ${pb1.billNumber}`,
    },
  });

  // 5. Dealers
  const dealer1 = await prisma.dealer.create({
    data: {
      businessId,
      name: 'Sunita Devi',
      shopName: 'Rani Shringar Mahal',
      mobile: '9934100101',
      category: 'Cosmetic Store',
      gstin: '10AABCR1111A1Z2',
      creditLimit: 50000,
      openingBalance: 3500,
      assignedSalespersonId: salesReps[0],
      addresses: {
        create: { address: 'Main Road, Kankarbagh', city: 'Patna', state: 'Bihar', pinCode: '800020', isPrimary: true },
      },
    },
  });

  const dealer2 = await prisma.dealer.create({
    data: {
      businessId,
      name: 'Kiran Kumari',
      shopName: 'Glamour Beauty Corner',
      mobile: '9934100102',
      category: 'Beauty Parlour',
      creditLimit: 35000,
      openingBalance: 0,
      assignedSalespersonId: salesReps[0],
      addresses: {
        create: { address: 'Boring Road Crossing', city: 'Patna', state: 'Bihar', pinCode: '800001', isPrimary: true },
      },
    },
  });

  const dealer3 = await prisma.dealer.create({
    data: {
      businessId,
      name: 'Deepak Kumar',
      shopName: 'Nisha Cosmetic & Parlour',
      mobile: '9934100103',
      category: 'Retailer',
      creditLimit: 25000,
      openingBalance: 1200,
      assignedSalespersonId: salesReps[1] ?? salesReps[0],
      addresses: {
        create: { address: 'Bailey Road', city: 'Patna', state: 'Bihar', pinCode: '800014', isPrimary: true },
      },
    },
  });

  const dealer4 = await prisma.dealer.create({
    data: {
      businessId,
      name: 'Santosh Sahu',
      shopName: 'Mahalaxmi General Store',
      mobile: '9934100104',
      category: 'Wholesale Sub-Dealer',
      creditLimit: 60000,
      openingBalance: 0,
      assignedSalespersonId: salesReps[1] ?? salesReps[0],
      addresses: {
        create: { address: 'Station Road, Danapur', city: 'Patna', state: 'Bihar', pinCode: '801503', isPrimary: true },
      },
    },
  });

  // 6. Sales Orders (Phone, Market Visit, Counter)
  const telecallerId = memberByRole.get('TELECALLER') ?? ownerMember!.id;
  const salesRep1Id = salesReps[0] ?? ownerMember!.id;

  const ord1Num = await nextSeq(businessId, 'SALES_ORDER', 'ORD-');
  await prisma.salesOrder.create({
    data: {
      businessId,
      branchId,
      dealerId: dealer3.id,
      bookedById: telecallerId,
      approvedById: ownerMember!.id,
      orderNumber: ord1Num,
      orderSource: 'PHONE',
      status: 'APPROVED',
      orderDate: now,
      subtotal: 4750,
      discountAmount: 0,
      taxAmount: 855,
      totalAmount: 5605,
      remarks: 'Call order - ready to convert into invoice',
      items: {
        create: [
          {
            productId: createdProducts[0].id,
            quantity: 10,
            unitPrice: 340,
            taxPercent: 18,
            totalAmount: 4012,
          },
          {
            productId: createdProducts[1].id,
            quantity: 10,
            unitPrice: 135,
            taxPercent: 18,
            totalAmount: 1593,
          },
        ],
      },
    },
  });

  const ord2Num = await nextSeq(businessId, 'SALES_ORDER', 'ORD-');
  await prisma.salesOrder.create({
    data: {
      businessId,
      branchId,
      dealerId: dealer4.id,
      bookedById: salesRep1Id,
      orderNumber: ord2Num,
      orderSource: 'MARKET_VISIT',
      status: 'SUBMITTED',
      orderDate: now,
      subtotal: 3750,
      discountAmount: 0,
      taxAmount: 675,
      totalAmount: 4425,
      remarks: 'Market visit booking - pending manager approval',
      items: {
        create: [
          {
            productId: createdProducts[2].id,
            quantity: 10,
            unitPrice: 375,
            taxPercent: 18,
            totalAmount: 4425,
          },
        ],
      },
    },
  });

  const ord3Num = await nextSeq(businessId, 'SALES_ORDER', 'ORD-');
  const ord3 = await prisma.salesOrder.create({
    data: {
      businessId,
      branchId,
      dealerId: dealer1.id,
      bookedById: ownerMember!.id,
      approvedById: ownerMember!.id,
      orderNumber: ord3Num,
      orderSource: 'COUNTER',
      status: 'DISPATCHED',
      orderDate: now,
      subtotal: 6800,
      discountAmount: 0,
      taxAmount: 1224,
      totalAmount: 8024,
      items: {
        create: [
          {
            productId: createdProducts[0].id,
            quantity: 20,
            unitPrice: 340,
            taxPercent: 18,
            totalAmount: 8024,
          },
        ],
      },
    },
  });

  // 7. Sales Invoices + Deliveries + Collections (UPI & Cheque)
  const inv1Num = await nextSeq(businessId, 'SALES_INVOICE', 'INV-');
  const inv1 = await prisma.salesInvoice.create({
    data: {
      businessId,
      branchId,
      godownId,
      dealerId: dealer1.id,
      salesOrderId: ord3.id,
      invoiceNumber: inv1Num,
      invoiceDate: now,
      isGstInvoice: true,
      subtotal: 6800,
      discountAmount: 0,
      taxAmount: 1224,
      totalAmount: 8024,
      paidAmount: 5000,
      status: 'PARTIALLY_PAID',
      items: {
        create: [
          {
            productId: createdProducts[0].id,
            quantity: 20,
            unitPrice: 340,
            taxAmount: 1224,
            totalAmount: 8024,
          },
        ],
      },
    },
  });

  const inv2Num = await nextSeq(businessId, 'SALES_INVOICE', 'INV-');
  const inv2 = await prisma.salesInvoice.create({
    data: {
      businessId,
      branchId,
      godownId,
      dealerId: dealer2.id,
      invoiceNumber: inv2Num,
      invoiceDate: now,
      isGstInvoice: true,
      subtotal: 3750,
      discountAmount: 0,
      taxAmount: 675,
      totalAmount: 4425,
      paidAmount: 0,
      status: 'POSTED',
      items: {
        create: [
          {
            productId: createdProducts[2].id,
            quantity: 10,
            unitPrice: 375,
            taxAmount: 675,
            totalAmount: 4425,
          },
        ],
      },
    },
  });

  await prisma.delivery.createMany({
    data: [
      {
        businessId,
        salesInvoiceId: inv1.id,
        assignedStaffId: salesRep1Id,
        status: 'OUT_FOR_DELIVERY',
        dispatchedAt: now,
        remarks: 'Dispatched via delivery van',
      },
      {
        businessId,
        salesInvoiceId: inv2.id,
        status: 'PENDING_DELIVERY',
      },
    ],
  });

  const rcp1Num = await nextSeq(businessId, 'PAYMENT_RECEIPT', 'RCP-');
  await prisma.payment.create({
    data: {
      businessId,
      branchId,
      dealerId: dealer1.id,
      collectedById: salesRep1Id,
      receiptNumber: rcp1Num,
      paymentDate: now,
      paymentMode: 'UPI',
      amount: 5000,
      status: 'POSTED',
      remarks: 'Part payment collected on shop visit',
      allocations: { create: [{ salesInvoiceId: inv1.id, allocatedAmount: 5000 }] },
      instrument: { create: { utrOrTxnId: 'UPI4321987650', chequeStatus: 'CLEARED' } },
    },
  });

  const rcp2Num = await nextSeq(businessId, 'PAYMENT_RECEIPT', 'RCP-');
  await prisma.payment.create({
    data: {
      businessId,
      branchId,
      dealerId: dealer2.id,
      collectedById: ownerMember!.id,
      receiptNumber: rcp2Num,
      paymentDate: now,
      paymentMode: 'CHEQUE',
      amount: 4425,
      status: 'POSTED',
      remarks: 'Cheque pending bank clearance',
      allocations: { create: [{ salesInvoiceId: inv2.id, allocatedAmount: 4425 }] },
      instrument: {
        create: {
          chequeNumber: '458901',
          bankName: 'SBI Boring Road',
          chequeDate: now,
          chequeStatus: 'PENDING',
        },
      },
    },
  });

  // 8. Accounting Journal Entries (Balanced) for Invoices, Bills & Settled Payments
  const coaRows = await prisma.chartOfAccount.findMany({ where: { businessId } });
  const coa = new Map(coaRows.map((a) => [a.code, a.id]));

  const postJv = async (
    narration: string,
    refType: string,
    refId: string,
    lines: Array<{ code: string; debit: number; credit: number }>,
  ) => {
    const jvNum = await nextSeq(businessId, 'JOURNAL_ENTRY', 'JV-');
    await prisma.journalEntry.create({
      data: {
        businessId,
        entryNumber: jvNum,
        entryDate: now,
        referenceType: refType,
        referenceId: refId,
        narration,
        lines: {
          create: lines
            .filter((l) => coa.has(l.code))
            .map((l) => ({
              accountId: coa.get(l.code)!,
              debit: l.debit,
              credit: l.credit,
            })),
        },
      },
    });
  };

  await postJv(`Purchase Bill ${pb1.billNumber}`, 'PURCHASE_BILL', pb1.id, [
    { code: '1200', debit: 30208, credit: 0 },
    { code: '2100', debit: 0, credit: 30208 },
  ]);
  await postJv(`Supplier Payment ${spNum}`, 'SUPPLIER_PAYMENT', sup1.id, [
    { code: '2100', debit: 15000, credit: 0 },
    { code: '1002', debit: 0, credit: 15000 },
  ]);
  await postJv(`Sales Invoice ${inv1.invoiceNumber}`, 'SALES_INVOICE', inv1.id, [
    { code: '1100', debit: 8024, credit: 0 },
    { code: '4000', debit: 0, credit: 6800 },
    { code: '2200', debit: 0, credit: 1224 },
  ]);
  await postJv(`Sales Invoice ${inv2.invoiceNumber}`, 'SALES_INVOICE', inv2.id, [
    { code: '1100', debit: 4425, credit: 0 },
    { code: '4000', debit: 0, credit: 3750 },
    { code: '2200', debit: 0, credit: 675 },
  ]);
  await postJv(`Payment Receipt ${rcp1Num}`, 'PAYMENT', dealer1.id, [
    { code: '1002', debit: 5000, credit: 0 },
    { code: '1100', debit: 0, credit: 5000 },
  ]);

  // 9. Staff Attendance, GPS Location Logs, Field Visits & Notifications
  const checkInMorning = new Date(now);
  checkInMorning.setHours(9, 10, 0, 0);
  const checkInLate = new Date(now);
  checkInLate.setHours(9, 35, 0, 0);

  const attAmit = await prisma.staffAttendance.create({
    data: {
      businessId,
      memberId: salesRep1Id,
      attendanceDate: todayDateOnly,
      checkInAt: checkInMorning,
      checkInLat: 25.5941,
      checkInLng: 85.1376,
      checkInAccuracy: 12,
      status: 'PRESENT',
      deviceInfo: 'Android Test Device',
    },
  });
  await prisma.attendancePhoto.create({
    data: {
      businessId,
      attendanceId: attAmit.id,
      photoType: 'CHECK_IN',
      storageKey: `pending-r2://attendance-photos/${businessId}/amit-in.webp`,
      fileSizeBytes: 34200,
      capturedAt: checkInMorning,
      expiresAt: daysFromNow(45),
    },
  });

  if (salesReps[1]) {
    await prisma.staffAttendance.create({
      data: {
        businessId,
        memberId: salesReps[1],
        attendanceDate: todayDateOnly,
        checkInAt: checkInLate,
        checkInLat: 25.611,
        checkInLng: 85.144,
        checkInAccuracy: 15,
        status: 'LATE',
      },
    });
  }

  await prisma.staffAttendance.create({
    data: {
      businessId,
      memberId: telecallerId,
      attendanceDate: todayDateOnly,
      checkInAt: checkInMorning,
      checkInLat: 25.609,
      checkInLng: 85.125,
      status: 'PRESENT',
    },
  });

  await prisma.staffLocationLog.createMany({
    data: [
      {
        businessId,
        memberId: salesRep1Id,
        latitude: 25.5941,
        longitude: 85.1376,
        accuracy: 10,
        recordedAt: checkInMorning,
      },
      {
        businessId,
        memberId: salesRep1Id,
        latitude: 25.6012,
        longitude: 85.1518,
        accuracy: 12,
        recordedAt: now,
      },
      ...(salesReps[1]
        ? [
            {
              businessId,
              memberId: salesReps[1],
              latitude: 25.6152,
              longitude: 85.1055,
              accuracy: 14,
              recordedAt: now,
            },
          ]
        : []),
    ],
  });

  await prisma.dealerVisit.create({
    data: {
      businessId,
      dealerId: dealer1.id,
      memberId: salesRep1Id,
      checkInAt: checkInMorning,
      checkOutAt: now,
      checkInLat: 25.598,
      checkInLng: 85.148,
      nextFollowUpAt: daysFromNow(5),
      status: 'COMPLETED',
      notes: { create: { note: 'Collected Rs.5000 UPI and discussed new Lakme shades' } },
    },
  });

  await prisma.dealerVisit.create({
    data: {
      businessId,
      dealerId: dealer4.id,
      memberId: salesRep1Id,
      checkInAt: now,
      checkInLat: 25.6012,
      checkInLng: 85.1518,
      status: 'IN_PROGRESS',
      notes: { create: { note: 'Taking Garnier Serum order' } },
    },
  });

  await prisma.notification.createMany({
    data: [
      {
        businessId,
        eventType: 'LOW_STOCK',
        title: 'Low Stock Alert: Himalaya Purifying Neem Face Wash',
        body: 'Current stock (12 PCS) is below minimum level (30 PCS).',
      },
      {
        businessId,
        eventType: 'NEAR_EXPIRY',
        title: 'Near Expiry Batch: Lakme Eyeconic Kajal',
        body: 'Batch LKM-K2610 expires in 25 days (Qty: 80). Prioritize via FEFO.',
      },
      {
        businessId,
        eventType: 'NEW_ORDER',
        title: `New Market Visit Order ${ord2Num}`,
        body: 'Amit Kumar booked an order for Mahalaxmi General Store (Rs.4,425.00).',
      },
    ],
  });

  console.log('Successfully seeded comprehensive Cosmetic ERP test data!');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
