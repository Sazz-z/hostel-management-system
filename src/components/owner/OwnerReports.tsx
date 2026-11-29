import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { exportReportExcel, exportReportPdf } from '../../lib/exportUtils';

interface OwnerReportsProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

const REPORT_TYPES = [
  { id: 'monthly_revenue', label: 'Monthly Revenue' },
  { id: 'annual_revenue', label: 'Annual Revenue' },
  { id: 'occupancy', label: 'Room Occupancy' },
  { id: 'vacant_beds', label: 'Vacant Beds' },
  { id: 'student_payments', label: 'Student Payments' },
  { id: 'pending_rent', label: 'Pending Rent' },
  { id: 'complaints', label: 'Complaints' },
] as const;

export function OwnerReports({ showToast }: OwnerReportsProps) {
  const [reportType, setReportType] = useState<string>('monthly_revenue');
  const [title, setTitle] = useState('Monthly Revenue Report');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);

  async function loadReport(type: string) {
    setLoading(true);
    try {
      const res = await apiFetch<{ title: string; rows: Record<string, unknown>[] }>(
        `/api/owner/reports?type=${encodeURIComponent(type)}`
      );
      setTitle(res.title);
      setRows(res.rows);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load report.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReport(reportType);
  }, [reportType]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-6">
      {/* Report Type Selector */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {REPORT_TYPES.map((rt) => (
            <button
              key={rt.id}
              type="button"
              onClick={() => setReportType(rt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                reportType === rt.id
                  ? 'bg-[#0B1F3A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {rt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              exportReportPdf(title, rows);
              showToast('success', `Exported ${title} as PDF.`);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => {
              exportReportExcel(title, rows);
              showToast('success', `Exported ${title} as Excel workbook.`);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
        </div>
      </div>

      {/* Report Data Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0B1F3A]">{title}</h2>
            <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
              {rows.length} {rows.length === 1 ? 'record' : 'records'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
            <Download className="w-3.5 h-3.5" />
            Live database snapshot
          </span>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">Generating report...</div>
          ) : rows.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500">
              No records available for this report.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  {columns.map((col) => (
                    <th key={col} className="text-left font-semibold px-4 py-3 whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {columns.map((col) => {
                      const val = row[col];
                      const isNumeric = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`px-4 py-3 text-xs whitespace-nowrap ${
                            isNumeric ? 'font-mono tabular-nums text-slate-900 font-medium' : 'text-slate-700'
                          }`}
                        >
                          {col.includes('(INR)') && typeof val === 'number'
                            ? `₹${val.toLocaleString('en-IN')}`
                            : String(val ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
