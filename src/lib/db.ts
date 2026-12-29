import Dexie, { type Table } from 'dexie';
import type {
  AuditLog,
  Bill,
  BillCounter,
  Category,
  Customer,
  DayClosing,
  DiningTable,
  Expense,
  ItemVariant,
  KhataEntry,
  Kot,
  MenuItem,
  Order,
  OrderItem,
  Restaurant,
  StaffUser,
  StockItem,
  StockMove,
  SyncQueueItem,
} from '@/types/domain';

export class DhabaDostDB extends Dexie {
  restaurants!: Table<Restaurant, string>;
  users!: Table<StaffUser, string>;
  categories!: Table<Category, string>;
  menu_items!: Table<MenuItem, string>;
  item_variants!: Table<ItemVariant, string>;
  dining_tables!: Table<DiningTable, string>;
  orders!: Table<Order, string>;
  order_items!: Table<OrderItem, string>;
  kots!: Table<Kot, string>;
  bills!: Table<Bill, string>;
  bill_counters!: Table<BillCounter, string>;
  customers!: Table<Customer, string>;
  khata_entries!: Table<KhataEntry, string>;
  expenses!: Table<Expense, string>;
  stock_items!: Table<StockItem, string>;
  stock_moves!: Table<StockMove, string>;
  day_closings!: Table<DayClosing, string>;
  audit_logs!: Table<AuditLog, string>;
  sync_queue!: Table<SyncQueueItem, string>;

  constructor(name = 'DhabaDostDB') {
    super(name);
    this.version(1).stores({
      restaurants: 'id, name',
      users: 'id, restaurant_id, role, active',
      categories: 'id, restaurant_id, sort_order',
      menu_items: 'id, restaurant_id, category_id, available',
      item_variants: 'id, restaurant_id, item_id',
      dining_tables: 'id, restaurant_id, area, status',
      orders: 'id, restaurant_id, table_id, status, created_at',
      order_items: 'id, restaurant_id, order_id, kot_id',
      kots: 'id, restaurant_id, order_id, status, created_at',
      bills: 'id, restaurant_id, financial_year, bill_no, status, created_at',
      customers: 'id, restaurant_id, name, phone',
      khata_entries: 'id, restaurant_id, customer_id, created_at',
      expenses: 'id, restaurant_id, date, category',
      stock_items: 'id, restaurant_id, name',
      stock_moves: 'id, restaurant_id, stock_item_id, created_at',
      day_closings: 'id, restaurant_id, date',
      audit_logs: 'id, restaurant_id, record_id, created_at',
      sync_queue: 'id, restaurant_id, table, status, created_at',
    });

    this.version(2).stores({
      bill_counters: 'id, restaurant_id, financial_year, device_series',
    });
  }
}

export const db = new DhabaDostDB();
