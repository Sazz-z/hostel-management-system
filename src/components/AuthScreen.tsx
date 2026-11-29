import React, { useEffect, useState } from 'react';
import {
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
  UserCheck,
  ArrowLeft,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../lib/types';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser, token: string) => void;
  showToast: (type: 'success' | 'error', text: string) => void;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthScreen({ onAuthenticated, showToast }: AuthScreenProps) {
  const [portal, setPortal] = useState<'owner' | 'student'>('owner');
  const [mode, setMode] = useState<AuthMode>('login');
  const [hasOwner, setHasOwner] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  // Login / Setup fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Student Registration extras
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [collegeOrWork, setCollegeOrWork] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  // Forgot / Reset password
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    apiFetch<{ hasOwner: boolean }>('/api/auth/status')
      .then((res) => setHasOwner(res.hasOwner))
      .catch(() => setHasOwner(true));
  }, []);

  const isFirstRunOwner = portal === 'owner' && hasOwner === false && mode === 'login';

  async function handleOwnerBootstrap(e: React.FormEvent) {
    e.preventDefault();
    setInlineNotice(null);
    if (password.length < 8) {
      showToast('error', 'Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      showToast('error', 'Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/bootstrap-owner', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone, password }),
      });
      setAuthToken(res.token);
      setHasOwner(true);
      showToast('success', 'Owner account created. Welcome to DormDesk!');
      onAuthenticated(res.user, res.token);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setInlineNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, role: portal }),
      });
      setAuthToken(res.token);
      showToast('success', `Signed in as ${res.user.name}`);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  }

  async function handleStudentRegister(e: React.FormEvent) {
    e.preventDefault();
    setInlineNotice(null);
    if (password.length < 8) {
      showToast('error', 'Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        approved: boolean;
        token?: string;
        user?: AuthUser;
        message?: string;
      }>('/api/auth/register-student', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          phone,
          password,
          guardianName,
          guardianPhone,
          collegeOrWork,
          inviteCode,
        }),
      });

      if (res.approved && res.token && res.user) {
        setAuthToken(res.token);
        showToast('success', 'Invitation verified! Welcome to the Student Portal.');
        onAuthenticated(res.user, res.token);
      } else {
        setInlineNotice(
          res.message ||
            'Registration submitted! Your account will become active once approved by the hostel owner.'
        );
        showToast('success', 'Registration submitted for Owner approval.');
        setMode('login');
        setPassword('');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: resetEmail }),
      });
      setInlineNotice(res.message);
      showToast('success', 'Password reset request logged.');
      setMode('reset');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not process request.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast('error', 'New password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email: resetEmail, resetCode, newPassword }),
      });
      showToast('success', res.message);
      setEmail(resetEmail);
      setPassword('');
      setMode('login');
      setInlineNotice('Your password has been updated. Sign in below.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F4F6F9]">
      {/* Left Architectural Showcase Panel */}
      <div className="relative hidden lg:flex lg:col-span-5 xl:col-span-6 bg-[#0B1F3A] text-white flex-col justify-between overflow-hidden">
        {!imgError ? (
          <img
            src="/src/assets/images/hostel_residence_lounge_1795887814435.jpg"
            alt="DormDesk student hostel residence lounge"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#071529] via-[#0B1F3A] to-[#1D3D6B]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#071529] via-[#0B1F3A]/75 to-[#0B1F3A]/45" />

        <div className="relative z-10 p-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-white text-[#0B1F3A] flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
          <span className="text-xl font-bold tracking-tight">DormDesk</span>
        </div>

        <div className="relative z-10 p-10 max-w-xl space-y-6">
          <h1 className="text-3xl xl:text-4xl font-bold tracking-tight leading-tight">
            Smart Hostel Operations, Room Allocations & Rent Billing in One Place
          </h1>
          <p className="text-slate-200 text-base leading-relaxed">
            Manage rooms, real-time bed occupancy, verified online rent collection, PDF invoices,
            and resident support across dedicated Owner and Student portals.
          </p>
          <div className="grid grid-cols-3 gap-6 pt-4 border-t border-white/15">
            <div>
              <p className="text-xs text-slate-300">Room Types</p>
              <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">1–4 Seater</p>
            </div>
            <div>
              <p className="text-xs text-slate-300">Bed Locking</p>
              <p className="text-lg font-semibold mt-0.5">Zero Overlap</p>
            </div>
            <div>
              <p className="text-xs text-slate-300">Billing & Receipts</p>
              <p className="text-lg font-semibold mt-0.5">Instant PDF</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="lg:col-span-7 xl:col-span-6 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-7 sm:p-8">
          {/* Mobile Brand Header */}
          <div className="flex items-center gap-2.5 mb-6 lg:hidden">
            <div className="w-9 h-9 rounded-lg bg-[#0B1F3A] text-white flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <span className="text-lg font-bold text-[#0B1F3A]">DormDesk</span>
          </div>

          {/* Role Portal Switcher */}
          {(mode === 'login' || mode === 'register') && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setPortal('owner');
                  setMode('login');
                  setInlineNotice(null);
                }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  portal === 'owner'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                Owner / Admin
              </button>
              <button
                type="button"
                onClick={() => {
                  setPortal('student');
                  setInlineNotice(null);
                }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  portal === 'student'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="w-4 h-4 shrink-0" />
                Student Portal
              </button>
            </div>
          )}

          {inlineNotice && (
            <div className="mb-5 p-3.5 rounded-lg bg-[#F2F6FB] border border-[#CBD9EC] text-xs text-[#0B1F3A] leading-relaxed">
              {inlineNotice}
            </div>
          )}

          {/* First-Run Owner Claim Setup */}
          {isFirstRunOwner ? (
            <form onSubmit={handleOwnerBootstrap} className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Initialize Owner Account</h2>
                <p className="text-sm text-slate-500 mt-1">
                  First-time setup: create your administrator credentials to unlock the Owner
                  Dashboard and manage rooms, beds, and residents.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Rajesh Sharma"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Admin Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@hostel.com"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Contact Phone
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98200 11223"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Password (8+ chars)
                  </label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create password"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132C50] transition-colors disabled:opacity-60"
              >
                {loading ? 'Creating Admin Account...' : 'Create Owner Account & Enter Portal'}
              </button>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {portal === 'owner' ? 'Owner / Admin Sign In' : 'Student Portal Sign In'}
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  {portal === 'owner'
                    ? 'Access rooms, bed allocations, rent collections, and analytics.'
                    : 'View room details, pay monthly rent online, download invoices, and raise requests.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={portal === 'owner' ? 'owner@hostel.com' : 'student@university.edu'}
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-700">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(email);
                      setMode('forgot');
                      setInlineNotice(null);
                    }}
                    className="text-xs font-medium text-[#1D3D6B] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]/20 focus:border-[#0B1F3A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132C50] transition-colors disabled:opacity-60"
              >
                {loading
                  ? 'Signing in...'
                  : portal === 'owner'
                    ? 'Sign In to Owner Panel'
                    : 'Sign In to Student Panel'}
              </button>

              {portal === 'student' && (
                <div className="pt-3 border-t border-slate-100 text-center">
                  <p className="text-xs text-slate-600">
                    New hostel resident?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setInlineNotice(null);
                      }}
                      className="font-semibold text-[#0B1F3A] hover:underline"
                    >
                      Register Student Account
                    </button>
                  </p>
                </div>
              )}
            </form>
          ) : mode === 'register' ? (
            <form onSubmit={handleStudentRegister} className="space-y-3.5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Student Registration</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Enter an Owner Invitation Code for instant activation, or submit for Owner
                  approval.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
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
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@university.edu"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Password (8+ chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create password"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    College / Organization
                  </label>
                  <input
                    type="text"
                    value={collegeOrWork}
                    onChange={(e) => setCollegeOrWork(e.target.value)}
                    placeholder="e.g., B.Tech CSE"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guardian Name
                  </label>
                  <input
                    type="text"
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    placeholder="Parent / Guardian"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guardian Phone
                  </label>
                  <input
                    type="tel"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    placeholder="+91 98765 00000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Owner Invitation Code (Optional)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="8-character code for instant approval"
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132C50] transition-colors disabled:opacity-60"
              >
                {loading ? 'Submitting...' : 'Create Student Account'}
              </button>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="text-xs font-medium text-slate-600 hover:text-[#0B1F3A]"
                >
                  Already registered? Sign In
                </button>
              </div>
            </form>
          ) : mode === 'forgot' ? (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0B1F3A]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sign In
              </button>
              <div>
                <h2 className="text-xl font-bold text-slate-900">Forgot Password</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Enter your registered email to request a 6-digit password reset code from the
                  hostel administration.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Registered Email
                </label>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="your.email@university.edu"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132C50] transition-colors disabled:opacity-60"
              >
                {loading ? 'Submitting Request...' : 'Request Reset Code'}
              </button>
              <button
                type="button"
                onClick={() => setMode('reset')}
                className="w-full text-xs font-medium text-[#1D3D6B] hover:underline"
              >
                Already have a 6-digit reset code? Enter it here
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0B1F3A]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sign In
              </button>
              <div>
                <h2 className="text-xl font-bold text-slate-900">Set New Password</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Enter the 6-digit code provided by the hostel owner to reset your password.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  6-Digit Reset Code
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full px-3.5 py-2 text-sm font-mono tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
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
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-medium rounded-lg hover:bg-[#132C50] transition-colors disabled:opacity-60"
              >
                {loading ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
