import { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrency, formatMonthLabel } from '../../lib/types';

interface DashboardData {
  kpis: {
    totalRooms: number;
    totalBeds: number;
    occupiedBeds: number;
    vacantBeds: number;
    maintenanceBeds: number;
    totalStudents: number;
    pendingApprovals: number;
    pendingBedRequests: number;
    monthlyRevenue: number;
    pendingRent: number;
    totalComplaints: number;
    openComplaints: number;
  };
  charts: {
    revenueChart: Array<{ month: string; collected: number; pending: number }>;
    occupancyChart: Array<{ roomType: string; totalBeds: number; occupied: number; vacant: number }>;
    paymentStatusChart: Array<{ status: string; count: number; amount: number }>;
  };
  recentTransactions: Array<{
    id: number;
    transaction_id: string;
    amount: number;
    payment_method: string;
    payment_mode: string;
    paid_at: string;
    student_name: string;
    billing_month: string;
    invoice_number: string | null;
  }>;
  recentRegistrations: Array<{
    id: number;
    student_code: string;
    name: string;
    email: string;
    joining_date: string;
    approval_status: string;
    room_number: string | null;
    bed_number: string | null;
  }>;
}

interface OwnerDashboardProps {
  onNavigate: (tab: string) => void;
  showToast: (type: 'success' | 'error', text: string) => void;
}

const PIE_COLORS: Record<string, string> = {
  Paid: '#15803D',
  Pending: '#D97706',
  Overdue: '#B91C1C',
};

