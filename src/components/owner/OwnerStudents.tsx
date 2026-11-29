import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit2,
  KeyRound,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type {
  BedDetail,
  InvitationItem,
  PasswordResetItem,
  StudentRecord,
} from '../../lib/types';
import { formatCurrency } from '../../lib/types';

interface OwnerStudentsProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function OwnerStudents({ showToast }: OwnerStudentsProps) {
  const [subTab, setSubTab] = useState<'directory' | 'invitations' | 'resets'>('directory');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [vacantBeds, setVacantBeds] = useState<BedDetail[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [resets, setResets] = useState<PasswordResetItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'approved' | 'pending' | 'inactive'>('All');

  // Add / Edit Student Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [collegeOrWork, setCollegeOrWork] = useState('');
  const [address, setAddress] = useState('');
  const [idProofNumber, setIdProofNumber] = useState('');
  const [monthlyRentOverride, setMonthlyRentOverride] = useState('');
  const [bedId, setBedId] = useState<string>('');

  // Invite form
  const [inviteLabel, setInviteLabel] = useState('');
  // Issued reset code banner
  const [issuedCodeInfo, setIssuedCodeInfo] = useState<{ email: string; code: string } | null>(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [sData, bData, iData, rData] = await Promise.all([
        apiFetch<StudentRecord[]>('/api/students'),
        apiFetch<BedDetail[]>('/api/beds'),
        apiFetch<InvitationItem[]>('/api/invitations'),
        apiFetch<PasswordResetItem[]>('/api/owner/password-resets'),
      ]);
      setStudents(sData);
      setVacantBeds(bData.filter((b) => b.status === 'Vacant' && b.room_status !== 'Maintenance'));
      setInvitations(iData);
      setResets(rData);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openAddStudent() {
    setEditing(null);
    setName('');
    setEmail('');
    setPhone('');
    setPassword('');
    setGuardianName('');
    setGuardianPhone('');
    setCollegeOrWork('');
    setAddress('');
    setIdProofNumber('');
    setMonthlyRentOverride('');
    setBedId('');
    setModalOpen(true);
  }

  function openEditStudent(s: StudentRecord) {
    setEditing(s);
    setName(s.name);
    setEmail(s.email);
    setPhone(s.phone);
    setPassword('');
    setGuardianName(s.guardian_name || '');
    setGuardianPhone(s.guardian_phone || '');
    setCollegeOrWork(s.college_or_work || '');
    setAddress(s.address || '');
    setIdProofNumber(s.id_proof_number || '');
    setMonthlyRentOverride(s.monthly_rent_override != null ? String(s.monthly_rent_override) : '');
    setBedId('');
    setModalOpen(true);
  }

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/students/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name,
            phone,
            guardianName,
            guardianPhone,
            collegeOrWork,
            address,
            idProofNumber,
            monthlyRentOverride: monthlyRentOverride ? Number(monthlyRentOverride) : null,
            newPassword: password.trim() ? password : undefined,
          }),
        });
        showToast('success', 'Student details updated.');
      } else {
        if (password.length < 8) {
          showToast('error', 'Set an initial password of at least 8 characters.');
          setSaving(false);
          return;
        }
        const res = await apiFetch<{ message: string }>('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            name,
            email,
            phone,
            password,
            guardianName,
            guardianPhone,
            collegeOrWork,
            address,
            idProofNumber,
            monthlyRentOverride: monthlyRentOverride ? Number(monthlyRentOverride) : null,
            bedId: bedId ? Number(bedId) : null,
          }),
        });
        showToast('success', res.message);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not save student.');
    } finally {
      setSaving(false);
    }
  }

  async function handleApproveStudent(studentId: number, approve: boolean) {
    try {
      await apiFetch(`/api/students/${studentId}`, {
        method: 'PUT',
        body: JSON.stringify({ approvalStatus: approve ? 'approved' : 'rejected' }),
      });
      showToast('success', approve ? 'Student registration approved.' : 'Registration rejected.');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Action failed.');
    }
  }

  async function handleToggleActive(s: StudentRecord) {
    try {
      await apiFetch(`/api/students/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: s.is_active !== 1 }),
      });
      showToast('success', s.is_active === 1 ? 'Student account deactivated.' : 'Student account activated.');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function handleDeleteStudent(s: StudentRecord) {
    try {
      const res = await apiFetch<{ message: string }>(`/api/students/${s.id}`, {
        method: 'DELETE',
      });
      showToast('success', res.message);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleGenerateInvite(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ code: string; message: string }>('/api/invitations', {
        method: 'POST',
        body: JSON.stringify({ label: inviteLabel }),
      });
      showToast('success', res.message);
      setInviteLabel('');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create invite.');
    }
  }

  async function handleIssueResetCode(r: PasswordResetItem) {
    try {
      const res = await apiFetch<{ code: string; message: string }>(
        `/api/owner/password-resets/${r.id}/issue-code`,
        { method: 'POST' }
      );
      setIssuedCodeInfo({ email: r.email, code: res.code });
      showToast('success', 'One-time 6-digit reset code generated.');
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to issue code.');
    }
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text);
    showToast('success', `Copied ${text} to clipboard.`);
  }

  const pendingCount = students.filter((s) => s.approval_status === 'pending').length;
  const openResetCount = resets.filter((r) => r.status === 'Requested').length;

  const filteredStudents = students.filter((s) => {
    const matchesStatus =
      statusFilter === 'All'
        ? true
        : statusFilter === 'inactive'
          ? s.is_active === 0
          : s.approval_status === statusFilter && s.is_active === 1;
    const matchesSearch =
      !search ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.email.toLowerCase().includes(search.toLowerCase()) ||
      s.student_code.toLowerCase().includes(search.toLowerCase()) ||
      (s.room_number && s.room_number.toLowerCase().includes(search.toLowerCase()));
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('directory')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'directory' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Students ({students.length}) {pendingCount > 0 ? `· ${pendingCount} Pending` : ''}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('invitations')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'invitations' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Invite Codes ({invitations.filter((i) => i.is_used === 0).length} Active)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('resets')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'resets' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Password Resets ({openResetCount})
          </button>
        </div>

        <button
          type="button"
          onClick={openAddStudent}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#0B1F3A] text-white hover:bg-[#132C50] transition-colors whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Student
        </button>
      </div>

      {/* DIRECTORY TAB */}
      {subTab === 'directory' && (
        <>
          <div className="flex flex-wrap items-center gap-3 bg-white p-4 rounded-xl border border-slate-200">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, student ID, email, or room..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'All', label: 'All' },
                  { id: 'approved', label: 'Active' },
                  { id: 'pending', label: `Pending (${pendingCount})` },
                  { id: 'inactive', label: 'Deactivated' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === f.id ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3.5">Student</th>
                    <th className="text-left font-semibold px-4 py-3.5">Contact & Guardian</th>
                    <th className="text-left font-semibold px-4 py-3.5">Room / Bed</th>
                    <th className="text-right font-semibold px-4 py-3.5">Rent & Dues</th>
                    <th className="text-left font-semibold px-4 py-3.5">Status</th>
                    <th className="text-right font-semibold px-5 py-3.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                        Loading student directory...
                      </td>
                    </tr>
                  ) : filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                        No students found for this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">{s.name}</p>
                          <p className="text-xs font-mono text-slate-500">
                            {s.student_code} · Joined {s.joining_date}
                          </p>
                          {s.college_or_work && (
                            <p className="text-xs text-slate-500 mt-0.5">{s.college_or_work}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          <p className="text-slate-800">{s.email}</p>
                          <p className="font-mono">{s.phone}</p>
                          {s.guardian_name && (
                            <p className="text-slate-500 mt-0.5">
                              Guardian: {s.guardian_name} {s.guardian_phone ? `(${s.guardian_phone})` : ''}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          {s.room_number ? (
                            <div>
                              <p className="font-mono font-semibold text-[#0B1F3A]">
                                Room {s.room_number} · {s.bed_number}
                              </p>
                              <p className="text-slate-500">{s.room_type}</p>
                            </div>
                          ) : (
                            <span className="text-slate-400">Unallocated</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs">
                          <p className="font-semibold text-slate-900">
                            {formatCurrency(s.monthly_rent_override ?? s.allocated_rent ?? 0)}/mo
                          </p>
                          <p className={s.pending_amount > 0 ? 'text-red-700 font-medium' : 'text-emerald-700'}>
                            {s.pending_amount > 0 ? `Due: ${formatCurrency(s.pending_amount)}` : 'No dues'}
                          </p>
                          <p className="text-slate-400">Paid: {formatCurrency(s.total_paid)}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <p
                            className={`font-semibold capitalize ${
                              s.approval_status === 'pending'
                                ? 'text-amber-700'
                                : s.is_active === 1 && s.approval_status === 'approved'
                                  ? 'text-emerald-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {s.approval_status === 'pending'
                              ? 'Pending Approval'
                              : s.is_active === 1
                                ? 'Active'
                                : 'Deactivated'}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {s.has_password ? 'Portal login ready' : 'Set password to enable login'}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {s.approval_status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleApproveStudent(s.id, true)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C50]"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApproveStudent(s.id, false)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditStudent(s)}
                              title="Edit details or set portal password"
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(s)}
                              title={s.is_active === 1 ? 'Deactivate student' : 'Activate student'}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
                            >
                              {s.is_active === 1 ? (
                                <UserX className="w-4 h-4 text-amber-700" />
                              ) : (
                                <UserCheck className="w-4 h-4 text-emerald-700" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStudent(s)}
                              title="Delete student"
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                            >
                              <Trash2 className="w-4 h-4" />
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
        </>
      )}

      {/* INVITATION CODES TAB */}
      {subTab === 'invitations' && (
        <div className="space-y-5">
          <form
            onSubmit={handleGenerateInvite}
            className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Invitation Label (Optional)
              </label>
              <input
                type="text"
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                placeholder="e.g., Fall 2026 Resident — Floor 2"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Generate Invitation Code
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3">Code</th>
                  <th className="text-left font-semibold px-4 py-3">Label</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                  <th className="text-left font-semibold px-4 py-3">Used By</th>
                  <th className="text-right font-semibold px-5 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invitations.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                      No invitation codes generated yet.
                    </td>
                  </tr>
                ) : (
                  invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-5 py-3 font-mono font-bold text-[#0B1F3A]">{inv.code}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{inv.label || '—'}</td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={inv.is_used ? 'text-slate-400' : 'text-emerald-700'}>
                          {inv.is_used ? 'Used' : 'Available'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {inv.used_by_name ? `${inv.used_by_name} (${inv.used_by_email})` : '—'}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {!inv.is_used && (
                          <button
                            type="button"
                            onClick={() => copyText(inv.code)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D3D6B] hover:bg-slate-100 rounded-md"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copy
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PASSWORD RESETS TAB */}
      {subTab === 'resets' && (
        <div className="space-y-4">
          {issuedCodeInfo && (
            <div className="bg-white rounded-xl border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-800">
                  One-Time Reset Code Issued for {issuedCodeInfo.email}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Share this code securely with the user (valid for 30 minutes).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-bold tracking-widest text-[#0B1F3A]">
                  {issuedCodeInfo.code}
                </span>
                <button
                  type="button"
                  onClick={() => copyText(issuedCodeInfo.code)}
                  className="px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-md"
                >
                  Copy Code
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3">User</th>
                  <th className="text-left font-semibold px-4 py-3">Requested At</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                  <th className="text-right font-semibold px-5 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {resets.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-xs text-slate-500">
                      No password reset requests logged.
                    </td>
                  </tr>
                ) : (
                  resets.map((r) => (
                    <tr key={r.id}>
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{r.name}</p>
                        <p className="text-xs text-slate-500">{r.email}</p>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-600">{r.created_at}</td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-700">{r.status}</td>
                      <td className="px-5 py-3 text-right">
                        {r.status !== 'Completed' && (
                          <button
                            type="button"
                            onClick={() => handleIssueResetCode(r)}
                            className="px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C50]"
                          >
                            Issue 6-Digit Code
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD / EDIT STUDENT MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-xl p-6 my-auto shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">
                {editing ? `Edit Student — ${editing.student_code}` : 'Register New Student'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="space-y-4 mt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editing)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A] disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {editing ? 'Set / Reset Portal Password (optional)' : 'Portal Password (8+ chars)'}
                  </label>
                  <input
                    type="password"
                    required={!editing}
                    minLength={editing ? undefined : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={editing ? 'Leave blank to keep existing' : 'Minimum 8 characters'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Guardian Name</label>
                  <input
                    type="text"
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Guardian Phone</label>
                  <input
                    type="tel"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    College / Organization
                  </label>
                  <input
                    type="text"
                    value={collegeOrWork}
                    onChange={(e) => setCollegeOrWork(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    ID Proof Number
                  </label>
                  <input
                    type="text"
                    value={idProofNumber}
                    onChange={(e) => setIdProofNumber(e.target.value)}
                    placeholder="e.g., XXXX-XXXX-1234"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Custom Monthly Rent (INR, optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={monthlyRentOverride}
                    onChange={(e) => setMonthlyRentOverride(e.target.value)}
                    placeholder="Overrides default room rent"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                {!editing && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Allocate Vacant Bed Immediately (optional)
                    </label>
                    <select
                      value={bedId}
                      onChange={(e) => setBedId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B1F3A]"
                    >
                      <option value="">Allocate later...</option>
                      {vacantBeds.map((b) => (
                        <option key={b.id} value={b.id}>
                          Bed {b.bed_number} · Rm {b.room_number} ({formatCurrency(b.monthly_rent)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Permanent Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editing ? 'Save Student' : 'Register Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
