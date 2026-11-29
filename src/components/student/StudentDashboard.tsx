import { useEffect, useState } from 'react';
import { ArrowRight, Download, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { ComplaintItem, InvoiceItem, NotificationItem, RentRecordItem } from '../../lib/types';
import { formatCurrency, formatMonthLabel } from '../../lib/types';
import { downloadInvoicePdf } from '../../lib/exportUtils';

interface StudentDashboardData {
  profile: {
    name: string;
    email: string;
    phone: string;
    student_code: string;
    college_or_work: string;
    joining_date: string;
    room_number: string | null;
    room_type: string | null;
    floor_number: number | null;
    facilities: string | null;
    bed_number: string | null;
    allocated_rent: number | null;
    allocated_at: string | null;
  };
  nextDue: RentRecordItem | null;
  pendingSummary: { pendingCount: number; pendingTotal: number };
  recentInvoices: InvoiceItem[];
  complaints: ComplaintItem[];
  bookingRequests: Array<{
    id: number;
    room_number: string;
    room_type: string;
    bed_number: string;
    monthly_rent: number;
    status: string;
    created_at: string;
  }>;
  notifications: NotificationItem[];
}

interface StudentDashboardProps {
  onNavigate: (tab: string) => void;
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function StudentDashboard({ onNavigate, showToast }: StudentDashboardProps) {
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [imgError, setImgError] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    try {
      const res = await apiFetch<StudentDashboardData>('/api/student/dashboard');
      setData(res);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load student dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="h-44 rounded-xl bg-white border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const { profile, nextDue, pendingSummary, recentInvoices, complaints, bookingRequests, notifications } = data;
  let parsedFacilities: string[] = [];
  if (profile.facilities) {
    try {
      parsedFacilities = JSON.parse(profile.facilities);
    } catch {
      parsedFacilities = [];
    }
  }

  const paymentStatusLabel =
    pendingSummary.pendingCount === 0
      ? 'All Settled'
      : nextDue?.status === 'Overdue'
        ? 'Overdue'
        : 'Payment Due';

  return (
    <div className="space-y-6">
      {/* Welcome & Room Showcase Banner */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-slate-500">
              {profile.student_code} · Joined {profile.joining_date}
            </p>
            <h2 className="text-2xl font-bold text-[#0B1F3A] mt-1">
              Welcome back, {profile.name}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {profile.college_or_work || profile.email}
            </p>
          </div>

          {profile.room_number ? (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-mono font-bold text-[#0B1F3A]">
                  Room {profile.room_number} · Bed {profile.bed_number}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-700">{profile.room_type}</span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-600">Floor {profile.floor_number}</span>
              </div>
              {parsedFacilities.length > 0 && (
                <p className="text-xs text-slate-500">{parsedFacilities.join(' · ')}</p>
              )}
            </div>
          ) : (
            <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-amber-800">
                No room allocated yet. Browse available rooms to submit a bed booking request.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('rooms')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50]"
              >
                Browse Available Rooms
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 relative min-h-[180px] bg-[#0B1F3A]">
          {!imgError ? (
            <img
              src="/src/assets/images/hostel_room_interior_1795887815963.jpg"
              alt="Modern hostel room interior"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0B1F3A] to-[#1D3D6B]" />
          )}
        </div>
      </div>

      {/* Key Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Allocated Bed</p>
          <p className="text-xl font-bold font-mono text-[#0B1F3A] tabular-nums mt-1.5">
            {profile.bed_number || 'Unassigned'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {profile.room_number ? `Room ${profile.room_number} · ${profile.room_type}` : 'Request a vacant bed'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Rent</p>
          <p className="text-xl font-bold font-mono text-slate-900 tabular-nums mt-1.5">
            {profile.allocated_rent ? formatCurrency(profile.allocated_rent) : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">Standard monthly tariff</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Next Rent Due Date</p>
          <p className="text-xl font-bold font-mono text-slate-900 tabular-nums mt-1.5">
            {nextDue ? nextDue.due_date : 'No Dues'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {nextDue ? `${formatMonthLabel(nextDue.billing_month)} · ${formatCurrency(nextDue.total_amount)}` : 'Up to date'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Payment Status</p>
            <p
              className={`text-xl font-bold mt-1.5 ${
                pendingSummary.pendingCount === 0
                  ? 'text-emerald-700'
                  : nextDue?.status === 'Overdue'
                    ? 'text-red-700'
                    : 'text-amber-700'
              }`}
            >
              {paymentStatusLabel}
            </p>
          </div>
          {pendingSummary.pendingCount > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate('rent')}
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#0B1F3A] hover:underline"
            >
              Pay {formatCurrency(pendingSummary.pendingTotal)} Online
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <p className="text-xs text-slate-500 mt-1">Zero outstanding balance</p>
          )}
        </div>
      </div>

      {/* Pending Bed Requests Notice */}
      {bookingRequests.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="text-sm font-semibold text-[#0B1F3A]">Pending Bed Allocation Requests</h3>
          <div className="mt-2 divide-y divide-slate-100">
            {bookingRequests.map((req) => (
              <div key={req.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-700">
                  Requested <span className="font-mono font-semibold">Room {req.room_number} · Bed {req.bed_number}</span> ({req.room_type}) at {formatCurrency(req.monthly_rent)}/mo
                </span>
                <span className="font-semibold text-amber-700">Awaiting Owner Approval</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Invoices & Complaint Status */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Recent Invoices</h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={loadDashboard}
                className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('rent')}
                className="text-xs font-medium text-[#1D3D6B] hover:underline"
              >
                All Invoices
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {recentInvoices.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No invoices issued yet.
              </div>
            ) : (
              recentInvoices.map((inv) => (
                <div key={inv.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-mono font-semibold text-[#0B1F3A]">
                      {inv.invoice_number}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatMonthLabel(inv.billing_month)} · Due {inv.due_date}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(inv.total_amount)}
                      </p>
                      <p
                        className={`text-xs font-semibold ${
                          inv.status === 'Paid'
                            ? 'text-emerald-700'
                            : inv.status === 'Overdue'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {inv.status}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        downloadInvoicePdf(inv, inv.status === 'Paid' ? 'receipt' : 'invoice')
                      }
                      aria-label="Download PDF"
                      className="p-2 text-slate-600 hover:bg-slate-100 rounded-md"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Recent Complaints & Notifications</h3>
            <button
              type="button"
              onClick={() => onNavigate('support')}
              className="text-xs font-medium text-[#1D3D6B] hover:underline"
            >
              Support Desk
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {complaints.length === 0 && notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No recent complaints or notifications.
              </div>
            ) : (
              <>
                {complaints.slice(0, 3).map((c) => (
                  <div key={`c-${c.id}`} className="px-6 py-3.5 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{c.subject}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {c.category} · {c.staff_name ? `Assigned: ${c.staff_name}` : 'Awaiting staff'}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        c.status === 'Resolved'
                          ? 'text-emerald-700'
                          : c.status === 'In Progress'
                            ? 'text-[#1D3D6B]'
                            : 'text-amber-700'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                ))}
                {notifications.slice(0, 3).map((n) => (
                  <div key={`n-${n.id}`} className="px-6 py-3 bg-slate-50/50">
                    <p className="text-xs font-semibold text-slate-800">{n.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
