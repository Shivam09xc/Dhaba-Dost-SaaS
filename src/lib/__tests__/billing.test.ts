import { describe, expect, it } from 'vitest';
import {
  buildUpiUri,
  buildWhatsAppBillUrl,
  calculateBillTotals,
  discountFromPercent,
  formatRupees,
  parseRupeesToPaise,
} from '../billing';

describe('calculateBillTotals — GST modes', () => {
  it('calculates totals with GST off', () => {
    const result = calculateBillTotals({
      lines: [
        { qty: 2, unitPricePaise: 15000 },
        { qty: 1, unitPricePaise: 5000 },
      ],
      gstMode: 'off',
      gstRateBps: 500, // ignored when mode is off
    });

    expect(result).toEqual({
      subtotalPaise: 35000,
      discountPaise: 0,
      taxablePaise: 35000,
      cgstPaise: 0,
      sgstPaise: 0,
      totalTaxPaise: 0,
      roundOffPaise: 0,
      totalPaise: 35000,
    });
  });

  it('calculates GST exclusive at 5%', () => {
    const result = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 20000 }],
      gstMode: 'exclusive',
      gstRateBps: 500,
    });

    expect(result).toEqual({
      subtotalPaise: 20000,
      discountPaise: 0,
      taxablePaise: 20000,
      cgstPaise: 500,
      sgstPaise: 500,
      totalTaxPaise: 1000,
      roundOffPaise: 0,
      totalPaise: 21000,
    });
  });

  it('calculates GST exclusive at 18%', () => {
    const result = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 100000 }],
      gstMode: 'exclusive',
      gstRateBps: 1800,
    });

    expect(result).toEqual({
      subtotalPaise: 100000,
      discountPaise: 0,
      taxablePaise: 100000,
      cgstPaise: 9000,
      sgstPaise: 9000,
      totalTaxPaise: 18000,
      roundOffPaise: 0,
      totalPaise: 118000,
    });
  });

  it('calculates GST inclusive at 5%', () => {
    const result = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 21000 }],
      gstMode: 'inclusive',
      gstRateBps: 500,
    });

    expect(result).toEqual({
      subtotalPaise: 21000,
      discountPaise: 0,
      taxablePaise: 20000,
      cgstPaise: 500,
      sgstPaise: 500,
      totalTaxPaise: 1000,
      roundOffPaise: 0,
      totalPaise: 21000,
    });
  });

  it('calculates GST inclusive at 18%', () => {
    const result = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 118000 }],
      gstMode: 'inclusive',
      gstRateBps: 1800,
    });

    expect(result).toEqual({
      subtotalPaise: 118000,
      discountPaise: 0,
      taxablePaise: 100000,
      cgstPaise: 9000,
      sgstPaise: 9000,
      totalTaxPaise: 18000,
      roundOffPaise: 0,
      totalPaise: 118000,
    });
  });

  it('assigns odd 1-paisa remainder to CGST in exclusive and inclusive modes', () => {
    // 5% of 100 paise = 5 paise -> CGST 3, SGST 2
    const excl5 = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 100 }],
      gstMode: 'exclusive',
      gstRateBps: 500,
      roundToNearestRupee: false,
    });
    expect(excl5.totalTaxPaise).toBe(5);
    expect(excl5.cgstPaise).toBe(3);
    expect(excl5.sgstPaise).toBe(2);
    expect(excl5.cgstPaise + excl5.sgstPaise).toBe(excl5.totalTaxPaise);
    expect(excl5.totalPaise).toBe(105);

    // 18% of 15 paise = 2.7 -> rounds to 3 paise -> CGST 2, SGST 1
    const excl18 = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 15 }],
      gstMode: 'exclusive',
      gstRateBps: 1800,
      roundToNearestRupee: false,
    });
    expect(excl18.totalTaxPaise).toBe(3);
    expect(excl18.cgstPaise).toBe(2);
    expect(excl18.sgstPaise).toBe(1);

    // Inclusive: 100 paise at 5% -> taxable 95, tax 5 -> CGST 3, SGST 2
    const incl5 = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 100 }],
      gstMode: 'inclusive',
      gstRateBps: 500,
      roundToNearestRupee: false,
    });
    expect(incl5.taxablePaise).toBe(95);
    expect(incl5.totalTaxPaise).toBe(5);
    expect(incl5.cgstPaise).toBe(3);
    expect(incl5.sgstPaise).toBe(2);
    expect(incl5.totalPaise).toBe(100);
  });
});

