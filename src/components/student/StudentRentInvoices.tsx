import React, { useEffect, useState } from 'react';
import {
  CreditCard,
  Download,
  Eye,
  Lock,
  ShieldCheck,
  Smartphone,
  Building,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { AuthUser, InvoiceItem, PaymentItem, RentRecordItem } from '../../lib/types';
import { formatCurrency, formatMonthLabel } from '../../lib/types';
import { downloadInvoicePdf } from '../../lib/exportUtils';
import { InvoiceModal } from '../InvoiceModal';

interface StudentRentInvoicesProps {
  user: AuthUser;
  showToast: (type: 'success' | 'error', text: string) => void;
}

interface OrderResponse {
  mode: 'live' | 'sandbox';
  keyId: string;
  orderId: string;
  amount: number;
  amountPaise: number;
  currency: string;
  receipt: string;
  billingMonth: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function StudentRentInvoices({ user, showToast }: StudentRentInvoicesProps) {
  const [subTab, setSubTab] = useState<'dues' | 'invoices' | 'history'>('dues');
  const [rentRecords, setRentRecords] = useState<RentRecordItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [invoiceFilter, setInvoiceFilter] = useState<'All' | 'Paid' | 'Pending' | 'Overdue'>('All');

  // Checkout Modal State (for sandbox gateway checkout)
  const [checkoutOrder, setCheckoutOrder] = useState<{
    rent: RentRecordItem;
    order: OrderResponse;
  } | null>(null);
  const [payTab, setPayTab] = useState<'Razorpay UPI' | 'Razorpay Card' | 'Razorpay NetBanking'>('Razorpay UPI');
  const [upiId, setUpiId] = useState('student@upi');
  const [cardLast4, setCardLast4] = useState('4242');
  const [bankName, setBankName] = useState('State Bank of India');
  const [processingPay, setProcessingPay] = useState(false);

  // Invoice Print/View Modal
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceItem | null>(null);
  const [previewMode, setPreviewMode] = useState<'invoice' | 'receipt'>('invoice');

  async function loadAll() {
    setLoading(true);
    try {
      const [rData, iData, pData] = await Promise.all([
        apiFetch<RentRecordItem[]>('/api/rent'),
        apiFetch<InvoiceItem[]>('/api/invoices'),
        apiFetch<PaymentItem[]>('/api/payments'),
      ]);
      setRentRecords(rData);
      setInvoices(iData);
      setPayments(pData);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load rent & invoices.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function initiatePayment(rent: RentRecordItem) {
    setProcessingPay(true);
    try {
      const order = await apiFetch<OrderResponse>('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({ rentRecordId: rent.id }),
      });

      if (order.mode === 'live') {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
          showToast('error', 'Razorpay Checkout SDK could not be loaded.');
          setProcessingPay(false);
          return;
        }
        const rzp = new window.Razorpay({
          key: order.keyId,
          amount: order.amountPaise,
          currency: order.currency,
          name: 'DormDesk Residences',
          description: `Hostel Rent (${formatMonthLabel(rent.billing_month)})`,
          order_id: order.orderId,
          prefill: { name: user.name, email: user.email, contact: user.phone },
          theme: { color: '#0B1F3A' },
          handler: async (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            try {
              const verifyRes = await apiFetch<{ message: string }>('/api/payments/verify', {
                method: 'POST',
                body: JSON.stringify({
                  rentRecordId: rent.id,
                  ...response,
                  paymentMethod: 'Razorpay Online',
                }),
              });
              showToast('success', verifyRes.message);
              await loadAll();
            } catch (err) {
              showToast('error', err instanceof Error ? err.message : 'Payment verification failed.');
            }
          },
        });
        rzp.open();
      } else {
        setCheckoutOrder({ rent, order });
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not initiate payment.');
    } finally {
      setProcessingPay(false);
    }
  }

  async function handleCompleteSandboxCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!checkoutOrder) return;
    setProcessingPay(true);
    try {
      const authRes = await apiFetch<{
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
        method: string;
      }>('/api/payments/sandbox-authorize', {
        method: 'POST',
        body: JSON.stringify({
          orderId: checkoutOrder.order.orderId,
          method: payTab,
        }),
      });

      const verifyRes = await apiFetch<{ message: string }>('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          rentRecordId: checkoutOrder.rent.id,
          razorpay_order_id: authRes.razorpay_order_id,
          razorpay_payment_id: authRes.razorpay_payment_id,
          razorpay_signature: authRes.razorpay_signature,
          paymentMethod: authRes.method,
        }),
      });

      showToast('success', verifyRes.message);
      setCheckoutOrder(null);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Payment verification failed.');
    } finally {
      setProcessingPay(false);
    }
  }

  const pendingRent = rentRecords.filter((r) => r.status !== 'Paid');
  const totalDue = pendingRent.reduce((sum, r) => sum + r.total_amount, 0);
  const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);

  const filteredInvoices = invoices.filter(
    (inv) => invoiceFilter === 'All' || inv.status === invoiceFilter
  );

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Outstanding Rent Dues</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1.5 ${
              totalDue > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {formatCurrency(totalDue)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {pendingRent.length} unpaid {pendingRent.length === 1 ? 'invoice' : 'invoices'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Total Paid to Date</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums mt-1.5">
            {formatCurrency(totalPaid)}
          </p>
          <p className="text-xs text-slate-500 mt-1">{payments.length} verified payments</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Total Invoices</p>
          <p className="text-2xl font-bold font-mono text-[#0B1F3A] tabular-nums mt-1.5">
            {invoices.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Downloadable PDF receipts & invoices</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setSubTab('dues')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            subTab === 'dues' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Pending Rent ({pendingRent.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('invoices')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            subTab === 'invoices' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Invoices & Receipts ({invoices.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('history')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            subTab === 'history' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Payment History ({payments.length})
        </button>
      </div>

      {/* PENDING RENT TAB */}
      {subTab === 'dues' && (
        <div className="space-y-4">
          {loading ? (
            <div className="h-36 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ) : pendingRent.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
              <ShieldCheck className="w-8 h-8 text-emerald-700 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-900">All monthly rent dues are paid</p>
              <p className="text-xs text-slate-500 mt-1">
                Download your paid payment receipts from the Invoices & Receipts tab.
              </p>
            </div>
          ) : (
            pendingRent.map((r) => (
              <div
                key={r.id}
                className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#0B1F3A]">
                      {r.invoice_number || `RENT-${r.id}`}
                    </span>
                    <span>·</span>
                    <span
                      className={`font-semibold ${
                        r.status === 'Overdue' ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-1">
                    Monthly Hostel Rent — {formatMonthLabel(r.billing_month)}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Base Rent: <span className="font-mono">{formatCurrency(r.base_rent)}</span>
                    {r.late_fee > 0 && (
                      <>
                        {' '}
                        · Late Charge:{' '}
                        <span className="font-mono text-red-700">{formatCurrency(r.late_fee)}</span>
                      </>
                    )}{' '}
                    · Due Date: <span className="font-mono">{r.due_date}</span>
                  </p>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <p className="text-xs text-slate-500">Total Payable</p>
                    <p className="text-xl font-bold font-mono text-[#0B1F3A] tabular-nums">
                      {formatCurrency(r.total_amount)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={processingPay}
                    onClick={() => initiatePayment(r)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    <CreditCard className="w-4 h-4" />
                    Pay Online
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* INVOICES & RECEIPTS TAB */}
      {subTab === 'invoices' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(['All', 'Paid', 'Pending', 'Overdue'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setInvoiceFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  invoiceFilter === st ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3.5">Invoice No</th>
                    <th className="text-left font-semibold px-4 py-3.5">Billing Period</th>
                    <th className="text-left font-semibold px-4 py-3.5">Due / Payment Date</th>
                    <th className="text-right font-semibold px-4 py-3.5">Amount</th>
                    <th className="text-left font-semibold px-4 py-3.5">Status</th>
                    <th className="text-right font-semibold px-5 py-3.5">Downloads</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                        No invoices found.
                      </td>
                    </tr>
                  ) : (
                    filteredInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 font-mono font-semibold text-[#0B1F3A]">
                          {inv.invoice_number}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700">
                          {formatMonthLabel(inv.billing_month)} · Rm {inv.room_number} ({inv.bed_number})
                        </td>
                        <td className="px-4 py-3.5 text-xs font-mono text-slate-600 tabular-nums">
                          {inv.payment_date ? `Paid ${inv.payment_date.slice(0, 10)}` : `Due ${inv.due_date}`}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                          {formatCurrency(inv.total_amount)}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold">
                          <span
                            className={
                              inv.status === 'Paid'
                                ? 'text-emerald-700'
                                : inv.status === 'Overdue'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewInvoice(inv);
                                setPreviewMode(inv.status === 'Paid' ? 'receipt' : 'invoice');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadInvoicePdf(inv, 'invoice')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C50]"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Invoice PDF
                            </button>
                            {inv.status === 'Paid' && (
                              <button
                                type="button"
                                onClick={() => downloadInvoicePdf(inv, 'receipt')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-emerald-200 text-emerald-800 hover:bg-emerald-50 rounded-md"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Receipt PDF
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PAYMENT HISTORY TAB */}
      {subTab === 'history' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3.5">Transaction ID</th>
                  <th className="text-left font-semibold px-4 py-3.5">Invoice</th>
                  <th className="text-left font-semibold px-4 py-3.5">Month</th>
                  <th className="text-left font-semibold px-4 py-3.5">Method</th>
                  <th className="text-left font-semibold px-4 py-3.5">Payment Date</th>
                  <th className="text-right font-semibold px-5 py-3.5">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No payment transactions yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#0B1F3A]">
                        {p.transaction_id}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                        {p.invoice_number || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        {formatMonthLabel(p.billing_month)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        {p.payment_method} · {p.payment_mode}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-mono text-slate-500 tabular-nums">
                        {p.paid_at}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-bold text-emerald-700 tabular-nums">
                        {formatCurrency(p.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RAZORPAY VERIFIED CHECKOUT MODAL (SANDBOX MODE) */}
      {checkoutOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-2xl">
            <div className="bg-[#0B1F3A] text-white px-6 py-5 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-300">DormDesk Residences · Razorpay Checkout</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-0.5">
                  {formatCurrency(checkoutOrder.order.amount)}
                </p>
                <p className="text-[11px] font-mono text-slate-300 mt-0.5">
                  Order {checkoutOrder.order.orderId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOrder(null)}
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCompleteSandboxCheckout} className="p-6 space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'Razorpay UPI', label: 'UPI', icon: Smartphone },
                    { id: 'Razorpay Card', label: 'Card', icon: CreditCard },
                    { id: 'Razorpay NetBanking', label: 'NetBanking', icon: Building },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPayTab(m.id)}
                      className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                        payTab === m.id ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {payTab === 'Razorpay UPI' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    UPI ID / VPA
                  </label>
                  <input
                    type="text"
                    required
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="yourname@okhdfcbank"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              )}

              {payTab === 'Razorpay Card' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Card Last 4 Digits (Test Mode)
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={4}
                      value={cardLast4}
                      onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))}
                      className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {payTab === 'Razorpay NetBanking' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Select Bank
                  </label>
                  <select
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option>State Bank of India</option>
                    <option>HDFC Bank</option>
                    <option>ICICI Bank</option>
                    <option>Axis Bank</option>
                    <option>Kotak Mahindra Bank</option>
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
                <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Verified server-side with HMAC-SHA256 payment signature</span>
              </div>

              <button
                type="submit"
                disabled={processingPay}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-semibold rounded-lg hover:bg-[#132C50] transition-colors disabled:opacity-60"
              >
                {processingPay
                  ? 'Verifying Payment...'
                  : `Pay ${formatCurrency(checkoutOrder.order.amount)} Securely`}
              </button>
            </form>
          </div>
        </div>
      )}

      <InvoiceModal
        invoice={previewInvoice}
        mode={previewMode}
        onClose={() => setPreviewInvoice(null)}
      />
    </div>
  );
}
