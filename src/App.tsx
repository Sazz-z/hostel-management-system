/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from 'react';
import {
  BarChart3,
  BedDouble,
  CreditCard,
  LayoutDashboard,
  MessageSquareWarning,
  Receipt,
  UserCircle,
  Users,
} from 'lucide-react';
import { AppShell, type NavItem } from './components/AppShell';
import { AuthScreen } from './components/AuthScreen';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { OwnerDashboard } from './components/owner/OwnerDashboard';
import { OwnerRoomsBeds } from './components/owner/OwnerRoomsBeds';
import { OwnerStudents } from './components/owner/OwnerStudents';
import { OwnerRentInvoices } from './components/owner/OwnerRentInvoices';
import { OwnerComplaintsQueries } from './components/owner/OwnerComplaintsQueries';
import { OwnerReports } from './components/owner/OwnerReports';
import { StudentDashboard } from './components/student/StudentDashboard';
import { StudentRooms } from './components/student/StudentRooms';
import { StudentRentInvoices } from './components/student/StudentRentInvoices';
import { StudentSupport } from './components/student/StudentSupport';
import { StudentProfile } from './components/student/StudentProfile';
import { setAuthToken } from './lib/api';
import type { AuthUser } from './lib/types';

const OWNER_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'rooms', label: 'Rooms & Beds', icon: BedDouble },
  { id: 'students', label: 'Students', icon: Users },
  { id: 'rent', label: 'Rent & Invoices', icon: Receipt },
  { id: 'support', label: 'Complaints & Queries', icon: MessageSquareWarning },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
];

const STUDENT_NAV: NavItem[] = [
  { id: 'dashboard', label: 'My Dashboard', icon: LayoutDashboard },
  { id: 'rooms', label: 'Room Availability', icon: BedDouble },
  { id: 'rent', label: 'Rent & Invoices', icon: CreditCard },
  { id: 'support', label: 'Complaints & Queries', icon: MessageSquareWarning },
  { id: 'profile', label: 'My Profile', icon: UserCircle },
];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  function handleAuthenticated(authUser: AuthUser, token: string) {
    setAuthToken(token);
    setUser(authUser);
    setActiveTab('dashboard');
  }

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setActiveTab('dashboard');
    showToast('success', 'You have signed out.');
  }

  if (!user) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} showToast={showToast} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <AppShell
        user={user}
        navItems={user.role === 'owner' ? OWNER_NAV : STUDENT_NAV}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={handleLogout}
      >
        {user.role === 'owner' ? (
          <>
            {activeTab === 'dashboard' && (
              <OwnerDashboard onNavigate={setActiveTab} showToast={showToast} />
            )}
            {activeTab === 'rooms' && <OwnerRoomsBeds showToast={showToast} />}
            {activeTab === 'students' && <OwnerStudents showToast={showToast} />}
            {activeTab === 'rent' && <OwnerRentInvoices showToast={showToast} />}
            {activeTab === 'support' && <OwnerComplaintsQueries showToast={showToast} />}
            {activeTab === 'reports' && <OwnerReports showToast={showToast} />}
          </>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <StudentDashboard onNavigate={setActiveTab} showToast={showToast} />
            )}
            {activeTab === 'rooms' && <StudentRooms showToast={showToast} />}
            {activeTab === 'rent' && <StudentRentInvoices user={user} showToast={showToast} />}
            {activeTab === 'support' && <StudentSupport showToast={showToast} />}
            {activeTab === 'profile' && (
              <StudentProfile
                onNameUpdated={(newName) => setUser((prev) => (prev ? { ...prev, name: newName } : prev))}
                showToast={showToast}
              />
            )}
          </>
        )}
      </AppShell>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