describe('calculateBillTotals — discounts & round-off', () => {
  it('applies fixed discount before GST calculation', () => {
    const result = calculateBillTotals({
      lines: [{ qty: 2, unitPricePaise: 25000 }],
      discountPaise: 10000,
      gstMode: 'exclusive',
      gstRateBps: 500,
    });

    expect(result.subtotalPaise).toBe(50000);
    expect(result.discountPaise).toBe(10000);
    expect(result.taxablePaise).toBe(40000);
    expect(result.totalTaxPaise).toBe(2000);
    expect(result.totalPaise).toBe(42000);
  });

  it('clamps discount to subtotal and ignores negative discounts', () => {
    const over = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 12000 }],
      discountPaise: 50000,
      gstMode: 'exclusive',
      gstRateBps: 500,
    });
    expect(over.discountPaise).toBe(12000);
    expect(over.taxablePaise).toBe(0);
    expect(over.totalTaxPaise).toBe(0);
    expect(over.totalPaise).toBe(0);

    const neg = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 12000 }],
      discountPaise: -500,
      gstMode: 'off',
      gstRateBps: 0,
    });
    expect(neg.discountPaise).toBe(0);
    expect(neg.totalPaise).toBe(12000);
  });

  it('computes discountFromPercent and clamps to 0–100%', () => {
    expect(discountFromPercent(50000, 10)).toBe(5000);
    expect(discountFromPercent(19999, 15)).toBe(3000);
    expect(discountFromPercent(50000, -5)).toBe(0);
    expect(discountFromPercent(50000, 150)).toBe(50000);
  });

  it('rounds total to nearest rupee when enabled and preserves paise when disabled', () => {
    // 10040 -> rounds down to 10000 (-40 paise)
    const down = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 10040 }],
      gstMode: 'off',
      gstRateBps: 0,
      roundToNearestRupee: true,
    });
    expect(down.roundOffPaise).toBe(-40);
    expect(down.totalPaise).toBe(10000);

    // 10050 -> rounds up to 10100 (+50 paise)
    const up = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 10050 }],
      gstMode: 'off',
      gstRateBps: 0,
      roundToNearestRupee: true,
    });
    expect(up.roundOffPaise).toBe(50);
    expect(up.totalPaise).toBe(10100);

    // disabled
    const exact = calculateBillTotals({
      lines: [{ qty: 1, unitPricePaise: 10040 }],
      gstMode: 'off',
      gstRateBps: 0,
      roundToNearestRupee: false,
    });
    expect(exact.roundOffPaise).toBe(0);
    expect(exact.totalPaise).toBe(10040);
  });
});

