import React, { useEffect, useState } from 'react';
import { MessageSquare, Plus, Wrench, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { ComplaintItem, QueryItem } from '../../lib/types';

interface StudentSupportProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

const COMPLAINT_CATEGORIES = ['Electricity', 'Water', 'Cleaning', 'Maintenance', 'Wi-Fi', 'Other'] as const;
const QUERY_CATEGORIES = [
  'Rent & Billing',
  'Room Change',
  'Facilities',
  'Rules & Policy',
  'Guest & Leave',
  'Other',
] as const;

export function StudentSupport({ showToast }: StudentSupportProps) {
  const [subTab, setSubTab] = useState<'complaints' | 'queries'>('complaints');
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [queries, setQueries] = useState<QueryItem[]>([]);
  const [loading, setLoading] = useState(true);

  // New Complaint Modal
  const [cModalOpen, setCModalOpen] = useState(false);
  const [cCategory, setCCategory] = useState<ComplaintItem['category']>('Maintenance');
  const [cPriority, setCPriority] = useState<ComplaintItem['priority']>('Medium');
  const [cSubject, setCSubject] = useState('');
  const [cDescription, setCDescription] = useState('');

  // New Query Modal
  const [qModalOpen, setQModalOpen] = useState(false);
  const [qCategory, setQCategory] = useState<QueryItem['category']>('Rent & Billing');
  const [qSubject, setQSubject] = useState('');
  const [qMessage, setQMessage] = useState('');
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [cData, qData] = await Promise.all([
        apiFetch<ComplaintItem[]>('/api/complaints'),
        apiFetch<QueryItem[]>('/api/queries'),
      ]);
      setComplaints(cData);
      setQueries(qData);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load support history.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleSubmitComplaint(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({
          category: cCategory,
          priority: cPriority,
          subject: cSubject,
          description: cDescription,
        }),
      });
      showToast('success', res.message);
      setCModalOpen(false);
      setCSubject('');
      setCDescription('');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not submit complaint.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitQuery(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/queries', {
        method: 'POST',
        body: JSON.stringify({
          category: qCategory,
          subject: qSubject,
          message: qMessage,
        }),
      });
      showToast('success', res.message);
      setQModalOpen(false);
      setQSubject('');
      setQMessage('');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not submit query.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('complaints')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'complaints' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Complaints ({complaints.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('queries')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'queries' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Queries ({queries.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => (subTab === 'complaints' ? setCModalOpen(true) : setQModalOpen(true))}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          {subTab === 'complaints' ? 'Raise New Complaint' : 'Ask Hostel Owner'}
        </button>
      </div>

      {/* COMPLAINTS LIST */}
      {subTab === 'complaints' && (
        <div className="space-y-4">
          {loading ? (
            <div className="h-36 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ) : complaints.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
              <Wrench className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-800">No complaints submitted</p>
              <p className="text-xs text-slate-500 mt-1">
                Facing an issue with electricity, water, Wi-Fi, or room maintenance? Raise a ticket
                above.
              </p>
            </div>
          ) : (
            complaints.map((c) => (
              <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#0B1F3A]">Ticket #{c.id}</span>
                    <span>·</span>
                    <span className="font-medium text-slate-700">{c.category}</span>
                    <span>·</span>
                    <span>Priority: {c.priority}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">{c.created_at}</span>
                  </div>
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
                </div>
                <h3 className="text-base font-semibold text-slate-900">{c.subject}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{c.description}</p>
                {c.staff_name && (
                  <p className="text-xs text-slate-500">
                    Assigned Staff: <span className="font-medium text-slate-800">{c.staff_name}</span>{' '}
                    ({c.staff_role})
                  </p>
                )}
                {c.owner_reply && (
                  <div className="mt-2 pt-2.5 border-t border-slate-100 text-xs text-slate-700">
                    <span className="font-semibold text-[#0B1F3A]">Owner Response:</span>{' '}
                    {c.owner_reply}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* QUERIES LIST */}
      {subTab === 'queries' && (
        <div className="space-y-4">
          {queries.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
              <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-800">No queries submitted yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Submit questions about billing, room transfers, or hostel policies directly to the
                owner.
              </p>
            </div>
          ) : (
            queries.map((q) => (
              <div key={q.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{q.category}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">{q.created_at}</span>
                  </div>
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
                </div>
                <h3 className="text-base font-semibold text-slate-900">{q.subject}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{q.message}</p>
                {q.owner_reply && (
                  <div className="mt-2 pt-2.5 border-t border-slate-100 text-xs text-slate-700">
                    <span className="font-semibold text-[#0B1F3A]">Owner Reply:</span>{' '}
                    {q.owner_reply}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* NEW COMPLAINT MODAL */}
      {cModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">Submit a Maintenance Complaint</h3>
              <button type="button" onClick={() => setCModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitComplaint} className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={cCategory}
                    onChange={(e) => setCCategory(e.target.value as ComplaintItem['category'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {COMPLAINT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    value={cPriority}
                    onChange={(e) => setCPriority(e.target.value as ComplaintItem['priority'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={cSubject}
                  onChange={(e) => setCSubject(e.target.value)}
                  placeholder="Brief title of the issue"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Complaint Details
                </label>
                <textarea
                  rows={4}
                  required
                  minLength={5}
                  value={cDescription}
                  onChange={(e) => setCDescription(e.target.value)}
                  placeholder="Describe the issue clearly so maintenance staff can resolve it quickly..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
                >
                  {saving ? 'Submitting...' : 'Submit Complaint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW QUERY MODAL */}
      {qModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">Submit a Query to Hostel Owner</h3>
              <button type="button" onClick={() => setQModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitQuery} className="space-y-4 mt-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={qCategory}
                  onChange={(e) => setQCategory(e.target.value as QueryItem['category'])}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {QUERY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={qSubject}
                  onChange={(e) => setQSubject(e.target.value)}
                  placeholder="Topic of your query"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
                <textarea
                  rows={4}
                  required
                  minLength={5}
                  value={qMessage}
                  onChange={(e) => setQMessage(e.target.value)}
                  placeholder="Write your question or request..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setQModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
                >
                  {saving ? 'Sending...' : 'Send Query'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
