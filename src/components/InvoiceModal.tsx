import { Download, Printer, X } from 'lucide-react';
import type { InvoiceItem } from '../lib/types';
import { formatCurrency, formatMonthLabel } from '../lib/types';
import { downloadInvoicePdf } from '../lib/exportUtils';

interface InvoiceModalProps {
  invoice: InvoiceItem | null;
  mode: 'invoice' | 'receipt';
  onClose: () => void;
}

export function InvoiceModal({ invoice, mode, onClose }: InvoiceModalProps) {
  if (!invoice) return null;

  const isReceipt = mode === 'receipt' && invoice.status === 'Paid';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl overflow-hidden shadow-2xl my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-[#0B1F3A] text-white no-print">
          <div>
            <h3 className="text-base font-semibold">
              {isReceipt ? 'Payment Receipt' : 'Monthly Rent Invoice'}
            </h3>
            <p className="text-xs text-slate-300 font-mono tabular-nums mt-0.5">
              {invoice.invoice_number}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadInvoicePdf(invoice, mode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-white text-[#0B1F3A] hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#1D3D6B] text-white hover:bg-[#28518A] transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice preview"
              className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-slate-200">
            <div>
              <p className="text-lg font-bold text-[#0B1F3A]">DormDesk Residences</p>
              <p className="text-sm text-slate-500 mt-0.5">
                Hostel Administration & Accounts Office
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs font-medium text-slate-500">
                {isReceipt ? 'Receipt Reference' : 'Invoice Number'}
              </p>
              <p className="text-sm font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                {invoice.invoice_number}
              </p>
              <p
                className={`text-xs font-semibold mt-1 ${
                  invoice.status === 'Paid'
                    ? 'text-emerald-700'
                    : invoice.status === 'Overdue'
                      ? 'text-red-700'
                      : 'text-amber-700'
                }`}
              >
                Status: {invoice.status}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500">Billed To</p>
              <p className="font-semibold text-slate-900">{invoice.student_name}</p>
              <p className="text-slate-600 font-mono text-xs">{invoice.student_code}</p>
              <p className="text-slate-600 text-xs">{invoice.student_email}</p>
              <p className="text-slate-600 text-xs">{invoice.student_phone}</p>
              <p className="text-slate-800 font-medium pt-1">
                Room {invoice.room_number} · Bed {invoice.bed_number}
              </p>
            </div>
            <div className="space-y-1.5 sm:text-right">
              <p className="text-xs font-semibold text-slate-500">Billing Summary</p>
              <p className="text-xs text-slate-600">
                Billing Month:{' '}
                <span className="font-medium text-slate-900">
                  {formatMonthLabel(invoice.billing_month)}
                </span>
              </p>
              <p className="text-xs text-slate-600">
                Invoice Date:{' '}
                <span className="font-mono tabular-nums text-slate-900">{invoice.invoice_date}</span>
              </p>
              <p className="text-xs text-slate-600">
                Due Date:{' '}
                <span className="font-mono tabular-nums text-slate-900">{invoice.due_date}</span>
              </p>
              <p className="text-xs text-slate-600">
                Payment Date:{' '}
                <span className="font-mono tabular-nums text-slate-900">
                  {invoice.payment_date || 'Pending'}
                </span>
              </p>
              <p className="text-xs text-slate-600">
                Transaction ID:{' '}
                <span className="font-mono tabular-nums text-slate-900">
                  {invoice.transaction_id || '—'}
                </span>
              </p>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                <tr>
                  <th className="text-left font-semibold px-4 py-3">Description</th>
                  <th className="text-left font-semibold px-4 py-3">Room / Bed</th>
                  <th className="text-right font-semibold px-4 py-3">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="px-4 py-3 text-slate-900">
                    Monthly Hostel Rent ({formatMonthLabel(invoice.billing_month)})
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">
                    {invoice.room_number} / {invoice.bed_number}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                    {formatCurrency(invoice.rent_amount)}
                  </td>
                </tr>
                {invoice.late_fee > 0 && (
                  <tr>
                    <td className="px-4 py-3 text-slate-900">Late Payment Charge</td>
                    <td className="px-4 py-3 text-xs text-slate-500">Overdue fee</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-red-700">
                      {formatCurrency(invoice.late_fee)}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200">
                <tr>
                  <td colSpan={2} className="px-4 py-3 text-right font-semibold text-slate-800">
                    Total Payable
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-base text-[#0B1F3A] tabular-nums">
                    {formatCurrency(invoice.total_amount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-500">
            <span>
              {invoice.status === 'Paid'
                ? `Settled via ${invoice.payment_method || 'Verified Payment'}`
                : 'Payment pending. Settle online via the Student Portal or at the Hostel Office.'}
            </span>
            <span>Generated by DormDesk</span>
          </div>
        </div>
      </div>
    </div>
  );
}