describe('formatRupees, parseRupeesToPaise, buildUpiUri, buildWhatsAppBillUrl', () => {
  it('formats paise into Indian Rupee strings', () => {
    expect(formatRupees(0)).toBe('₹0');
    expect(formatRupees(0, true)).toBe('₹0.00');
    expect(formatRupees(12500)).toBe('₹125');
    expect(formatRupees(12500, true)).toBe('₹125.00');
    expect(formatRupees(12550)).toBe('₹125.50');
    expect(formatRupees(12505)).toBe('₹125.05');
    expect(formatRupees(12345600)).toBe('₹1,23,456');
    expect(formatRupees(-2500)).toBe('-₹25');
    expect(formatRupees(-2550)).toBe('-₹25.50');
    expect(formatRupees(Number.NaN)).toBe('₹0');
  });

  it('parses rupee strings safely into integer paise', () => {
    expect(parseRupeesToPaise('120')).toBe(12000);
    expect(parseRupeesToPaise('120.5')).toBe(12050);
    expect(parseRupeesToPaise('120.55')).toBe(12055);
    expect(parseRupeesToPaise('₹ 1,250.75')).toBe(125075);
    expect(parseRupeesToPaise('')).toBe(0);
    expect(parseRupeesToPaise('abc')).toBe(0);
    expect(parseRupeesToPaise('19.99')).toBe(1999);
  });

  it('builds a valid UPI payment URI', () => {
    const uri = buildUpiUri({
      upiId: 'sharmadhaba@upi',
      payeeName: 'Sharma Dhaba',
      amountPaise: 45250,
      note: 'Bill A/26-27/00001',
    });

    expect(uri.startsWith('upi://pay?')).toBe(true);
    const params = new URLSearchParams(uri.replace('upi://pay?', ''));
    expect(params.get('pa')).toBe('sharmadhaba@upi');
    expect(params.get('pn')).toBe('Sharma Dhaba');
    expect(params.get('am')).toBe('452.50');
    expect(params.get('cu')).toBe('INR');
    expect(params.get('tn')).toBe('Bill A/26-27/00001');
  });

  it('clamps UPI amount to non-negative and truncates note to 60 chars', () => {
    const uri = buildUpiUri({
      upiId: ' test@upi ',
      payeeName: ' Dhaba ',
      amountPaise: -100,
      note: 'x'.repeat(80),
    });
    const params = new URLSearchParams(uri.replace('upi://pay?', ''));
    expect(params.get('am')).toBe('0.00');
    expect(params.get('tn')?.length).toBe(60);
    expect(params.get('pa')).toBe('test@upi');
  });

  it('builds WhatsApp bill URL with and without 10-digit Indian phone', () => {
    const withPhone = buildWhatsAppBillUrl({
      phone: '98765 43210',
      restaurantName: 'Sharma Dhaba',
      billNo: 'A/26-27/00042',
      totalPaise: 54000,
      itemsSummary: '2x Dal Tadka, 4x Roti',
    });
    expect(withPhone.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    const decoded = decodeURIComponent(withPhone.split('?text=')[1]);
    expect(decoded).toContain('*Sharma Dhaba*');
    expect(decoded).toContain('Bill No: A/26-27/00042');
    expect(decoded).toContain('2x Dal Tadka, 4x Roti');
    expect(decoded).toContain('*Total: ₹540*');
    expect(decoded).toContain('Dhanyavaad!');

    const withoutPhone = buildWhatsAppBillUrl({
      restaurantName: 'Sharma Dhaba',
      billNo: 'A/26-27/00043',
      totalPaise: 12050,
      itemsSummary: '1x Paneer Tikka',
    });
    expect(withoutPhone.startsWith('https://wa.me/?text=')).toBe(true);
  });
});

describe('10 realistic dhaba bill calculations (exact integer paise)', () => {
  it('1. Chai + Samosa tapri order (GST off)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 2, unitPricePaise: 1500 }, // 2x Chai @ ₹15
        { qty: 3, unitPricePaise: 2000 }, // 3x Samosa @ ₹20
      ],
      gstMode: 'off',
      gstRateBps: 0,
    });
    expect(res).toEqual({
      subtotalPaise: 9000,
      discountPaise: 0,
      taxablePaise: 9000,
      cgstPaise: 0,
      sgstPaise: 0,
      totalTaxPaise: 0,
      roundOffPaise: 0,
      totalPaise: 9000,
    });
  });

  it('2. Solo lunch thali + chaas (GST off)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 1, unitPricePaise: 18000 }, // Veg Thali @ ₹180
        { qty: 1, unitPricePaise: 3000 }, // Chaas @ ₹30
      ],
      gstMode: 'off',
      gstRateBps: 500,
    });
    expect(res.subtotalPaise).toBe(21000);
    expect(res.totalTaxPaise).toBe(0);
    expect(res.totalPaise).toBe(21000);
  });

  it('3. Family dinner (5% GST exclusive, exact rupee)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 1, unitPricePaise: 22000 }, // Dal Makhani @ ₹220
        { qty: 1, unitPricePaise: 28000 }, // Paneer Butter Masala @ ₹280
        { qty: 4, unitPricePaise: 4500 }, // 4x Butter Naan @ ₹45
        { qty: 2, unitPricePaise: 14000 }, // 2x Jeera Rice @ ₹140
      ],
      gstMode: 'exclusive',
      gstRateBps: 500,
    });
    expect(res).toEqual({
      subtotalPaise: 96000,
      discountPaise: 0,
      taxablePaise: 96000,
      cgstPaise: 2400,
      sgstPaise: 2400,
      totalTaxPaise: 4800,
      roundOffPaise: 0,
      totalPaise: 100800,
    });
  });

  it('4. Morning paratha breakfast (5% GST exclusive, odd split + round down)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 1, unitPricePaise: 7000 }, // Aloo Paratha @ ₹70
        { qty: 1, unitPricePaise: 1500 }, // Chai @ ₹15
      ],
      gstMode: 'exclusive',
      gstRateBps: 500,
    });
    // 5% of 8500 = 425 -> CGST 213, SGST 212; 8925 rounds down to 8900 (-25)
    expect(res).toEqual({
      subtotalPaise: 8500,
      discountPaise: 0,
      taxablePaise: 8500,
      cgstPaise: 213,
      sgstPaise: 212,
      totalTaxPaise: 425,
      roundOffPaise: -25,
      totalPaise: 8900,
    });
  });

  it('5. Parcel order (5% GST exclusive, odd split + round up)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 1, unitPricePaise: 16500 }, // Shahi Paneer @ ₹165
        { qty: 2, unitPricePaise: 1500 }, // 2x Tandoori Roti @ ₹15
      ],
      gstMode: 'exclusive',
      gstRateBps: 500,
    });
    // 5% of 19500 = 975 -> CGST 488, SGST 487; 20475 rounds up to 20500 (+25)
    expect(res).toEqual({
      subtotalPaise: 19500,
      discountPaise: 0,
      taxablePaise: 19500,
      cgstPaise: 488,
      sgstPaise: 487,
      totalTaxPaise: 975,
      roundOffPaise: 25,
      totalPaise: 20500,
    });
  });

  it('6. Regular customer dinner with 10% discount + 5% GST exclusive', () => {
    const subtotal = 2 * 32000 + 6 * 2000 + 6000; // 82000
    const discount = discountFromPercent(subtotal, 10); // 8200
    const res = calculateBillTotals({
      lines: [
        { qty: 2, unitPricePaise: 32000 }, // 2x Chicken Curry @ ₹320
        { qty: 6, unitPricePaise: 2000 }, // 6x Butter Roti @ ₹20
        { qty: 1, unitPricePaise: 6000 }, // Green Salad @ ₹60
      ],
      discountPaise: discount,
      gstMode: 'exclusive',
      gstRateBps: 500,
    });
    // net = 73800, 5% tax = 3690 -> 77490 rounds up to 77500 (+10)
    expect(res).toEqual({
      subtotalPaise: 82000,
      discountPaise: 8200,
      taxablePaise: 73800,
      cgstPaise: 1845,
      sgstPaise: 1845,
      totalTaxPaise: 3690,
      roundOffPaise: 10,
      totalPaise: 77500,
    });
  });

  it('7. AC hall biryani meal (5% GST inclusive)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 1, unitPricePaise: 21000 }, // Veg Biryani @ ₹210
        { qty: 1, unitPricePaise: 5000 }, // Raita @ ₹50
        { qty: 1, unitPricePaise: 6000 }, // Gulab Jamun @ ₹60
      ],
      gstMode: 'inclusive',
      gstRateBps: 500,
    });
    // taxable = round(32000 * 10000 / 10500) = 30476, tax = 1524
    expect(res).toEqual({
      subtotalPaise: 32000,
      discountPaise: 0,
      taxablePaise: 30476,
      cgstPaise: 762,
      sgstPaise: 762,
      totalTaxPaise: 1524,
      roundOffPaise: 0,
      totalPaise: 32000,
    });
  });

  it('8. Room service snack (18% GST exclusive, round down)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 2, unitPricePaise: 25000 }, // 2x Paneer Tikka @ ₹250
        { qty: 2, unitPricePaise: 4000 }, // 2x Cold Drink @ ₹40
      ],
      gstMode: 'exclusive',
      gstRateBps: 1800,
    });
    // 18% of 58000 = 10440; 68440 rounds down to 68400 (-40)
    expect(res).toEqual({
      subtotalPaise: 58000,
      discountPaise: 0,
      taxablePaise: 58000,
      cgstPaise: 5220,
      sgstPaise: 5220,
      totalTaxPaise: 10440,
      roundOffPaise: -40,
      totalPaise: 68400,
    });
  });

  it('9. Highway group meal with ₹100 fixed discount + 5% GST inclusive', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 5, unitPricePaise: 14000 }, // 5x Dal Tadka @ ₹140
        { qty: 20, unitPricePaise: 1200 }, // 20x Tawa Roti @ ₹12
        { qty: 5, unitPricePaise: 5500 }, // 5x Lassi @ ₹55
      ],
      discountPaise: 10000,
      gstMode: 'inclusive',
      gstRateBps: 500,
    });
    // subtotal = 121500, net = 111500, taxable = round(111500 * 10000 / 10500) = 106190, tax = 5310
    expect(res).toEqual({
      subtotalPaise: 121500,
      discountPaise: 10000,
      taxablePaise: 106190,
      cgstPaise: 2655,
      sgstPaise: 2655,
      totalTaxPaise: 5310,
      roundOffPaise: 0,
      totalPaise: 111500,
    });
  });

  it('10. Cafe combo (18% GST inclusive)', () => {
    const res = calculateBillTotals({
      lines: [
        { qty: 1, unitPricePaise: 9900 }, // Cold Coffee @ ₹99
        { qty: 1, unitPricePaise: 10000 }, // Sandwich @ ₹100
      ],
      gstMode: 'inclusive',
      gstRateBps: 1800,
    });
    // taxable = round(19900 * 10000 / 11800) = 16864, tax = 3036
    expect(res).toEqual({
      subtotalPaise: 19900,
      discountPaise: 0,
      taxablePaise: 16864,
      cgstPaise: 1518,
      sgstPaise: 1518,
      totalTaxPaise: 3036,
      roundOffPaise: 0,
      totalPaise: 19900,
    });
  });
});
