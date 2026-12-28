import { describe, expect, it } from 'vitest';
import { mapRecordForSupabase, resolveSupabaseTable } from '@/lib/syncMapper';

describe('syncMapper', () => {
  it('maps local dining_tables store name to Postgres tables', () => {
    expect(resolveSupabaseTable('dining_tables')).toBe('tables');
    expect(resolveSupabaseTable('bills')).toBe('bills');
  });

  it('strips local-only fields from bills before pushing to Supabase', () => {
    const { table, row } = mapRecordForSupabase('bills', {
      id: 'bill-1',
      restaurant_id: 'rest-1',
      order_id: 'ord-1',
      financial_year: '26-27',
      bill_no: 'A/26-27/00001',
      subtotal_paise: 19000,
      discount_paise: 0,
      cgst_paise: 475,
      sgst_paise: 475,
      round_off_paise: 50,
      total_paise: 20000,
      status: 'final',
      created_at: '2026-12-27T10:00:00.000Z',
      // local-only fields that do NOT exist on public.bills
      table_label: 'T1',
      order_type: 'dine_in',
      items: [],
      payments: [],
      taxable_paise: 19000,
      gst_rate_bps: 500,
      gst_mode: 'exclusive',
      created_by: 'Rajesh',
    });

    expect(table).toBe('bills');
    expect(row.bill_no).toBe('A/26-27/00001');
    expect(row.total_paise).toBe(20000);
    expect(row).not.toHaveProperty('table_label');
    expect(row).not.toHaveProperty('items');
    expect(row).not.toHaveProperty('payments');
    expect(row).not.toHaveProperty('taxable_paise');
    expect(row).not.toHaveProperty('created_by');
  });

  it('strips local-only fields from restaurants, kots, and audit_logs', () => {
    const rest = mapRecordForSupabase('restaurants', {
      id: 'r1',
      name: 'Dhaba',
      upi_id: 'd@upi',
      upi_payee_name: 'Dhaba Payee',
      onboarded: true,
      updated_at: '2026-12-27T10:00:00.000Z',
    });
    expect(rest.row).toHaveProperty('upi_id', 'd@upi');
    expect(rest.row).not.toHaveProperty('onboarded');
    expect(rest.row).not.toHaveProperty('upi_payee_name');
    expect(rest.row).not.toHaveProperty('updated_at');

    const kot = mapRecordForSupabase('kots', {
      id: 'k1',
      restaurant_id: 'r1',
      order_id: 'o1',
      number: 1,
      status: 'new',
      table_label: 'T1',
      items: [{ name: 'Chai' }],
      updated_at: '2026-12-27T10:00:00.000Z',
    });
    expect(kot.row).not.toHaveProperty('table_label');
    expect(kot.row).not.toHaveProperty('items');

    const audit = mapRecordForSupabase('audit_logs', {
      id: 'a1',
      restaurant_id: 'r1',
      user_id: 'u1',
      user_name: 'Rajesh',
      action: 'cancel_bill',
      record_type: 'bill',
      record_id: 'b1',
      detail: 'wrong entry',
    });
    expect(audit.row).toHaveProperty('action', 'cancel_bill');
    expect(audit.row).not.toHaveProperty('user_name');
  });
});
