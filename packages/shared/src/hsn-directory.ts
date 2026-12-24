export interface HsnDirectoryEntry {
  code: string;
  description: string;
  gstPercent: number;
  isService?: boolean;
  keywords: readonly string[];
}

export interface HsnSuggestion {
  code: string;
  description: string;
  gstPercent: number;
  isService: boolean;
  source: 'catalog' | 'directory';
  score: number;
}

export interface ExistingProductHsnRef {
  name: string;
  hsnCode?: string | null;
  sacCode?: string | null;
  isService?: boolean;
  taxPercent?: number | null;
}

export const HSN_DIRECTORY: readonly HsnDirectoryEntry[] = [
  // Cosmetics, Beauty & Personal Care (Chapter 33 / 34)
  {
    code: '33041000',
    description: 'Lip Make-up (Lipstick, Lip Gloss, Lip Balm)',
    gstPercent: 18,
    keywords: ['lipstick', 'lip gloss', 'lipgloss', 'lip balm', 'lipbalm', 'lip liner', 'lip tint', 'lipstain', 'matte lip'],
  },
  {
    code: '33042000',
    description: 'Eye Make-up (Kajal, Mascara, Eyeliner, Eyeshadow)',
    gstPercent: 18,
    keywords: ['kajal', 'mascara', 'eyeliner', 'eye liner', 'eyeshadow', 'eye shadow', 'eyebrow', 'kohl', 'lash'],
  },
  {
    code: '33043000',
    description: 'Manicure & Pedicure (Nail Polish, Nail Remover)',
    gstPercent: 18,
    keywords: ['nail polish', 'nailpaint', 'nail paint', 'nail enamel', 'nail remover', 'manicure', 'pedicure', 'cuticle'],
  },
  {
    code: '330491',
    description: 'Face Powder, Compact & Talcum Powder',
    gstPercent: 18,
    keywords: ['compact', 'face powder', 'talcum', 'talc', 'loose powder', 'setting powder', 'blush powder', 'sindoor'],
  },
  {
    code: '330499',
    description: 'Skin Care, Face Cream, Serum, Lotion, Sunscreen & Foundation',
    gstPercent: 18,
    keywords: [
      'cream', 'moisturizer', 'moisturiser', 'face wash', 'facewash', 'cleanser', 'serum',
      'toner', 'sunscreen', 'spf', 'lotion', 'body lotion', 'cold cream', 'day cream',
      'night cream', 'bb cream', 'cc cream', 'foundation', 'concealer', 'primer',
      'highlighter', 'contour', 'facial', 'scrub', 'face mask', 'sheet mask', 'cosmetic',
      'makeup', 'make-up', 'aloe vera gel', 'vitamin c', 'niacinamide', 'retinol', 'hyaluronic',
    ],
  },
  {
    code: '330300',
    description: 'Perfumes, Eau de Parfum, Attar & Body Mist',
    gstPercent: 18,
    keywords: ['perfume', 'edp', 'edt', 'cologne', 'fragrance', 'attar', 'itra', 'body mist', 'scent'],
  },
  {
    code: '33072000',
    description: 'Deodorants, Roll-ons & Antiperspirants',
    gstPercent: 18,
    keywords: ['deodorant', 'deo', 'body spray', 'roll on', 'antiperspirant'],
  },
  {
    code: '330510',
    description: 'Hair Shampoo & Anti-Dandruff Shampoo',
    gstPercent: 18,
    keywords: ['shampoo', 'anti dandruff', 'hair cleanser', 'dry shampoo'],
  },
  {
    code: '33059010',
    description: 'Hair Oil & Herbal Hair Oils',
    gstPercent: 18,
    keywords: ['hair oil', 'hairoil', 'amla oil', 'bhringraj', 'argan oil', 'onion oil', 'coconut hair oil'],
  },
  {
    code: '330590',
    description: 'Hair Conditioner, Hair Serum, Hair Color, Dye, Gel & Wax',
    gstPercent: 18,
    keywords: ['conditioner', 'hair mask', 'hair serum', 'hair colour', 'hair color', 'hair dye', 'mehndi', 'henna', 'hair gel', 'hair wax', 'hair spray', 'pomade'],
  },
  {
    code: '330610',
    description: 'Toothpaste, Toothpowder & Oral Care',
    gstPercent: 18,
    keywords: ['toothpaste', 'tooth paste', 'toothpowder', 'dental cream', 'mouthwash', 'oral'],
  },
  {
    code: '330710',
    description: 'Shaving Cream, Shaving Foam & Aftershave',
    gstPercent: 18,
    keywords: ['shaving cream', 'shaving foam', 'aftershave', 'after shave', 'beard oil', 'beard wash'],
  },
  {
    code: '340111',
    description: 'Toilet Soap, Bath Soap & Beauty Soap Bars',
    gstPercent: 18,
    keywords: ['soap', 'bath soap', 'bathing bar', 'beauty soap', 'handwash', 'hand wash', 'body wash', 'shower gel'],
  },
  {
    code: '3402',
    description: 'Detergent Powder, Washing Liquid & Dishwash Cleaners',
    gstPercent: 18,
    keywords: ['detergent', 'washing powder', 'laundry', 'dishwash', 'dish wash', 'floor cleaner', 'toilet cleaner', 'phenyl', 'harpic', 'fabric softener'],
  },
  {
    code: '96190010',
    description: 'Sanitary Napkins, Pads & Tampons',
    gstPercent: 0,
    keywords: ['sanitary pad', 'sanitary napkin', 'panty liner', 'tampon', 'menstrual', 'pad'],
  },
  {
    code: '96190030',
    description: 'Baby Diapers & Adult Diapers',
    gstPercent: 12,
    keywords: ['diaper', 'pampers', 'baby wipes', 'wipes'],
  },

  // Pharma, Medical & Healthcare (Chapter 30 / 90)
  {
    code: '300490',
    description: 'Medicines, Tablets, Capsules, Syrups & Ointments',
    gstPercent: 12,
    keywords: [
      'tablet', 'tablets', 'tab ', 'capsule', 'cap ', 'syrup', 'cough syrup', 'ointment',
      'medicine', 'pharma', 'paracetamol', 'antibiotic', 'antacid', 'drops', 'eye drop',
      'ear drop', 'nasal spray', 'inhaler', 'gel', 'pain relief', 'multivitamin', 'vitamin',
      'calcium', 'zinc', 'probiotic', 'ors', 'protein powder', 'supplement', 'ayurvedic',
    ],
  },
  {
    code: '3005',
    description: 'Bandages, Cotton Wool, Gauze & Medical Dressing',
    gstPercent: 12,
    keywords: ['bandage', 'cotton', 'gauze', 'medical tape', 'plaster', 'first aid'],
  },
  {
    code: '3002',
    description: 'Vaccines, Antisera & Diagnostic Kits',
    gstPercent: 5,
    keywords: ['vaccine', 'diagnostic kit', 'pregnancy test', 'test kit', 'insulin'],
  },
  {
    code: '9018',
    description: 'Medical Instruments, Syringes, BP Monitor, Glucometer & Nebulizer',
    gstPercent: 12,
    keywords: ['syringe', 'needle', 'glucometer', 'bp monitor', 'thermometer', 'oximeter', 'nebulizer', 'stethoscope'],
  },
  {
    code: '380894',
    description: 'Hand Sanitizer & Medical Disinfectants',
    gstPercent: 18,
    keywords: ['sanitizer', 'sanitiser', 'disinfectant', 'antiseptic liquid', 'dettol', 'savlon'],
  },
  {
    code: '630790',
    description: 'Face Masks & Surgical Gloves',
    gstPercent: 5,
    keywords: ['n95', 'surgical mask', 'face mask', 'medical mask', 'gloves'],
  },

  // Grocery, Food & Beverages (Chapters 04, 09, 10, 11, 15, 17, 19, 20, 21, 22)
  {
    code: '1006',
    description: 'Rice (Basmati, Non-Basmati Packaged)',
    gstPercent: 5,
    keywords: ['rice', 'basmati', 'sona masoori', 'poha'],
  },
  {
    code: '1101',
    description: 'Wheat Flour, Atta, Maida & Besan',
    gstPercent: 5,
    keywords: ['atta', 'wheat flour', 'maida', 'besan', 'suji', 'rava'],
  },
  {
    code: '0713',
    description: 'Pulses, Dal (Toor, Moong, Chana, Masoor)',
    gstPercent: 5,
    keywords: ['dal', 'toor', 'moong', 'chana', 'urad', 'masoor', 'rajma', 'pulses'],
  },
  {
    code: '1507',
    description: 'Edible Cooking Oils (Mustard, Sunflower, Soybean, Olive)',
    gstPercent: 5,
    keywords: ['cooking oil', 'mustard oil', 'sunflower oil', 'soybean oil', 'groundnut oil', 'refined oil', 'olive oil', 'ghee', 'vanaspati'],
  },
  {
    code: '0402',
    description: 'Milk Powder, Condensed Milk & Dairy Whitener',
    gstPercent: 5,
    keywords: ['milk powder', 'dairy whitener', 'paneer', 'butter', 'cheese', 'curd'],
  },
  {
    code: '0902',
    description: 'Tea & Green Tea',
    gstPercent: 5,
    keywords: ['tea', 'chai', 'green tea', 'masala tea'],
  },
  {
    code: '0901',
    description: 'Coffee Beans, Ground & Instant Coffee',
    gstPercent: 5,
    keywords: ['coffee', 'espresso', 'cappuccino'],
  },
  {
    code: '0910',
    description: 'Spices (Turmeric, Chilli, Masala, Jeera, Pepper)',
    gstPercent: 5,
    keywords: ['masala', 'spice', 'turmeric', 'haldi', 'chilli', 'mirch', 'jeera', 'cumin', 'coriander', 'dhaniya', 'garam masala'],
  },
  {
    code: '1701',
    description: 'Sugar & Jaggery (Chini, Gud)',
    gstPercent: 5,
    keywords: ['sugar', 'chini', 'jaggery', 'gud'],
  },
  {
    code: '1905',
    description: 'Biscuits, Cookies, Bread, Rusk & Bakery Snacks',
    gstPercent: 18,
    keywords: ['biscuit', 'cookies', 'cookie', 'rusk', 'cake', 'wafer', 'bakery', 'namkeen', 'chips', 'bhujia'],
  },
  {
    code: '1902',
    description: 'Noodles, Pasta & Vermicelli',
    gstPercent: 18,
    keywords: ['noodles', 'maggi', 'pasta', 'macaroni', 'vermicelli', 'sewai'],
  },
  {
    code: '1806',
    description: 'Chocolates & Cocoa Confectionery',
    gstPercent: 18,
    keywords: ['chocolate', 'choco', 'cocoa', 'brownie', 'candy', 'toffee'],
  },
  {
    code: '2201',
    description: 'Packaged Drinking Water & Mineral Water',
    gstPercent: 18,
    keywords: ['mineral water', 'water bottle', 'packaged water', 'drinking water'],
  },
  {
    code: '2202',
    description: 'Soft Drinks, Juices & Energy Drinks',
    gstPercent: 28,
    keywords: ['cold drink', 'soft drink', 'soda', 'cola', 'energy drink', 'juice', 'fruit juice'],
  },
  {
    code: '2106',
    description: 'Health Drinks, Honey Mix & Food Supplements',
    gstPercent: 18,
    keywords: ['bournvita', 'horlicks', 'health drink', 'malt', 'papad', 'sauce', 'ketchup', 'pickle', 'achar'],
  },

  // Apparel, Garments & Footwear (Chapters 61, 62, 64)
  {
    code: '6109',
    description: 'T-Shirts, Vests & Knitted Singlets',
    gstPercent: 5,
    keywords: ['t-shirt', 'tshirt', 't shirt', 'polo', 'vest', 'baniyan', 'tank top'],
  },
  {
    code: '6205',
    description: 'Men & Boys Shirts (Woven)',
    gstPercent: 12,
    keywords: ['shirt', 'formal shirt', 'casual shirt', 'linen shirt', 'check shirt'],
  },
  {
    code: '6203',
    description: 'Jeans, Trousers, Pants & Shorts',
    gstPercent: 12,
    keywords: ['jeans', 'trouser', 'pant', 'pants', 'chino', 'cargo', 'shorts', 'denim', 'blazer', 'suit'],
  },
  {
    code: '6204',
    description: 'Ladies Suits, Kurtis, Dresses & Lehenga',
    gstPercent: 12,
    keywords: ['kurti', 'kurta', 'salwar', 'dress', 'gown', 'top', 'skirt', 'lehenga', 'legging', 'palazzo'],
  },
  {
    code: '5208',
    description: 'Sarees & Woven Cotton Fabrics',
    gstPercent: 5,
    keywords: ['saree', 'sari', 'dupatta', 'fabric', 'cloth', 'bedsheet', 'towel'],
  },
  {
    code: '6110',
    description: 'Sweaters, Hoodies, Pullovers & Jackets',
    gstPercent: 12,
    keywords: ['hoodie', 'sweater', 'jacket', 'sweatshirt', 'cardigan', 'winter wear'],
  },
  {
    code: '6403',
    description: 'Leather Shoes, Formal Shoes & Boots',
    gstPercent: 12,
    keywords: ['leather shoe', 'formal shoe', 'boots', 'loafers'],
  },
  {
    code: '6404',
    description: 'Sports Shoes, Sneakers, Sandals & Slippers',
    gstPercent: 12,
    keywords: ['shoe', 'shoes', 'sneaker', 'sports shoe', 'running shoe', 'sandal', 'slipper', 'chappal', 'flip flop', 'footwear', 'crocs'],
  },

  // Electronics, Mobiles, Appliances & Electricals (Chapters 84, 85)
  {
    code: '8517',
    description: 'Mobile Phones, Smartphones & Telecom Routers',
    gstPercent: 18,
    keywords: ['mobile phone', 'smartphone', 'iphone', 'mobile', 'phone', 'router', 'wifi', 'modem', 'smartwatch', 'earbuds', 'airpods'],
  },
  {
    code: '8504',
    description: 'Mobile Chargers, Adapters, Power Banks & Inverters',
    gstPercent: 18,
    keywords: ['charger', 'adapter', 'power bank', 'powerbank', 'inverter', 'ups', 'transformer'],
  },
  {
    code: '8544',
    description: 'USB Cables, Data Cables, Electrical Wires & Cords',
    gstPercent: 18,
    keywords: ['usb cable', 'data cable', 'charging cable', 'type c', 'hdmi', 'wire', 'cable', 'extension board'],
  },
  {
    code: '8518',
    description: 'Headphones, Earphones, Bluetooth Speakers & Mics',
    gstPercent: 18,
    keywords: ['headphone', 'earphone', 'neckband', 'speaker', 'bluetooth speaker', 'soundbar', 'microphone', 'mic'],
  },
  {
    code: '8539',
    description: 'LED Bulbs, Tube Lights, Lamps & Lighting',
    gstPercent: 18,
    keywords: ['led bulb', 'bulb', 'tube light', 'tubelight', 'panel light', 'flood light', 'lamp', 'cfl'],
  },
  {
    code: '8414',
    description: 'Ceiling Fans, Table Fans, Exhaust Fans & Coolers',
    gstPercent: 18,
    keywords: ['fan', 'ceiling fan', 'table fan', 'exhaust fan', 'air cooler', 'cooler', 'compressor'],
  },
  {
    code: '8509',
    description: 'Mixer Grinder, Juicer, Blender & Vacuum Cleaner',
    gstPercent: 18,
    keywords: ['mixer', 'grinder', 'juicer', 'blender', 'vacuum cleaner', 'food processor'],
  },
  {
    code: '8516',
    description: 'Electric Iron, Water Heater, Geyser, Kettle & Hair Dryer',
    gstPercent: 18,
    keywords: ['electric iron', 'iron press', 'geyser', 'water heater', 'kettle', 'induction', 'hair dryer', 'straightener', 'curler', 'trimmer'],
  },
  {
    code: '8471',
    description: 'Laptops, Desktops, Tablets & Printers',
    gstPercent: 18,
    keywords: ['laptop', 'computer', 'desktop', 'pc', 'tablet', 'ipad', 'keyboard', 'mouse', 'ssd', 'ram'],
  },
  {
    code: '8528',
    description: 'LED TV, Smart TV & Computer Monitors',
    gstPercent: 18,
    keywords: ['tv', 'television', 'led tv', 'smart tv', 'monitor', 'projector'],
  },
  {
    code: '8415',
    description: 'Air Conditioners (Split AC, Window AC)',
    gstPercent: 28,
    keywords: ['air conditioner', 'split ac', 'window ac', 'ac unit'],
  },
  {
    code: '8418',
    description: 'Refrigerators, Deep Freezers & Fridges',
    gstPercent: 18,
    keywords: ['refrigerator', 'fridge', 'freezer', 'chiller'],
  },
  {
    code: '8450',
    description: 'Washing Machines & Dryers',
    gstPercent: 18,
    keywords: ['washing machine', 'washer', 'dryer'],
  },
  {
    code: '8536',
    description: 'Switches, Sockets, MCB, Plugs & Electrical Accessories',
    gstPercent: 18,
    keywords: ['switch', 'socket', 'mcb', 'plug', 'regulator', 'switchboard', 'modular switch'],
  },
  {
    code: '8506',
    description: 'Dry Cells & AA/AAA Batteries',
    gstPercent: 18,
    keywords: ['battery', 'batteries', 'cell', 'lithium battery'],
  },

  // Hardware, Paints, Plumbing, Stationery & Packaging
  {
    code: '3208',
    description: 'Paints, Enamels, Varnishes & Primer',
    gstPercent: 18,
    keywords: ['paint', 'wall paint', 'enamel', 'emulsion', 'varnish', 'distemper', 'putty', 'thinner'],
  },
  {
    code: '3917',
    description: 'PVC Pipes, CPVC Pipes & Plumbing Fittings',
    gstPercent: 18,
    keywords: ['pvc pipe', 'cpvc', 'upvc', 'pipe', 'elbow', 'tee', 'coupling', 'tap', 'faucet', 'plumbing'],
  },
  {
    code: '7318',
    description: 'Screws, Nuts, Bolts, Nails & Fasteners',
    gstPercent: 18,
    keywords: ['screw', 'bolt', 'nut', 'washer', 'nail', 'fastener', 'hinge', 'door lock', 'lock', 'padlock'],
  },
  {
    code: '2523',
    description: 'Cement & Building Mortar',
    gstPercent: 28,
    keywords: ['cement', 'white cement', 'concrete'],
  },
  {
    code: '4412',
    description: 'Plywood, MDF, Laminates & Veneers',
    gstPercent: 18,
    keywords: ['plywood', 'ply', 'mdf', 'laminate', 'sunmica', 'veneer', 'blockboard'],
  },
  {
    code: '4820',
    description: 'Notebooks, Registers, Diaries & Stationery Books',
    gstPercent: 12,
    keywords: ['notebook', 'register', 'diary', 'copy', 'exercise book', 'bill book', 'notepad'],
  },
  {
    code: '9608',
    description: 'Ball Pens, Gel Pens, Markers & Sketch Pens',
    gstPercent: 18,
    keywords: ['pen', 'ball pen', 'gel pen', 'marker', 'highlighter pen', 'pencil'],
  },
  {
    code: '4819',
    description: 'Carton Boxes, Corrugated Packaging & Paper Bags',
    gstPercent: 18,
    keywords: ['carton', 'box', 'corrugated', 'packaging', 'paper bag', 'envelope'],
  },
  {
    code: '4202',
    description: 'Handbags, Backpacks, Wallets, Purses & Luggage',
    gstPercent: 18,
    keywords: ['handbag', 'purse', 'wallet', 'backpack', 'school bag', 'luggage', 'suitcase', 'vanity pouch', 'makeup pouch'],
  },
  {
    code: '7117',
    description: 'Imitation Jewellery, Bangles, Earrings & Hair Clips',
    gstPercent: 3,
    keywords: ['jewellery', 'jewelry', 'bangle', 'earring', 'necklace', 'ring', 'bracelet', 'hair clip', 'clutcher', 'hair band'],
  },
  {
    code: '9615',
    description: 'Hair Combs, Hair Brushes & Makeup Brushes',
    gstPercent: 12,
    keywords: ['comb', 'hair brush', 'makeup brush', 'beauty blender', 'sponge'],
  },
  {
    code: '8708',
    description: 'Auto Spare Parts, Filters & Brake Pads',
    gstPercent: 28,
    keywords: ['spare part', 'brake pad', 'clutch plate', 'air filter', 'oil filter', 'spark plug', 'headlight'],
  },

  // Services SAC (Chapter 99)
  {
    code: '998314',
    description: 'IT, Software, App & Cloud Consulting Services',
    gstPercent: 18,
    isService: true,
    keywords: ['software', 'it service', 'web design', 'app development', 'consulting', 'maintenance', 'amc', 'subscription'],
  },
  {
    code: '999722',
    description: 'Beauty Parlour, Salon & Spa Services',
    gstPercent: 18,
    isService: true,
    keywords: ['salon', 'parlour', 'parlor', 'haircut', 'spa', 'facial service', 'manicure service', 'makeup service'],
  },
  {
    code: '998719',
    description: 'Repair, Installation & Servicing Charges',
    gstPercent: 18,
    isService: true,
    keywords: ['repair', 'installation', 'servicing', 'service charge', 'fitting', 'labour'],
  },
  {
    code: '996511',
    description: 'Freight, Delivery & Transport Charges',
    gstPercent: 5,
    isService: true,
    keywords: ['freight', 'transport', 'delivery charge', 'courier', 'shipping', 'logistics'],
  },
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[-_/.,()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(value: string): string[] {
  const norm = normalizeText(value);
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length >= 2);
}

function stemWord(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s')) return word.slice(0, -1);
  return word;
}

export function suggestHsnForItem(
  itemName: string,
  options?: {
    categoryName?: string | null;
    isService?: boolean;
    existingProducts?: readonly ExistingProductHsnRef[];
    limit?: number;
  },
): HsnSuggestion[] {
  const normName = normalizeText(itemName);
  const normCategory = normalizeText(options?.categoryName || '');
  const combinedNorm = `${normName} ${normCategory}`.trim();
  if (!combinedNorm || combinedNorm.length < 2) {
    return [];
  }

  const nameTokens = tokenizeWords(normName);
  const allTokens = tokenizeWords(combinedNorm);
  const stemmedTokens = new Set(allTokens.map(stemWord));
  const wantService = Boolean(options?.isService);
  const limit = Math.max(1, options?.limit ?? 5);

  const byCode = new Map<string, HsnSuggestion>();

  // 1. Existing tenant catalog matches (verified items previously created by user)
  if (options?.existingProducts?.length && normName.length >= 3) {
    for (const prod of options.existingProducts) {
      const code = (prod.isService ? prod.sacCode || prod.hsnCode : prod.hsnCode)?.trim();
      if (!code) continue;
      if (wantService !== Boolean(prod.isService) && wantService) continue;

      const prodNorm = normalizeText(prod.name);
      if (!prodNorm) continue;

      let score = 0;
      if (prodNorm === normName) {
        score = 120;
      } else {
        const prodTokens = tokenizeWords(prodNorm).map(stemWord);
        const nameStems = nameTokens.map(stemWord);
        const overlap = nameStems.filter((t) => prodTokens.includes(t));
        if (overlap.length > 0 && overlap.length >= Math.min(2, nameStems.length)) {
          score = 65 + overlap.length * 12;
        }
      }

      if (score >= 65) {
        const existing = byCode.get(code);
        if (!existing || score > existing.score) {
          byCode.set(code, {
            code,
            description: `Used in "${prod.name}"`,
            gstPercent: Number(prod.taxPercent ?? 18),
            isService: Boolean(prod.isService),
            source: 'catalog',
            score,
          });
        }
      }
    }
  }

  // 2. Built-in GST HSN/SAC directory matching
  for (const entry of HSN_DIRECTORY) {
    if (wantService && !entry.isService) continue;
    if (!wantService && entry.isService) continue;

    let bestScore = 0;
    for (const rawKw of entry.keywords) {
      const kw = normalizeText(rawKw);
      if (!kw) continue;

      if (kw.includes(' ')) {
        // Multi-word phrase match (high precision)
        if (normName.includes(kw)) {
          bestScore = Math.max(bestScore, 95 + kw.length);
        } else if (combinedNorm.includes(kw)) {
          bestScore = Math.max(bestScore, 75 + kw.length);
        }
      } else {
        const kwStem = stemWord(kw);
        const nameHasExact = nameTokens.some((t) => t === kw || stemWord(t) === kwStem);
        if (nameHasExact) {
          bestScore = Math.max(bestScore, 80 + kw.length);
        } else if (normName.includes(kw) && kw.length >= 4) {
          bestScore = Math.max(bestScore, 68 + kw.length);
        } else if (stemmedTokens.has(kwStem)) {
          bestScore = Math.max(bestScore, 52 + kw.length);
        }
      }
    }

    if (bestScore > 0) {
      const existing = byCode.get(entry.code);
      if (!existing || bestScore > existing.score) {
        byCode.set(entry.code, {
          code: entry.code,
          description: entry.description,
          gstPercent: entry.gstPercent,
          isService: Boolean(entry.isService),
          source: 'directory',
          score: bestScore,
        });
      }
    }
  }

  return Array.from(byCode.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function getBestHsnForItem(
  itemName: string,
  options?: {
    categoryName?: string | null;
    isService?: boolean;
    existingProducts?: readonly ExistingProductHsnRef[];
  },
): HsnSuggestion | null {
  const suggestions = suggestHsnForItem(itemName, { ...options, limit: 1 });
  if (suggestions.length === 0) return null;
  // Require a confident match before auto-populating the field automatically
  return suggestions[0].score >= 68 ? suggestions[0] : null;
}
