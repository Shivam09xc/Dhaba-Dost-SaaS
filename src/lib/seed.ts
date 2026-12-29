import type {
  Category,
  Customer,
  DiningTable,
  Expense,
  ItemVariant,
  MenuItem,
  Restaurant,
  StaffUser,
  StockItem,
} from '@/types/domain';
import { db } from './db';
import { getTodayKey, hashPin } from './billNumber';

export const DEFAULT_RESTAURANT_ID = '00000000-0000-4000-8000-000000000001';

/**
 * Explicit opt-in demo mode flag. Demo PINs and sample dhaba seed data
 * are only shown/created when VITE_DEMO_MODE=true or localStorage dd_demo_mode=true.
 */
export function isDemoModeEnabled(): boolean {
  if (import.meta.env.VITE_DEMO_MODE === 'true') return true;
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('dd_demo_mode') === 'true';
  } catch {
    return false;
  }
}

export interface TemplateMenuEntry {
  categoryEn: string;
  categoryHi: string;
  name: string;
  name_hi: string;
  veg: boolean;
  variants: { label: string; price_paise: number }[];
}

export const NORTH_INDIAN_DHABA_TEMPLATE: TemplateMenuEntry[] = [
  // Dal & Sabzi
  {
    categoryEn: 'Dal & Sabzi',
    categoryHi: 'दाल और सब्ज़ी',
    name: 'Dal Tadka',
    name_hi: 'दाल तड़का',
    veg: true,
    variants: [
      { label: 'Half', price_paise: 9000 },
      { label: 'Full', price_paise: 16000 },
    ],
  },
  {
    categoryEn: 'Dal & Sabzi',
    categoryHi: 'दाल और सब्ज़ी',
    name: 'Dal Makhani',
    name_hi: 'दाल मखनी',
    veg: true,
    variants: [
      { label: 'Half', price_paise: 11000 },
      { label: 'Full', price_paise: 19000 },
    ],
  },
  {
    categoryEn: 'Dal & Sabzi',
    categoryHi: 'दाल और सब्ज़ी',
    name: 'Paneer Butter Masala',
    name_hi: 'पनीर बटर मसाला',
    veg: true,
    variants: [
      { label: 'Half', price_paise: 14000 },
      { label: 'Full', price_paise: 24000 },
    ],
  },
  {
    categoryEn: 'Dal & Sabzi',
    categoryHi: 'दाल और सब्ज़ी',
    name: 'Kadhai Paneer',
    name_hi: 'कड़ाही पनीर',
    veg: true,
    variants: [
      { label: 'Half', price_paise: 14000 },
      { label: 'Full', price_paise: 24000 },
    ],
  },
  {
    categoryEn: 'Dal & Sabzi',
    categoryHi: 'दाल और सब्ज़ी',
    name: 'Mix Veg',
    name_hi: 'मिक्स वेज',
    veg: true,
    variants: [
      { label: 'Half', price_paise: 9000 },
      { label: 'Full', price_paise: 15000 },
    ],
  },
  {
    categoryEn: 'Dal & Sabzi',
    categoryHi: 'दाल और सब्ज़ी',
    name: 'Shahi Paneer',
    name_hi: 'शाही पनीर',
    veg: true,
    variants: [
      { label: 'Half', price_paise: 13000 },
      { label: 'Full', price_paise: 22000 },
    ],
  },
  {
    categoryEn: 'Dal & Sabzi',
    categoryHi: 'दाल और सब्ज़ी',
    name: 'Chicken Curry',
    name_hi: 'चिकन करी',
    veg: false,
    variants: [
      { label: 'Half', price_paise: 18000 },
      { label: 'Full', price_paise: 32000 },
    ],
  },
  // Roti & Paratha
  {
    categoryEn: 'Roti & Paratha',
    categoryHi: 'रोटी और पराठा',
    name: 'Tandoori Roti',
    name_hi: 'तंदूरी रोटी',
    veg: true,
    variants: [{ label: 'Piece', price_paise: 1500 }],
  },
  {
    categoryEn: 'Roti & Paratha',
    categoryHi: 'रोटी और पराठा',
    name: 'Butter Tandoori Roti',
    name_hi: 'बटर तंदूरी रोटी',
    veg: true,
    variants: [{ label: 'Piece', price_paise: 2000 }],
  },
  {
    categoryEn: 'Roti & Paratha',
    categoryHi: 'रोटी और पराठा',
    name: 'Butter Naan',
    name_hi: 'बटर नान',
    veg: true,
    variants: [{ label: 'Piece', price_paise: 4500 }],
  },
  {
    categoryEn: 'Roti & Paratha',
    categoryHi: 'रोटी और पराठा',
    name: 'Aloo Paratha',
    name_hi: 'आलू पराठा',
    veg: true,
    variants: [{ label: 'Piece', price_paise: 6000 }],
  },
  {
    categoryEn: 'Roti & Paratha',
    categoryHi: 'रोटी और पराठा',
    name: 'Lachha Paratha',
    name_hi: 'लच्छा पराठा',
    veg: true,
    variants: [{ label: 'Piece', price_paise: 4000 }],
  },
  // Rice & Thali
  {
    categoryEn: 'Rice & Thali',
    categoryHi: 'चावल और थाली',
    name: 'Jeera Rice',
    name_hi: 'जीरा राइस',
    veg: true,
    variants: [
      { label: 'Half', price_paise: 7000 },
      { label: 'Full', price_paise: 12000 },
    ],
  },
  {
    categoryEn: 'Rice & Thali',
    categoryHi: 'चावल और थाली',
    name: 'Veg Thali',
    name_hi: 'वेज थाली',
    veg: true,
    variants: [{ label: 'Plate', price_paise: 14000 }],
  },
  {
    categoryEn: 'Rice & Thali',
    categoryHi: 'चावल और थाली',
    name: 'Special Dhaba Thali',
    name_hi: 'स्पेशल ढाबा थाली',
    veg: true,
    variants: [{ label: 'Plate', price_paise: 19000 }],
  },
  // Chai & Drinks
  {
    categoryEn: 'Chai & Drinks',
    categoryHi: 'चाय और पेय',
    name: 'Kulhad Chai',
    name_hi: 'कुल्हड़ चाय',
    veg: true,
    variants: [{ label: 'Cup', price_paise: 2000 }],
  },
  {
    categoryEn: 'Chai & Drinks',
    categoryHi: 'चाय और पेय',
    name: 'Masala Lassi',
    name_hi: 'मसाला लस्सी',
    veg: true,
    variants: [{ label: 'Glass', price_paise: 5000 }],
  },
  {
    categoryEn: 'Chai & Drinks',
    categoryHi: 'चाय और पेय',
    name: 'Mineral Water',
    name_hi: 'पानी की बोतल',
    veg: true,
    variants: [{ label: '1L', price_paise: 2000 }],
  },
];

