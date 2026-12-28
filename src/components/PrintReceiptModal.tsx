import React, { useState } from 'react';
import { Printer, MessageCircle } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { Bill, Restaurant } from '@/types/domain';
import { formatRupees, buildWhatsAppBillUrl } from '@/lib/billing';
import { itemLabel, t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import { Button, Modal } from '@/components/ui/Primitives';

interface PrintReceiptModalProps {
  open: boolean;
  onClose: () => void;
  bill: Bill | null;
  restaurant: Restaurant | null | undefined;
  /** Optional unpaid UPI QR to print directly on the bill for customer scan-to-pay */
  unpaidUpiQrUri?: string;
  unpaidUpiRef?: string;
  unpaidUpiAmountPaise?: number;
}

export function PrintReceiptModal({
  open,
  onClose,
  bill,
  restaurant,
  unpaidUpiQrUri,
  unpaidUpiRef,
  unpaidUpiAmountPaise,
}: PrintReceiptModalProps) {
  const language = useAppStore((s) => s.language);
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>('58mm');

  if (!bill) return null;

  const itemsSummary = bill.items
    .map((it) => `${itemLabel(it, language)} (${it.variant_label}) x${it.qty} = ${formatRupees(it.line_total_paise)}`)
    .join('\n');

  const whatsappUrl = buildWhatsAppBillUrl({
    restaurantName: restaurant?.name ?? 'Dhaba Dost',
    billNo: bill.bill_no,
    totalPaise: bill.total_paise,
    itemsSummary,
  });

  const handlePrint = () => {
    window.print();
  };

  const formattedDate = new Date(bill.created_at).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const gstRatePct = (bill.gst_rate_bps / 100).toFixed(bill.gst_rate_bps % 100 === 0 ? 0 : 1);
  const halfRatePct = (bill.gst_rate_bps / 200).toFixed(bill.gst_rate_bps % 200 === 0 ? 0 : 1);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${t('printReceipt', language)} — ${bill.bill_no}`}
      closeLabel={t('close', language)}
      maxWidthClass="max-w-md"
      footer={
        <div className="flex flex-col sm:flex-row gap-2">
          <Button variant="primary" fullWidth onClick={handlePrint}>
            <Printer className="w-5 h-5" />
            <span>{t('printReceipt', language)}</span>
          </Button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 text-base font-semibold rounded-xl w-full bg-success text-white border border-success hover:bg-green-800 transition-colors"
          >
            <MessageCircle className="w-5 h-5" />
            <span>{t('whatsappShare', language)}</span>
          </a>
        </div>
      }
    >
      {/* Paper size toggle */}
      <div className="flex items-center justify-between gap-2 mb-4">
        <span className="text-sm font-semibold text-muted">
          {language === 'hi' ? 'पेपर साइज' : 'Paper Width'}
        </span>
        <div className="inline-flex rounded-xl border border-border bg-bg p-1 gap-1">
          {(['58mm', '80mm'] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setPaperWidth(w)}
              className={[
                'min-h-[40px] px-4 rounded-lg text-sm font-bold cursor-pointer transition-colors',
                paperWidth === w
                  ? 'bg-primary text-white'
                  : 'bg-transparent text-ink hover:bg-border/50',
              ].join(' ')}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      {/* Preview container */}
      <div className="flex justify-center bg-bg border border-border rounded-xl p-4 overflow-x-auto">
        <div
          id="thermal-receipt-root"
          style={
            {
              '--receipt-width': paperWidth,
              width: paperWidth === '58mm' ? '260px' : '340px',
            } as React.CSSProperties
          }
          className="bg-white text-black font-mono text-xs leading-snug p-4 border border-border shadow-sm"
        >
          {/* Header */}
          <div className="text-center border-b border-dashed border-black pb-2 mb-2">
            <div className="text-base font-bold uppercase tracking-wide">
              {restaurant?.name ?? 'Dhaba Dost'}
            </div>
            {restaurant?.address && <div>{restaurant.address}</div>}
            {restaurant?.phone && <div>Ph: {restaurant.phone}</div>}
            {restaurant?.gstin && <div>GSTIN: {restaurant.gstin}</div>}
            {bill.status === 'cancelled' && (
              <div className="mt-1 font-bold uppercase border border-black px-2 py-0.5 inline-block">
                *** {t('billCancelled', language)} ***
              </div>
            )}
            {unpaidUpiQrUri && (
              <div className="mt-1 font-bold uppercase border border-black px-2 py-0.5 inline-block">
                *** {language === 'hi' ? 'अदत्त बिल (UNPAID)' : 'UNPAID BILL'} ***
              </div>
            )}
          </div>

          {/* Meta */}
          <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5">
            <div className="flex justify-between gap-2">
              <span>Bill: {bill.bill_no}</span>
              <span>{bill.table_label}</span>
            </div>
            <div>Date: {formattedDate}</div>
            <div>Type: {bill.order_type === 'parcel' ? 'Parcel' : 'Dine-In'}</div>
          </div>

          {/* Items */}
          <div className="border-b border-dashed border-black pb-2 mb-2">
            <div className="flex justify-between font-bold border-b border-black/40 pb-1 mb-1">
              <span className="flex-1">Item</span>
              <span className="w-8 text-right">Qty</span>
              <span className="w-16 text-right">Amt</span>
            </div>
            {bill.items.map((it, idx) => (
              <div key={idx} className="flex justify-between items-start gap-1 py-0.5">
                <div className="flex-1">
                  <div>{itemLabel(it, language)}</div>
                  <div className="text-[10px] opacity-80">
                    {it.variant_label} @ {formatRupees(it.unit_price_paise)}
                  </div>
                </div>
                <span className="w-8 text-right tabular-nums">{it.qty}</span>
                <span className="w-16 text-right tabular-nums">
                  {formatRupees(it.line_total_paise)}
                </span>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="space-y-0.5 border-b border-dashed border-black pb-2 mb-2">
            <div className="flex justify-between">
              <span>{t('subtotal', language)}</span>
              <span className="tabular-nums">{formatRupees(bill.subtotal_paise, true)}</span>
            </div>
            {bill.discount_paise > 0 && (
              <div className="flex justify-between">
                <span>
                  {t('discount', language)}
                  {bill.discount_label ? ` (${bill.discount_label})` : ''}
                </span>
                <span className="tabular-nums">-{formatRupees(bill.discount_paise, true)}</span>
              </div>
            )}
            {bill.gst_mode !== 'off' && (bill.cgst_paise > 0 || bill.sgst_paise > 0) && (
              <>
                <div className="text-[10px] opacity-80">
                  GST {gstRatePct}% ({bill.gst_mode})
                </div>
                <div className="flex justify-between">
                  <span>CGST ({halfRatePct}%)</span>
                  <span className="tabular-nums">{formatRupees(bill.cgst_paise, true)}</span>
                </div>
                <div className="flex justify-between">
                  <span>SGST ({halfRatePct}%)</span>
                  <span className="tabular-nums">{formatRupees(bill.sgst_paise, true)}</span>
                </div>
              </>
            )}
            {bill.round_off_paise !== 0 && (
              <div className="flex justify-between">
                <span>{t('roundOff', language)}</span>
                <span className="tabular-nums">
                  {bill.round_off_paise > 0 ? '+' : ''}
                  {formatRupees(bill.round_off_paise, true)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold pt-1 border-t border-black/50 mt-1">
              <span>{t('grandTotal', language)}</span>
              <span className="tabular-nums">{formatRupees(bill.total_paise)}</span>
            </div>
          </div>

          {/* Payments */}
          {!unpaidUpiQrUri && bill.payments.length > 0 && (
            <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5">
              {bill.payments.map((p) => (
                <div key={p.id}>
                  <div className="flex justify-between uppercase">
                    <span>
                      {p.mode}
                      {p.customer_name ? ` (${p.customer_name})` : ''}
                    </span>
                    <span className="tabular-nums">{formatRupees(p.amount_paise)}</span>
                  </div>
                  {p.reference_id && (
                    <div className="text-[9px] opacity-80">Ref: {p.reference_id}</div>
                  )}
                  {p.confirmed_by && (
                    <div className="text-[9px] opacity-80">Confirmed by: {p.confirmed_by}</div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Optional Unpaid UPI QR */}
          {unpaidUpiQrUri && (
            <div className="border-b border-dashed border-black pb-2 mb-2 flex flex-col items-center text-center gap-1">
              <div className="font-bold uppercase text-[11px]">
                {language === 'hi' ? 'स्कैन करके पेमेंट करें' : 'Scan & Pay via UPI'}
              </div>
              <QRCodeSVG value={unpaidUpiQrUri} size={132} />
              <div className="font-bold text-sm tabular-nums">
                {formatRupees(unpaidUpiAmountPaise ?? bill.total_paise, true)}
              </div>
              <div className="text-[10px]">
                {restaurant?.upi_payee_name || restaurant?.name}
              </div>
              <div className="text-[10px]">{restaurant?.upi_id}</div>
              {unpaidUpiRef && (
                <div className="text-[9px] opacity-80">Ref: {unpaidUpiRef}</div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="text-center pt-1">
            <div className="font-bold">
              {language === 'hi' ? 'धन्यवाद! फिर पधारें 🙏' : 'Dhanyavaad! Fir aaiyega!'}
            </div>
            <div className="text-[10px] opacity-75 mt-0.5">Powered by Dhaba Dost</div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