export function OwnerDashboard({ onNavigate, showToast }: OwnerDashboardProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadDashboard() {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardData>('/api/owner/dashboard');
      setData(res);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load dashboard.');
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
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />
          <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />
        </div>
      </div>
    );
  }

  const { kpis, charts, recentTransactions, recentRegistrations } = data;
  const occupancyPct =
    kpis.totalBeds > 0 ? Math.round((kpis.occupiedBeds / kpis.totalBeds) * 100) : 0;

  const kpiCards = [
    { label: 'Total Rooms', value: String(kpis.totalRooms), sub: 'Across all floors', action: 'rooms' },
    { label: 'Total Beds', value: String(kpis.totalBeds), sub: `${occupancyPct}% occupied`, action: 'rooms' },
    { label: 'Occupied Beds', value: String(kpis.occupiedBeds), sub: 'Active allocations', tone: 'text-[#0B1F3A]', action: 'rooms' },
    { label: 'Vacant Beds', value: String(kpis.vacantBeds), sub: 'Ready for booking', tone: 'text-emerald-700', action: 'rooms' },
    { label: 'Total Students', value: String(kpis.totalStudents), sub: kpis.pendingApprovals > 0 ? `${kpis.pendingApprovals} awaiting approval` : 'All approved', action: 'students' },
    { label: 'Monthly Revenue', value: formatCurrency(kpis.monthlyRevenue), sub: 'Current billing cycle', tone: 'text-emerald-700', action: 'rent' },
    { label: 'Pending Rent', value: formatCurrency(kpis.pendingRent), sub: 'Pending & overdue dues', tone: kpis.pendingRent > 0 ? 'text-amber-700' : 'text-slate-900', action: 'rent' },
    { label: 'Total Complaints', value: String(kpis.totalComplaints), sub: `${kpis.openComplaints} open tickets`, tone: kpis.openComplaints > 0 ? 'text-red-700' : 'text-slate-900', action: 'support' },
  ];

  const revSeries = charts.revenueChart.map((r) => ({
    ...r,
    label: formatMonthLabel(r.month),
  }));

  return (
    <div className="space-y-6">
      {/* Header Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Hostel Operations Overview</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Live occupancy, rent collection, and resident activity across DormDesk.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {(kpis.pendingApprovals > 0 || kpis.pendingBedRequests > 0) && (
            <button
              type="button"
              onClick={() => onNavigate(kpis.pendingApprovals > 0 ? 'students' : 'rooms')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0B1F3A] text-white hover:bg-[#132C50] transition-colors whitespace-nowrap"
            >
              Review {kpis.pendingApprovals + kpis.pendingBedRequests} Pending Requests
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* 8 KPI Cards Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.action)}
            className="text-left bg-white rounded-xl border border-slate-200 p-5 hover:border-[#0B1F3A]/40 transition-colors"
          >
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            <p className={`text-2xl font-bold font-mono tabular-nums mt-2 ${card.tone || 'text-slate-900'}`}>
              {card.value}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">{card.sub}</p>
          </button>
        ))}
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Monthly Revenue Chart */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Monthly Rent Collection</h3>
              <p className="text-xs text-slate-500 mt-0.5">Collected vs pending rent by billing cycle</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-[#1D3D6B] hover:underline whitespace-nowrap"
            >
              Full Report
            </button>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis
                  tick={{ fontSize: 12, fill: '#475569' }}
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                />
                <Tooltip
                  formatter={(value) => formatCurrency(Number(value))}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="collected" name="Collected" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pending" name="Pending / Overdue" fill="#94A3B8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Payment Status Breakdown */}
        <div className="bg-white rounded-xl border border-slate-200 p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Payment Status Breakdown</h3>
            <p className="text-xs text-slate-500 mt-0.5">Distribution of all rent invoices</p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.paymentStatusChart}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={80}
                  paddingAngle={2}
                >
                  {charts.paymentStatusChart.map((entry) => (
                    <Cell key={entry.status} fill={PIE_COLORS[entry.status] || '#64748B'} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [`${value} invoices`, String(name)]}
                  contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2 pt-2 border-t border-slate-100">
            {charts.paymentStatusChart.map((row) => (
              <div key={row.status} className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">{row.status}</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {row.count} · {formatCurrency(row.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Room Occupancy by Type Chart */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Room Occupancy by Room Type</h3>
            <p className="text-xs text-slate-500 mt-0.5">Occupied vs vacant beds across Single, Double, Triple, and Four Seater rooms</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('rooms')}
            className="text-xs font-medium text-[#1D3D6B] hover:underline whitespace-nowrap"
          >
            Manage Rooms & Beds
          </button>
        </div>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={charts.occupancyChart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="roomType" tick={{ fontSize: 12, fill: '#475569' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
              <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="occupied" name="Occupied Beds" stackId="a" fill="#0B1F3A" radius={[0, 0, 0, 0]} />
              <Bar dataKey="vacant" name="Vacant Beds" stackId="a" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent Transactions & Recent Registrations */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Recent Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigate('rent')}
              className="text-xs font-medium text-[#1D3D6B] hover:underline"
            >
              View All
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3">Student</th>
                  <th className="text-left font-semibold px-4 py-3">Method</th>
                  <th className="text-left font-semibold px-4 py-3">Period</th>
                  <th className="text-right font-semibold px-5 py-3">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-xs text-slate-500">
                      No verified rent transactions yet.
                    </td>
                  </tr>
                ) : (
                  recentTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{tx.student_name}</p>
                        <p className="text-xs font-mono text-slate-500">{tx.transaction_id}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {tx.payment_method} · {tx.payment_mode}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {formatMonthLabel(tx.billing_month)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatCurrency(tx.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Recent Student Registrations</h3>
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="text-xs font-medium text-[#1D3D6B] hover:underline"
            >
              Manage Students
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3">Resident</th>
                  <th className="text-left font-semibold px-4 py-3">Allocation</th>
                  <th className="text-left font-semibold px-4 py-3">Joined</th>
                  <th className="text-right font-semibold px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentRegistrations.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-xs text-slate-500">
                      No students registered yet.
                    </td>
                  </tr>
                ) : (
                  recentRegistrations.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{st.name}</p>
                        <p className="text-xs font-mono text-slate-500">{st.student_code}</p>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-700">
                        {st.room_number ? `Rm ${st.room_number} · ${st.bed_number}` : 'Unallocated'}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {st.joining_date}
                      </td>
                      <td className="px-5 py-3 text-right text-xs font-semibold capitalize">
                        <span
                          className={
                            st.approval_status === 'approved'
                              ? 'text-emerald-700'
                              : st.approval_status === 'pending'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }
                        >
                          {st.approval_status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
