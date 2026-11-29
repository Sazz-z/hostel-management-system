import React, { useEffect, useState } from 'react';
import { MessageSquare, Plus, Trash2, Wrench, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { ComplaintItem, QueryItem, StaffMember } from '../../lib/types';

interface OwnerComplaintsQueriesProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function OwnerComplaintsQueries({ showToast }: OwnerComplaintsQueriesProps) {
  const [subTab, setSubTab] = useState<'complaints' | 'queries' | 'staff'>('complaints');
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [queries, setQueries] = useState<QueryItem[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');

  // Edit Complaint Modal
  const [activeComplaint, setActiveComplaint] = useState<ComplaintItem | null>(null);
  const [cStatus, setCStatus] = useState<ComplaintItem['status']>('Pending');
  const [cStaffId, setCStaffId] = useState<string>('');
  const [cReply, setCReply] = useState('');

  // Reply Query Modal
  const [activeQuery, setActiveQuery] = useState<QueryItem | null>(null);
  const [qStatus, setQStatus] = useState<QueryItem['status']>('Answered');
  const [qReply, setQReply] = useState('');

  // Add Staff Modal
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [sName, setSName] = useState('');
  const [sRole, setSRole] = useState('');
  const [sDept, setSDept] = useState('Electrical');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [cData, qData, sData] = await Promise.all([
        apiFetch<ComplaintItem[]>('/api/complaints'),
        apiFetch<QueryItem[]>('/api/queries'),
        apiFetch<StaffMember[]>('/api/staff'),
      ]);
      setComplaints(cData);
      setQueries(qData);
      setStaff(sData);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load support desk.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openComplaintModal(c: ComplaintItem) {
    setActiveComplaint(c);
    setCStatus(c.status);
    setCStaffId(c.assigned_staff_id ? String(c.assigned_staff_id) : '');
    setCReply(c.owner_reply || '');
  }

  async function handleUpdateComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (!activeComplaint) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/complaints/${activeComplaint.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          status: cStatus,
          assignedStaffId: cStaffId ? Number(cStaffId) : null,
          ownerReply: cReply,
        }),
      });
      showToast('success', res.message);
      setActiveComplaint(null);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  }

  function openQueryModal(q: QueryItem) {
    setActiveQuery(q);
    setQStatus(q.status === 'Open' ? 'Answered' : q.status);
    setQReply(q.owner_reply || '');
  }

  async function handleReplyQuery(e: React.FormEvent) {
    e.preventDefault();
    if (!activeQuery) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/queries/${activeQuery.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: qStatus, ownerReply: qReply }),
      });
      showToast('success', res.message);
      setActiveQuery(null);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save reply.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/staff', {
        method: 'POST',
        body: JSON.stringify({
          name: sName,
          role: sRole,
          department: sDept,
          phone: sPhone,
          email: sEmail,
        }),
      });
      showToast('success', res.message);
      setStaffModalOpen(false);
      setSName('');
      setSRole('');
      setSPhone('');
      setSEmail('');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to add staff.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteStaff(id: number) {
    try {
      await apiFetch(`/api/staff/${id}`, { method: 'DELETE' });
      showToast('success', 'Staff member removed.');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  const filteredComplaints = complaints.filter(
    (c) => statusFilter === 'All' || c.status === statusFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setSubTab('complaints');
              setStatusFilter('All');
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'complaints' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Complaints ({complaints.filter((c) => c.status !== 'Resolved').length} Open)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('queries')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'queries' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Student Queries ({queries.filter((q) => q.status === 'Open').length} Open)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('staff')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'staff' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Maintenance Staff ({staff.length})
          </button>
        </div>

        {subTab === 'staff' && (
          <button
            type="button"
            onClick={() => setStaffModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Staff Member
          </button>
        )}
      </div>

      {/* COMPLAINTS TAB */}
      {subTab === 'complaints' && (
        <>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {['All', 'Pending', 'In Progress', 'Resolved'].map((st) => (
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

          <div className="space-y-4">
            {loading ? (
              <div className="h-40 rounded-xl bg-white border border-slate-200 animate-pulse" />
            ) : filteredComplaints.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
                <Wrench className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No complaints in this status</p>
              </div>
            ) : (
              filteredComplaints.map((c) => (
                <div
                  key={c.id}
                  className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-[#0B1F3A]">#{c.id}</span>
                      <span>·</span>
                      <span className="font-medium text-slate-700">{c.category}</span>
                      <span>·</span>
                      <span>Room {c.room_number}</span>
                      <span>·</span>
                      <span>Priority: {c.priority}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{c.created_at}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{c.subject}</h3>
                    <p className="text-sm text-slate-600 leading-relaxed">{c.description}</p>
                    <p className="text-xs text-slate-500 pt-1">
                      Submitted by <span className="font-medium text-slate-800">{c.student_name}</span>{' '}
                      ({c.student_code}) · Assigned Staff:{' '}
                      <span className="font-medium text-slate-800">
                        {c.staff_name ? `${c.staff_name} (${c.staff_role})` : 'Unassigned'}
                      </span>
                    </p>
                    {c.owner_reply && (
                      <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-700">
                        <span className="font-semibold text-[#0B1F3A]">Owner Reply:</span>{' '}
                        {c.owner_reply}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-xs font-semibold ${
                        c.status === 'Resolved'
                          ? 'text-emerald-700'
                          : c.status === 'In Progress'
                            ? 'text-[#1D3D6B]'
                            : 'text-amber-700'
                      }`}
                    >
                      {c.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => openComplaintModal(c)}
                      className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] whitespace-nowrap"
                    >
                      Assign & Reply
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* QUERIES TAB */}
      {subTab === 'queries' && (
        <div className="space-y-4">
          {queries.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
              <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">No student queries yet</p>
            </div>
          ) : (
            queries.map((q) => (
              <div
                key={q.id}
                className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{q.category}</span>
                    <span>·</span>
                    <span>
                      {q.student_name} ({q.student_code})
                    </span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">{q.created_at}</span>
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">{q.subject}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{q.message}</p>
                  {q.owner_reply && (
                    <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-700">
                      <span className="font-semibold text-[#0B1F3A]">Your Response:</span>{' '}
                      {q.owner_reply}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`text-xs font-semibold ${
                      q.status === 'Answered'
                        ? 'text-emerald-700'
                        : q.status === 'Closed'
                          ? 'text-slate-500'
                          : 'text-amber-700'
                    }`}
                  >
                    {q.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => openQueryModal(q)}
                    className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] whitespace-nowrap"
                  >
                    {q.owner_reply ? 'Update Reply' : 'Reply'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* STAFF TAB */}
      {subTab === 'staff' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="text-left font-semibold px-5 py-3.5">Staff Member</th>
                <th className="text-left font-semibold px-4 py-3.5">Role & Department</th>
                <th className="text-left font-semibold px-4 py-3.5">Contact</th>
                <th className="text-left font-semibold px-4 py-3.5">Status</th>
                <th className="text-right font-semibold px-5 py-3.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((st) => (
                <tr key={st.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5 font-semibold text-slate-900">{st.name}</td>
                  <td className="px-4 py-3.5 text-xs text-slate-600">
                    {st.role} · {st.department}
                  </td>
                  <td className="px-4 py-3.5 text-xs font-mono text-slate-600">
                    {st.phone} {st.email ? `· ${st.email}` : ''}
                  </td>
                  <td className="px-4 py-3.5 text-xs font-semibold text-emerald-700">{st.status}</td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDeleteStaff(st.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                      title="Remove staff member"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* COMPLAINT UPDATE MODAL */}
      {activeComplaint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">
                Update Complaint #{activeComplaint.id}
              </h3>
              <button
                type="button"
                onClick={() => setActiveComplaint(null)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateComplaint} className="space-y-4 mt-4">
              <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <p className="font-semibold text-slate-900">{activeComplaint.subject}</p>
                <p className="mt-1">{activeComplaint.description}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={cStatus}
                    onChange={(e) => setCStatus(e.target.value as ComplaintItem['status'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Resolved">Resolved</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assign Maintenance Staff
                  </label>
                  <select
                    value={cStaffId}
                    onChange={(e) => setCStaffId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Unassigned</option>
                    {staff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} ({st.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reply to Student
                </label>
                <textarea
                  rows={3}
                  value={cReply}
                  onChange={(e) => setCReply(e.target.value)}
                  placeholder="Provide update or resolution notes..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setActiveComplaint(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
                >
                  {saving ? 'Updating...' : 'Save & Notify Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUERY REPLY MODAL */}
      {activeQuery && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">Reply to Student Query</h3>
              <button
                type="button"
                onClick={() => setActiveQuery(null)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleReplyQuery} className="space-y-4 mt-4">
              <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <p className="font-semibold text-slate-900">{activeQuery.subject}</p>
                <p className="mt-1">{activeQuery.message}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Query Status</label>
                <select
                  value={qStatus}
                  onChange={(e) => setQStatus(e.target.value as QueryItem['status'])}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Open">Open</option>
                  <option value="Answered">Answered</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Owner Response
                </label>
                <textarea
                  rows={4}
                  required
                  value={qReply}
                  onChange={(e) => setQReply(e.target.value)}
                  placeholder="Write a clear response for the student..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setActiveQuery(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
                >
                  {saving ? 'Sending...' : 'Send Response'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD STAFF MODAL */}
      {staffModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">Add Maintenance Staff</h3>
              <button
                type="button"
                onClick={() => setStaffModalOpen(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddStaff} className="space-y-3.5 mt-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <input
                    type="text"
                    required
                    value={sRole}
                    onChange={(e) => setSRole(e.target.value)}
                    placeholder="e.g., Electrician"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <input
                    type="text"
                    required
                    value={sDept}
                    onChange={(e) => setSDept(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    required
                    value={sPhone}
                    onChange={(e) => setSPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={sEmail}
                    onChange={(e) => setSEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setStaffModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
                >
                  {saving ? 'Adding...' : 'Add Staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