let seedInFlight: Promise<string> | null = null;

export function ensureSeeded(): Promise<string> {
  if (!seedInFlight) {
    seedInFlight = runSeedOnce().catch((err) => {
      seedInFlight = null;
      throw err;
    });
  }
  return seedInFlight;
}

async function runSeedOnce(): Promise<string> {
  const existing = await db.restaurants.toCollection().first();
  if (existing) {
    return existing.id;
  }

  const now = new Date().toISOString();
  const trialEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  // In real (non-demo) mode, NEVER seed demo PINs or shared demo restaurant ID.
  // Owners sign in and configure their own restaurant and PIN during onboarding.
  if (!isDemoModeEnabled()) {
    const newRestaurantId = crypto.randomUUID();
    const blankRestaurant: Restaurant = {
      id: newRestaurantId,
      name: 'My Dhaba',
      address: '',
      phone: '',
      gstin: '',
      gst_mode: 'off',
      gst_rate_bps: 500,
      upi_id: '',
      upi_payee_name: '',
      device_series: 'A',
      cashier_max_discount_pct: 10,
      plan_id: 'free',
      trial_ends_at: trialEnd,
      onboarded: false,
      created_at: now,
      updated_at: now,
    };
    await db.restaurants.add(blankRestaurant);
    return newRestaurantId;
  }

  const restaurantId = DEFAULT_RESTAURANT_ID;

  const restaurant: Restaurant = {
    id: restaurantId,
    name: 'Sharma Highway Dhaba',
    address: 'NH-48, Near Bypass Chowk, Jaipur',
    phone: '9876543210',
    gstin: '',
    gst_mode: 'exclusive',
    gst_rate_bps: 500, // 5% CGST 2.5% + SGST 2.5%
    upi_id: 'sharmadhaba@upi',
    upi_payee_name: 'Sharma Highway Dhaba',
    device_series: 'A',
    cashier_max_discount_pct: 10,
    plan_id: 'pro',
    trial_ends_at: trialEnd,
    onboarded: true,
    created_at: now,
    updated_at: now,
  };

  const [ownerHash, cashierHash, waiterHash, kitchenHash] = await Promise.all([
    hashPin('1234'),
    hashPin('2222'),
    hashPin('3333'),
    hashPin('4444'),
  ]);

  const users: StaffUser[] = [
    {
      id: '00000000-0000-4000-8000-000000000101',
      restaurant_id: restaurantId,
      name: 'Rajesh Sharma',
      phone: '9876543210',
      role: 'owner',
      pin_hash: ownerHash,
      active: true,
      failed_attempts: 0,
      locked_until: null,
      created_at: now,
    },
    {
      id: '00000000-0000-4000-8000-000000000102',
      restaurant_id: restaurantId,
      name: 'Amit Verma',
      phone: '9876543211',
      role: 'cashier',
      pin_hash: cashierHash,
      active: true,
      failed_attempts: 0,
      locked_until: null,
      created_at: now,
    },
    {
      id: '00000000-0000-4000-8000-000000000103',
      restaurant_id: restaurantId,
      name: 'Raju Kumar',
      phone: '9876543212',
      role: 'waiter',
      pin_hash: waiterHash,
      active: true,
      failed_attempts: 0,
      locked_until: null,
      created_at: now,
    },
    {
      id: '00000000-0000-4000-8000-000000000104',
      restaurant_id: restaurantId,
      name: 'Sunil Ustad',
      phone: '9876543213',
      role: 'kitchen',
      pin_hash: kitchenHash,
      active: true,
      failed_attempts: 0,
      locked_until: null,
      created_at: now,
    },
  ];

  // Categories, Menu Items, Variants
  const catMap = new Map<string, Category>();
  const categories: Category[] = [];
  const items: MenuItem[] = [];
  const variants: ItemVariant[] = [];

  NORTH_INDIAN_DHABA_TEMPLATE.forEach((entry, idx) => {
    let cat = catMap.get(entry.categoryEn);
    if (!cat) {
      cat = {
        id: crypto.randomUUID(),
        restaurant_id: restaurantId,
        name: entry.categoryEn,
        name_hi: entry.categoryHi,
        sort_order: categories.length,
      };
      catMap.set(entry.categoryEn, cat);
      categories.push(cat);
    }

    const itemId = crypto.randomUUID();
    items.push({
      id: itemId,
      restaurant_id: restaurantId,
      category_id: cat.id,
      name: entry.name,
      name_hi: entry.name_hi,
      veg: entry.veg,
      available: true,
      sort_order: idx,
    });

    entry.variants.forEach((v) => {
      variants.push({
        id: crypto.randomUUID(),
        restaurant_id: restaurantId,
        item_id: itemId,
        label: v.label,
        price_paise: v.price_paise,
      });
    });
  });

  // Tables
  const tables: DiningTable[] = [
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'T1', area: 'Hall', seats: 4, status: 'free', active_order_id: null },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'T2', area: 'Hall', seats: 4, status: 'free', active_order_id: null },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'T3', area: 'Hall', seats: 6, status: 'free', active_order_id: null },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'T4', area: 'Hall', seats: 4, status: 'free', active_order_id: null },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'T5', area: 'Bahar', seats: 4, status: 'free', active_order_id: null },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'T6', area: 'Bahar', seats: 6, status: 'free', active_order_id: null },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'A1', area: 'AC', seats: 4, status: 'free', active_order_id: null },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'A2', area: 'AC', seats: 6, status: 'free', active_order_id: null },
  ];

  // Sample customers for Khata
  const customers: Customer[] = [
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'Vikram Truck Transport', phone: '9829001122', balance_paise: 145000, created_at: now },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'Ramesh Petrol Pump', phone: '9829003344', balance_paise: 48000, created_at: now },
  ];

  // Sample stock items
  const stockItems: StockItem[] = [
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'Atta (Wheat Flour)', unit: 'kg', qty: 45, low_limit: 20, updated_at: now },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'Toor Dal', unit: 'kg', qty: 8, low_limit: 10, updated_at: now },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'Paneer', unit: 'kg', qty: 3, low_limit: 5, updated_at: now },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'Milk', unit: 'L', qty: 24, low_limit: 10, updated_at: now },
    { id: crypto.randomUUID(), restaurant_id: restaurantId, name: 'Cooking Oil', unit: 'L', qty: 18, low_limit: 10, updated_at: now },
  ];

  // Sample expenses for today
  const expenses: Expense[] = [
    {
      id: crypto.randomUUID(),
      restaurant_id: restaurantId,
      category: 'Sabzi / Mandi',
      amount_paise: 185000,
      note: 'Morning fresh vegetables & dhaniya',
      date: getTodayKey(),
      created_by: 'Rajesh Sharma',
      created_at: now,
    },
    {
      id: crypto.randomUUID(),
      restaurant_id: restaurantId,
      category: 'Dairy',
      amount_paise: 96000,
      note: 'Milk & paneer delivery',
      date: getTodayKey(),
      created_by: 'Rajesh Sharma',
      created_at: now,
    },
  ];

  await db.transaction(
    'rw',
    [db.restaurants, db.users, db.categories, db.menu_items, db.item_variants, db.dining_tables, db.customers, db.stock_items, db.expenses],
    async () => {
      await db.restaurants.add(restaurant);
      await db.users.bulkAdd(users);
      await db.categories.bulkAdd(categories);
      await db.menu_items.bulkAdd(items);
      await db.item_variants.bulkAdd(variants);
      await db.dining_tables.bulkAdd(tables);
      await db.customers.bulkAdd(customers);
      await db.stock_items.bulkAdd(stockItems);
      await db.expenses.bulkAdd(expenses);
    }
  );

  return restaurantId;
}
