import React, { useEffect, useState } from 'react';
import { KeyRound, Save } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatCurrency } from '../../lib/types';

interface StudentProfileProps {
  onNameUpdated: (newName: string) => void;
  showToast: (type: 'success' | 'error', text: string) => void;
}

interface ProfileData {
  name: string;
  email: string;
  phone: string;
  student_code: string;
  guardian_name: string;
  guardian_phone: string;
  college_or_work: string;
  address: string;
  joining_date: string;
  room_number: string | null;
  room_type: string | null;
  floor_number: number | null;
  bed_number: string | null;
  allocated_rent: number | null;
  allocated_at: string | null;
}

export function StudentProfile({ onNameUpdated, showToast }: StudentProfileProps) {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPass, setSavingPass] = useState(false);

  // Editable fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [collegeOrWork, setCollegeOrWork] = useState('');
  const [address, setAddress] = useState('');

  // Password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  async function loadProfile() {
    setLoading(true);
    try {
      const res = await apiFetch<{ profile: ProfileData }>('/api/auth/me');
      if (res.profile) {
        setProfile(res.profile);
        setName(res.profile.name || '');
        setPhone(res.profile.phone || '');
        setGuardianName(res.profile.guardian_name || '');
        setGuardianPhone(res.profile.guardian_phone || '');
        setCollegeOrWork(res.profile.college_or_work || '');
        setAddress(res.profile.address || '');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, []);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          phone,
          guardianName,
          guardianPhone,
          collegeOrWork,
          address,
        }),
      });
      onNameUpdated(name);
      showToast('success', res.message);
      await loadProfile();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast('error', 'New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('error', 'New passwords do not match.');
      return;
    }
    setSavingPass(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      showToast('success', res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setSavingPass(false);
    }
  }

  if (loading || !profile) {
    return <div className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Allocation & Joining Info Summary */}
      <div className="space-y-6">
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <div>
            <p className="text-xs font-mono text-slate-500">{profile.student_code}</p>
            <h2 className="text-lg font-bold text-[#0B1F3A] mt-0.5">{profile.name}</h2>
            <p className="text-xs text-slate-500">{profile.email}</p>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Joining Date</span>
              <span className="font-mono font-medium text-slate-900">{profile.joining_date}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Allocated Room</span>
              <span className="font-mono font-semibold text-[#0B1F3A]">
                {profile.room_number ? `Room ${profile.room_number}` : 'Not Assigned'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Allocated Bed</span>
              <span className="font-mono font-semibold text-[#0B1F3A]">
                {profile.bed_number || '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Room Type</span>
              <span className="text-slate-800">{profile.room_type || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Monthly Rent</span>
              <span className="font-mono font-semibold text-slate-900">
                {profile.allocated_rent ? formatCurrency(profile.allocated_rent) : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Change Password Form */}
        <form
          onSubmit={handleChangePassword}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#0B1F3A]" />
            <h3 className="text-sm font-bold text-slate-900">Change Password</h3>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Current Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              New Password (8+ chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
          <button
            type="submit"
            disabled={savingPass}
            className="w-full py-2 px-4 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] disabled:opacity-60"
          >
            {savingPass ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </div>

      {/* Personal & Contact Information Form */}
      <form
        onSubmit={handleSaveProfile}
        className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6 space-y-5 h-fit"
      >
        <div className="pb-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-[#0B1F3A]">Personal & Contact Information</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Keep your contact and emergency guardian details up to date for hostel records.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Guardian Name</label>
            <input
              type="text"
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Guardian Phone</label>
            <input
              type="tel"
              value={guardianPhone}
              onChange={(e) => setGuardianPhone(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            College / University / Employer
          </label>
          <input
            type="text"
            value={collegeOrWork}
            onChange={(e) => setCollegeOrWork(e.target.value)}
            className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Permanent Address</label>
          <textarea
            rows={3}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
          />
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {savingProfile ? 'Saving...' : 'Save Contact Details'}
          </button>
        </div>
      </form>
    </div>
  );
}
