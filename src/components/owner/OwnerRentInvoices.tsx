import React, { useEffect, useState } from 'react';
import {
  Banknote,
  CalendarPlus,
  Download,
  Edit2,
  Eye,
  FileText,
  Search,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { InvoiceItem, PaymentItem, RentRecordItem } from '../../lib/types';
import { formatCurrency, formatMonthLabel } from '../../lib/types';
import { downloadInvoicePdf } from '../../lib/exportUtils';
import { InvoiceModal } from '../InvoiceModal';

interface OwnerRentInvoicesProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function OwnerRentInvoices({ showToast }: OwnerRentInvoicesProps) {
  const [subTab, setSubTab] = useState<'rent' | 'invoices' | 'payments'>('rent');
  const [rentRecords, setRentRecords] = useState<RentRecordItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Paid' | 'Pending' | 'Overdue'>('All');

  // Generate Monthly Modal
  const [genOpen, setGenOpen] = useState(false);
  const defaultMonth = new Date().toISOString().slice(0, 7);
  const [billingMonth, setBillingMonth] = useState(defaultMonth);
  const [dueDate, setDueDate] = useState(`${defaultMonth}-05`);
  const [saving, setSaving] = useState(false);

  // Edit Rent / Late Fee Modal
  const [editingRent, setEditingRent] = useState<RentRecordItem | null>(null);
  const [editBaseRent, setEditBaseRent] = useState(0);
  const [editLateFee, setEditLateFee] = useState(0);
  const [editDueDate, setEditDueDate] = useState('');
  const [editStatus, setEditStatus] = useState<RentRecordItem['status']>('Pending');

  // Record Offline Payment Modal
  const [offlineRent, setOfflineRent] = useState<RentRecordItem | null>(null);
  const [offlineMethod, setOfflineMethod] = useState<'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque' | 'Card'>('Cash');
  const [offlineRef, setOfflineRef] = useState('');
  const [offlineNotes, setOfflineNotes] = useState('');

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
      showToast('error', err instanceof Error ? err.message : 'Failed to load billing records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleGenerateMonthly(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/rent/generate-monthly', {
        method: 'POST',
        body: JSON.stringify({ billingMonth, dueDate }),
      });
      showToast('success', res.message);
      setGenOpen(false);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to generate monthly invoices.');
    } finally {
      setSaving(false);
    }
  }

  function openEditRent(r: RentRecordItem) {
    setEditingRent(r);
    setEditBaseRent(r.base_rent);
    setEditLateFee(r.late_fee);
    setEditDueDate(r.due_date);
    setEditStatus(r.status);
  }

  async function handleSaveRentEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRent) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/rent/${editingRent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          baseRent: Number(editBaseRent),
          lateFee: Number(editLateFee),
          dueDate: editDueDate,
          status: editStatus,
        }),
      });
      showToast('success', res.message);
      setEditingRent(null);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update rent.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordOffline(e: React.FormEvent) {
    e.preventDefault();
    if (!offlineRent) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/payments/offline', {
        method: 'POST',
        body: JSON.stringify({
          rentRecordId: offlineRent.id,
          paymentMethod: offlineMethod,
          referenceNumber: offlineRef.trim(),
          notes: offlineNotes.trim(),
        }),
      });
      showToast('success', res.message);
      setOfflineRent(null);
      setOfflineRef('');
      setOfflineNotes('');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not record payment.');
    } finally {
      setSaving(false);
    }
  }

  const totalCollected = rentRecords
    .filter((r) => r.status === 'Paid')
    .reduce((sum, r) => sum + r.total_amount, 0);
  const totalPending = rentRecords
    .filter((r) => r.status === 'Pending')
    .reduce((sum, r) => sum + r.total_amount, 0);
  const totalOverdue = rentRecords
    .filter((r) => r.status === 'Overdue')
    .reduce((sum, r) => sum + r.total_amount, 0);

  const filteredRent = rentRecords.filter((r) => {
    const matchesStatus = statusFilter === 'All' || r.status === statusFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      (r.student_name || '').toLowerCase().includes(q) ||
      (r.invoice_number || '').toLowerCase().includes(q) ||
      (r.room_number || '').toLowerCase().includes(q) ||
      r.billing_month.includes(q);
    return matchesStatus && matchesSearch;
  });

  const filteredInvoices = invoices.filter((inv) => {
    const matchesStatus = statusFilter === 'All' || inv.status === statusFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      inv.invoice_number.toLowerCase().includes(q) ||
      inv.student_name.toLowerCase().includes(q) ||
      inv.room_number.toLowerCase().includes(q) ||
      inv.billing_month.includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Total Collected Rent</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums mt-1.5">
            {formatCurrency(totalCollected)}
          </p>
          <p className="text-xs text-slate-500 mt-1">{payments.length} verified settlements</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Pending Dues</p>
          <p className="text-2xl font-bold font-mono text-amber-700 tabular-nums mt-1.5">
            {formatCurrency(totalPending)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Awaiting settlement</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Overdue Rent</p>
          <p className="text-2xl font-bold font-mono text-red-700 tabular-nums mt-1.5">
            {formatCurrency(totalOverdue)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Past due date</p>
        </div>
      </div>

      {/* Sub-Tabs & Bulk Generate Button */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('rent')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'rent' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rent Ledger ({rentRecords.length})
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
            onClick={() => setSubTab('payments')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'payments' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Payment History ({payments.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setGenOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#0B1F3A] text-white hover:bg-[#132C50] transition-colors whitespace-nowrap"
        >
          <CalendarPlus className="w-3.5 h-3.5" />
          Generate Monthly Invoices
        </button>
      </div>

      {/* Search & Status Filter */}
      {subTab !== 'payments' && (
        <div className="flex flex-wrap items-center gap-3 bg-white p-4 rounded-xl border border-slate-200">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, room, invoice number, or YYYY-MM..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['All', 'Paid', 'Pending', 'Overdue'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* RENT LEDGER TAB */}
      {subTab === 'rent' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3.5">Student & Room</th>
                  <th className="text-left font-semibold px-4 py-3.5">Month / Due</th>
                  <th className="text-right font-semibold px-4 py-3.5">Base Rent</th>
                  <th className="text-right font-semibold px-4 py-3.5">Late Fee</th>
                  <th className="text-right font-semibold px-4 py-3.5">Total</th>
                  <th className="text-left font-semibold px-4 py-3.5">Status</th>
                  <th className="text-right font-semibold px-5 py-3.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                      Loading rent records...
                    </td>
                  </tr>
                ) : filteredRent.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                      No rent records match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredRent.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{r.student_name}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {r.room_number ? `Rm ${r.room_number} · ${r.bed_number}` : r.student_code}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-medium text-slate-800">{formatMonthLabel(r.billing_month)}</p>
                        <p className="font-mono text-slate-500 tabular-nums">Due {r.due_date}</p>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(r.base_rent)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                        {r.late_fee > 0 ? (
                          <span className="text-red-700">{formatCurrency(r.late_fee)}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-bold tabular-nums text-slate-900">
                        {formatCurrency(r.total_amount)}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold">
                        <span
                          className={
                            r.status === 'Paid'
                              ? 'text-emerald-700'
                              : r.status === 'Overdue'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {r.status !== 'Paid' && (
                            <button
                              type="button"
                              onClick={() => {
                                setOfflineRent(r);
                                setOfflineMethod('Cash');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C50]"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              Record Offline
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditRent(r)}
                            title="Edit rent or late fee"
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* INVOICES & RECEIPTS TAB */}
      {subTab === 'invoices' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3.5">Invoice No</th>
                  <th className="text-left font-semibold px-4 py-3.5">Student & Room</th>
                  <th className="text-left font-semibold px-4 py-3.5">Period & Due</th>
                  <th className="text-right font-semibold px-4 py-3.5">Amount</th>
                  <th className="text-left font-semibold px-4 py-3.5">Status</th>
                  <th className="text-right font-semibold px-5 py-3.5">Document</th>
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
                      <td className="px-5 py-3.5">
                        <p className="font-mono font-semibold text-[#0B1F3A]">{inv.invoice_number}</p>
                        <p className="text-xs font-mono text-slate-400">{inv.invoice_date}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">{inv.student_name}</p>
                        <p className="text-xs font-mono text-slate-500">
                          Rm {inv.room_number} · {inv.bed_number}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        <p>{formatMonthLabel(inv.billing_month)}</p>
                        <p className="font-mono text-slate-400">Due {inv.due_date}</p>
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
                            View / Print
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadInvoicePdf(inv, inv.status === 'Paid' ? 'receipt' : 'invoice')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C50]"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {inv.status === 'Paid' ? 'Receipt PDF' : 'Invoice PDF'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PAYMENT HISTORY TAB */}
      {subTab === 'payments' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3.5">Transaction ID</th>
                  <th className="text-left font-semibold px-4 py-3.5">Student</th>
                  <th className="text-left font-semibold px-4 py-3.5">Billing Month</th>
                  <th className="text-left font-semibold px-4 py-3.5">Method / Mode</th>
                  <th className="text-left font-semibold px-4 py-3.5">Paid At</th>
                  <th className="text-right font-semibold px-5 py-3.5">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      <FileText className="w-6 h-6 text-slate-300 mx-auto mb-1" />
                      No payments recorded yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-mono font-semibold text-[#0B1F3A]">{p.transaction_id}</p>
                        {p.invoice_number && (
                          <p className="text-xs font-mono text-slate-400">{p.invoice_number}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">{p.student_name}</p>
                        <p className="text-xs font-mono text-slate-500">{p.student_code}</p>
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

      {/* GENERATE MONTHLY INVOICES MODAL */}
      {genOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">Generate Monthly Rent Invoices</h3>
              <button type="button" onClick={() => setGenOpen(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleGenerateMonthly} className="space-y-4 mt-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Automatically generates rent records and unique invoice numbers for all active
                allocated students who have not yet been billed for the selected month.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Billing Month (YYYY-MM)
                </label>
                <input
                  type="month"
                  required
                  value={billingMonth}
                  onChange={(e) => {
                    setBillingMonth(e.target.value);
                    setDueDate(`${e.target.value}-05`);
                  }}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setGenOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50]"
                >
                  {saving ? 'Generating...' : 'Generate Invoices'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT RENT / LATE FEE MODAL */}
      {editingRent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">
                Edit Rent — {editingRent.student_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRent(null)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRentEdit} className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Base Rent (INR)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={editBaseRent}
                    onChange={(e) => setEditBaseRent(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Late Fee (INR)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={editLateFee}
                    onChange={(e) => setEditLateFee(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    required
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as RentRecordItem['status'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Overdue">Overdue</option>
                    <option value="Paid">Paid</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingRent(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
                >
                  {saving ? 'Saving...' : 'Update Rent & Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD OFFLINE PAYMENT MODAL */}
      {offlineRent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">Record Offline Payment</h3>
              <button
                type="button"
                onClick={() => setOfflineRent(null)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRecordOffline} className="space-y-4 mt-4">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="font-semibold text-slate-900">{offlineRent.student_name}</p>
                <p className="text-slate-600">
                  Billing Month: {formatMonthLabel(offlineRent.billing_month)}
                </p>
                <p className="font-mono text-sm font-bold text-[#0B1F3A]">
                  Amount Due: {formatCurrency(offlineRent.total_amount)}
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Payment Method
                </label>
                <select
                  value={offlineMethod}
                  onChange={(e) =>
                    setOfflineMethod(e.target.value as 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque' | 'Card')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">Direct UPI</option>
                  <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Card">POS Card</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reference / Receipt Number (Optional)
                </label>
                <input
                  type="text"
                  value={offlineRef}
                  onChange={(e) => setOfflineRef(e.target.value)}
                  placeholder="Auto-generated if left blank"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={offlineNotes}
                  onChange={(e) => setOfflineNotes(e.target.value)}
                  placeholder="e.g., Received at hostel office counter"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setOfflineRent(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
                >
                  {saving ? 'Recording...' : 'Confirm Payment & Issue Receipt'}
                </button>
              </div>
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
