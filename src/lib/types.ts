export type UserRole = 'owner' | 'student';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  phone: string;
  status: string;
  studentId?: number;
}

export interface RoomBed {
  id: number;
  room_id: number;
  bed_number: string;
  status: 'Vacant' | 'Occupied' | 'Maintenance';
  current_student_id: number | null;
  student_name: string | null;
  student_code: string | null;
}

export interface RoomItem {
  id: number;
  room_number: string;
  room_type: 'Single Seater' | 'Double Seater' | 'Triple Seater' | 'Four Seater';
  capacity: number;
  floor_number: number;
  monthly_rent: number;
  facilities: string[];
  status: 'Available' | 'Occupied' | 'Maintenance';
  occupiedBeds: number;
  vacantBeds: number;
  beds: RoomBed[];
}

export interface BedDetail {
  id: number;
  room_id: number;
  bed_number: string;
  status: 'Vacant' | 'Occupied' | 'Maintenance';
  current_student_id: number | null;
  room_number: string;
  room_type: string;
  floor_number: number;
  monthly_rent: number;
  room_status: string;
  student_name: string | null;
  student_phone: string | null;
  student_code: string | null;
  allocation_id: number | null;
  allocated_at: string | null;
  allocated_rent: number | null;
}

export interface StudentRecord {
  id: number;
  user_id: number;
  student_code: string;
  name: string;
  email: string;
  phone: string;
  account_status: string;
  has_password: number;
  guardian_name: string;
  guardian_phone: string;
  college_or_work: string;
  address: string;
  id_proof_type: string;
  id_proof_number: string;
  joining_date: string;
  monthly_rent_override: number | null;
  approval_status: 'pending' | 'approved' | 'rejected';
  is_active: number;
  allocation_id: number | null;
  room_id: number | null;
  bed_id: number | null;
  room_number: string | null;
  room_type: string | null;
  bed_number: string | null;
  allocated_rent: number | null;
  allocated_at: string | null;
  pending_amount: number;
  total_paid: number;
}

export interface RentRecordItem {
  id: number;
  student_id: number;
  allocation_id: number | null;
  billing_month: string;
  base_rent: number;
  late_fee: number;
  total_amount: number;
  due_date: string;
  status: 'Paid' | 'Pending' | 'Overdue';
  student_name?: string;
  student_email?: string;
  student_phone?: string;
  student_code?: string;
  room_number?: string | null;
  bed_number?: string | null;
  invoice_id?: number | null;
  invoice_number?: string | null;
  payment_date?: string | null;
  transaction_id?: string | null;
}

export interface PaymentItem {
  id: number;
  rent_record_id: number;
  student_id: number;
  amount: number;
  payment_method: string;
  payment_mode: 'Online' | 'Offline';
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  transaction_id: string;
  status: 'Verified' | 'Pending' | 'Failed';
  paid_at: string;
  notes: string;
  student_name?: string;
  student_code?: string;
  billing_month: string;
  invoice_number?: string | null;
}

export interface InvoiceItem {
  id: number;
  invoice_number: string;
  rent_record_id: number;
  payment_id: number | null;
  student_id: number;
  student_name: string;
  student_email: string;
  student_phone: string;
  student_code: string;
  room_number: string;
  bed_number: string;
  billing_month: string;
  rent_amount: number;
  late_fee: number;
  total_amount: number;
  due_date: string;
  invoice_date: string;
  payment_date: string | null;
  transaction_id: string | null;
  payment_method?: string | null;
  payment_mode?: string | null;
  status: 'Paid' | 'Pending' | 'Overdue';
}

export interface StaffMember {
  id: number;
  name: string;
  role: string;
  department: string;
  phone: string;
  email: string;
  status: 'Active' | 'Inactive';
}

export interface ComplaintItem {
  id: number;
  student_id: number;
  student_name?: string;
  student_phone?: string;
  student_code?: string;
  room_number: string;
  category: 'Electricity' | 'Water' | 'Cleaning' | 'Maintenance' | 'Wi-Fi' | 'Other';
  subject: string;
  description: string;
  priority: 'Low' | 'Medium' | 'High';
  status: 'Pending' | 'In Progress' | 'Resolved';
  assigned_staff_id: number | null;
  staff_name?: string | null;
  staff_role?: string | null;
  owner_reply: string;
  created_at: string;
  updated_at: string;
}

export interface QueryItem {
  id: number;
  student_id: number;
  student_name?: string;
  student_email?: string;
  student_code?: string;
  category: 'Rent & Billing' | 'Room Change' | 'Facilities' | 'Rules & Policy' | 'Guest & Leave' | 'Other';
  subject: string;
  message: string;
  status: 'Open' | 'Answered' | 'Closed';
  owner_reply: string;
  replied_at: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  type: 'payment' | 'allocation' | 'complaint' | 'query' | 'system';
  is_read: number;
  created_at: string;
}

export interface AllocationRequestItem {
  id: number;
  student_id: number;
  room_id: number;
  bed_id: number;
  monthly_rent: number;
  notes: string;
  created_at: string;
  student_name: string;
  student_email: string;
  student_phone: string;
  student_code: string;
  room_number: string;
  room_type: string;
  bed_number: string;
  bed_status: string;
}

export interface InvitationItem {
  id: number;
  code: string;
  label: string;
  is_used: number;
  created_at: string;
  used_by_name: string | null;
  used_by_email: string | null;
}

export interface PasswordResetItem {
  id: number;
  status: 'Requested' | 'Code Issued' | 'Completed';
  expires_at: string | null;
  created_at: string;
  name: string;
  email: string;
  role: string;
}

export function formatCurrency(amount: number | null | undefined): string {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function formatMonthLabel(ym: string): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '-';
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[Number(m) - 1] || m} ${y}`;
}
