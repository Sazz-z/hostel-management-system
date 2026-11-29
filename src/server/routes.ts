import crypto from 'node:crypto';
import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  createPaymentSignature,
  createSessionToken,
  generateInviteCode,
  generateResetCode,
  getRazorpayKeyId,
  hashPassword,
  isLiveRazorpayConfigured,
  verifyPassword,
  verifyPaymentSignature,
  verifySessionToken,
} from './auth.ts';
import {
  db,
  generateUniqueInvoiceNumber,
  notifyAllOwners,
  notifyUser,
  recalculateRoomStatus,
  refreshOverdueStatuses,
  ROOM_CAPACITY_MAP,
  runInTransaction,
} from './db.ts';

export const apiRouter = express.Router();

interface AuthenticatedUser {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'student';
  phone: string;
  status: string;
  studentId?: number;
}

interface AuthedRequest extends Request {
  authUser?: AuthenticatedUser;
}

function parsePositiveInt(val: string | undefined): number | null {
  if (!val) return null;
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const user = db
    .prepare('SELECT id, name, email, role, phone, status FROM users WHERE id = ?')
    .get(payload.userId) as AuthenticatedUser | undefined;

  if (!user || user.status !== 'active') {
    res.status(401).json({ error: 'Account is inactive or pending approval.' });
    return;
  }

  if (user.role === 'student') {
    const st = db
      .prepare('SELECT id, approval_status, is_active FROM students WHERE user_id = ?')
      .get(user.id) as { id: number; approval_status: string; is_active: number } | undefined;
    if (!st || st.approval_status !== 'approved' || st.is_active !== 1) {
      res.status(403).json({ error: 'Student account is not active or awaiting owner approval.' });
      return;
    }
    user.studentId = st.id;
  }

  req.authUser = user;
  next();
}

function requireOwner(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'owner') {
    res.status(403).json({ error: 'Owner/Admin permissions required.' });
    return;
  }
  next();
}

function requireStudent(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'student' || !req.authUser.studentId) {
    res.status(403).json({ error: 'Student portal access only.' });
    return;
  }
  next();
}

function getNextStudentCode(): string {
  const year = new Date().getFullYear();
  const row = db.prepare('SELECT COUNT(*) as cnt FROM students').get() as { cnt: number };
  let seq = (row?.cnt || 0) + 1;
  while (true) {
    const candidate = `STU-${year}-${String(seq).padStart(3, '0')}`;
    const exists = db.prepare('SELECT id FROM students WHERE student_code = ?').get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
}

function createInitialRentAndInvoiceForAllocation(
  studentId: number,
  allocationId: number,
  roomNumber: string,
  bedNumber: string,
  monthlyRent: number
): void {
  const now = new Date();
  const billingMonth = now.toISOString().slice(0, 7);
  const existing = db
    .prepare('SELECT id FROM rent_records WHERE student_id = ? AND billing_month = ?')
    .get(studentId, billingMonth);
  if (existing) return;

  const dueDay = new Date(now.getFullYear(), now.getMonth(), Math.min(now.getDate() + 7, 28));
  const dueDate = dueDay.toISOString().slice(0, 10);
  const invoiceDate = now.toISOString().slice(0, 10);

  const rentRes = db
    .prepare(
      `INSERT INTO rent_records (student_id, allocation_id, billing_month, base_rent, late_fee, total_amount, due_date, status)
       VALUES (?, ?, ?, ?, 0, ?, ?, 'Pending')`
    )
    .run(studentId, allocationId, billingMonth, monthlyRent, monthlyRent, dueDate);

  const rentId = Number(rentRes.lastInsertRowid);
  const invNum = generateUniqueInvoiceNumber(billingMonth);

  db.prepare(
    `INSERT INTO invoices (invoice_number, rent_record_id, student_id, room_number, bed_number, billing_month, rent_amount, late_fee, total_amount, due_date, invoice_date, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'Pending')`
  ).run(invNum, rentId, studentId, roomNumber, bedNumber, billingMonth, monthlyRent, monthlyRent, dueDate, invoiceDate);
}

// ============================================================
// AUTHENTICATION & ACCOUNT ROUTES
// ============================================================

apiRouter.get('/auth/status', (_req, res) => {
  const owner = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get();
  res.json({
    hasOwner: Boolean(owner),
    razorpayLiveMode: isLiveRazorpayConfigured(),
    razorpayKeyId: getRazorpayKeyId(),
  });
});

const bootstrapOwnerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().min(6).max(25).optional().default(''),
  password: z.string().min(8).max(128),
});

apiRouter.post('/auth/bootstrap-owner', (req, res) => {
  const parsed = bootstrapOwnerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const existingOwner = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get();
      if (existingOwner) {
        return { conflict: true as const };
      }

      const email = parsed.data.email.toLowerCase();
      const emailExists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (emailExists) {
        return { emailTaken: true as const };
      }

      const hashed = hashPassword(parsed.data.password);
      const uRes = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, phone, status)
           VALUES (?, ?, ?, 'owner', ?, 'active')`
        )
        .run(parsed.data.name, email, hashed, parsed.data.phone);
      const userId = Number(uRes.lastInsertRowid);

      notifyUser(
        userId,
        'Welcome to DormDesk',
        'Your Owner/Admin portal is initialized. Manage rooms, approve students, and track rent collections.',
        'system'
      );

      return {
        user: {
          id: userId,
          name: parsed.data.name,
          email,
          role: 'owner' as const,
          phone: parsed.data.phone,
          status: 'active',
        },
        token: createSessionToken(userId, 'owner'),
      };
    });

    if ('conflict' in result) {
      res.status(409).json({ error: 'An Owner account already exists. Please sign in.' });
      return;
    }
    if ('emailTaken' in result) {
      res.status(409).json({ error: 'This email is already registered.' });
      return;
    }

    res.status(201).json(result);
  } catch (err) {
    console.error('Bootstrap owner error:', err);
    res.status(500).json({ error: 'Failed to create owner account.' });
  }
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  role: z.enum(['owner', 'student']),
});

apiRouter.post('/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = db
    .prepare('SELECT id, name, email, password_hash, role, phone, status FROM users WHERE email = ?')
    .get(email) as
    | {
        id: number;
        name: string;
        email: string;
        password_hash: string | null;
        role: 'owner' | 'student';
        phone: string;
        status: string;
      }
    | undefined;

  if (!user || user.role !== parsed.data.role || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials for the selected portal.' });
    return;
  }

  if (user.status === 'pending') {
    res.status(403).json({
      error: 'Your student registration is awaiting Owner approval. Please check back once approved.',
    });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({ error: 'This account has been deactivated. Contact the hostel office.' });
    return;
  }

  let studentId: number | undefined;
  if (user.role === 'student') {
    const st = db
      .prepare('SELECT id, approval_status, is_active FROM students WHERE user_id = ?')
      .get(user.id) as { id: number; approval_status: string; is_active: number } | undefined;
    if (!st || st.approval_status !== 'approved' || st.is_active !== 1) {
      res.status(403).json({ error: 'Your student account is awaiting approval or deactivated.' });
      return;
    }
    studentId = st.id;
  }

  refreshOverdueStatuses();

  const token = createSessionToken(user.id, user.role);
  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      status: user.status,
      studentId,
    },
  });
});

const registerStudentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().min(7).max(25),
  password: z.string().min(8).max(128),
  guardianName: z.string().trim().max(100).optional().default(''),
  guardianPhone: z.string().trim().max(25).optional().default(''),
  collegeOrWork: z.string().trim().max(150).optional().default(''),
  address: z.string().trim().max(250).optional().default(''),
  inviteCode: z.string().trim().max(32).optional().default(''),
});

apiRouter.post('/auth/register-student', (req, res) => {
  const parsed = registerStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration details.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const inviteInput = parsed.data.inviteCode.trim().toUpperCase();

  try {
    const result = runInTransaction(() => {
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) return { error: 'An account with this email already exists.', status: 409 as const };

      let invitationId: number | null = null;
      let autoApprove = false;

      if (inviteInput) {
        const inv = db
          .prepare('SELECT id, is_used FROM invitations WHERE code = ?')
          .get(inviteInput) as { id: number; is_used: number } | undefined;
        if (!inv || inv.is_used === 1) {
          return { error: 'Invalid or already used invitation code.', status: 400 as const };
        }
        invitationId = inv.id;
        autoApprove = true;
      }

      const hashed = hashPassword(parsed.data.password);
      const userStatus = autoApprove ? 'active' : 'pending';
      const approvalStatus = autoApprove ? 'approved' : 'pending';

      const uRes = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, phone, status)
           VALUES (?, ?, ?, 'student', ?, ?)`
        )
        .run(parsed.data.name, email, hashed, parsed.data.phone, userStatus);
      const userId = Number(uRes.lastInsertRowid);

      const studentCode = getNextStudentCode();
      const joiningDate = new Date().toISOString().slice(0, 10);

      const sRes = db
        .prepare(
          `INSERT INTO students (user_id, student_code, guardian_name, guardian_phone, college_or_work, address, joining_date, approval_status, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          userId,
          studentCode,
          parsed.data.guardianName,
          parsed.data.guardianPhone,
          parsed.data.collegeOrWork,
          parsed.data.address,
          joiningDate,
          approvalStatus
        );
      const studentId = Number(sRes.lastInsertRowid);

      if (invitationId) {
        db.prepare('UPDATE invitations SET is_used = 1, used_by_user_id = ? WHERE id = ?').run(
          userId,
          invitationId
        );
      }

      notifyAllOwners(
        autoApprove ? 'New Student Joined via Invitation' : 'Student Registration Pending Approval',
        autoApprove
          ? `${parsed.data.name} (${studentCode}) registered with invite code ${inviteInput}.`
          : `${parsed.data.name} (${email}) applied for student portal access. Review in Student Management.`,
        'system'
      );

      if (autoApprove) {
        notifyUser(
          userId,
          'Welcome to DormDesk Student Portal',
          'Your account is verified. Browse vacant rooms & beds to submit an allocation request.',
          'system'
        );
        return {
          status: 201 as const,
          approved: true,
          token: createSessionToken(userId, 'student'),
          user: {
            id: userId,
            name: parsed.data.name,
            email,
            role: 'student' as const,
            phone: parsed.data.phone,
            status: 'active',
            studentId,
          },
        };
      }

      return {
        status: 201 as const,
        approved: false,
        message: 'Registration submitted! Your account will be active once approved by the hostel owner.',
      };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.status(result.status).json(result);
  } catch (err) {
    console.error('Register student error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

apiRouter.post('/auth/forgot-password', (req, res) => {
  const schema = z.object({ email: z.string().trim().email() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = db
    .prepare('SELECT id, name, role FROM users WHERE email = ?')
    .get(email) as { id: number; name: string; role: string } | undefined;

  if (user) {
    db.prepare(
      `INSERT INTO password_resets (user_id, status) VALUES (?, 'Requested')`
    ).run(user.id);

    notifyAllOwners(
      'Password Reset Requested',
      `${user.name} (${email}) requested a password reset. Issue a one-time reset code in Student Management.`,
      'system'
    );
  }

  // Always return generic response to prevent account enumeration
  res.json({
    message:
      'If an account matches that email, a password reset request has been logged with the hostel administration. Enter the 6-digit reset code issued by the office to set a new password.',
  });
});

apiRouter.post('/auth/reset-password', (req, res) => {
  const schema = z.object({
    email: z.string().trim().email(),
    resetCode: z.string().trim().length(6),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid email, 6-digit code, and 8+ char password.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (!user) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }

  const resetRow = db
    .prepare(
      `SELECT id, reset_code_hash, expires_at FROM password_resets
       WHERE user_id = ? AND status = 'Code Issued'
       ORDER BY id DESC LIMIT 1`
    )
    .get(user.id) as { id: number; reset_code_hash: string | null; expires_at: string | null } | undefined;

  if (
    !resetRow ||
    !resetRow.reset_code_hash ||
    !resetRow.expires_at ||
    new Date(resetRow.expires_at).getTime() < Date.now() ||
    !verifyPassword(parsed.data.resetCode, resetRow.reset_code_hash)
  ) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }

  runInTransaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(parsed.data.newPassword),
      user.id
    );
    db.prepare(`UPDATE password_resets SET status = 'Completed' WHERE id = ?`).run(resetRow.id);
  });

  res.json({ message: 'Password updated successfully. You may now sign in.' });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'student' && user.studentId) {
    const profile = db
      .prepare(
        `SELECT s.*, u.name, u.email, u.phone, u.role, u.status as account_status,
                r.room_number, r.room_type, r.floor_number, b.bed_number, ra.monthly_rent as allocated_rent, ra.allocated_at
         FROM students s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN room_allocations ra ON ra.student_id = s.id AND ra.status = 'Active'
         LEFT JOIN rooms r ON r.id = ra.room_id
         LEFT JOIN beds b ON b.id = ra.bed_id
         WHERE s.id = ?`
      )
      .get(user.studentId);
    res.json({ user, profile });
    return;
  }
  res.json({ user, profile: null });
});

apiRouter.put('/auth/profile', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().max(25),
    guardianName: z.string().trim().max(100).optional(),
    guardianPhone: z.string().trim().max(25).optional(),
    collegeOrWork: z.string().trim().max(150).optional(),
    address: z.string().trim().max(250).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
    return;
  }

  const user = req.authUser!;
  runInTransaction(() => {
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(
      parsed.data.name,
      parsed.data.phone,
      user.id
    );
    if (user.role === 'student' && user.studentId) {
      db.prepare(
        `UPDATE students
         SET guardian_name = COALESCE(?, guardian_name),
             guardian_phone = COALESCE(?, guardian_phone),
             college_or_work = COALESCE(?, college_or_work),
             address = COALESCE(?, address)
         WHERE id = ?`
      ).run(
        parsed.data.guardianName ?? null,
        parsed.data.guardianPhone ?? null,
        parsed.data.collegeOrWork ?? null,
        parsed.data.address ?? null,
        user.studentId
      );
    }
  });

  res.json({ message: 'Profile updated successfully.' });
});

apiRouter.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }

  const userRow = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(req.authUser!.id) as { password_hash: string | null } | undefined;

  if (!userRow || !verifyPassword(parsed.data.currentPassword, userRow.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    hashPassword(parsed.data.newPassword),
    req.authUser!.id
  );
  res.json({ message: 'Password changed successfully.' });
});

// ============================================================
// NOTIFICATIONS
// ============================================================

apiRouter.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT id, title, message, type, is_read, created_at
       FROM notifications WHERE user_id = ?
       ORDER BY id DESC LIMIT 30`
    )
    .all(req.authUser!.id);
  res.json(rows);
});

apiRouter.patch('/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
    id,
    req.authUser!.id
  );
  res.json({ success: true });
});

apiRouter.post('/notifications/mark-all-read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
  res.json({ success: true });
});

// ============================================================
// OWNER DASHBOARD
// ============================================================

apiRouter.get('/owner/dashboard', requireAuth, requireOwner, (_req, res) => {
  refreshOverdueStatuses();

  const roomStats = db
    .prepare(`SELECT COUNT(*) as totalRooms FROM rooms`)
    .get() as { totalRooms: number };

  const bedStats = db
    .prepare(
      `SELECT
         COUNT(*) as totalBeds,
         SUM(CASE WHEN status = 'Occupied' THEN 1 ELSE 0 END) as occupiedBeds,
         SUM(CASE WHEN status = 'Vacant' THEN 1 ELSE 0 END) as vacantBeds,
         SUM(CASE WHEN status = 'Maintenance' THEN 1 ELSE 0 END) as maintenanceBeds
       FROM beds`
    )
    .get() as {
    totalBeds: number;
    occupiedBeds: number;
    vacantBeds: number;
    maintenanceBeds: number;
  };

  const studentStats = db
    .prepare(
      `SELECT
         SUM(CASE WHEN approval_status = 'approved' AND is_active = 1 THEN 1 ELSE 0 END) as totalStudents,
         SUM(CASE WHEN approval_status = 'pending' THEN 1 ELSE 0 END) as pendingApprovals
       FROM students`
    )
    .get() as { totalStudents: number; pendingApprovals: number };

  const currentMonth = new Date().toISOString().slice(0, 7);
  const monthlyRevRow = db
    .prepare(
      `SELECT COALESCE(SUM(p.amount), 0) as monthlyRevenue
       FROM payments p
       JOIN rent_records rr ON rr.id = p.rent_record_id
       WHERE p.status = 'Verified' AND rr.billing_month = ?`
    )
    .get(currentMonth) as { monthlyRevenue: number };

  const pendingRentRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_amount), 0) as pendingRent
       FROM rent_records WHERE status IN ('Pending', 'Overdue')`
    )
    .get() as { pendingRent: number };

  const complaintStats = db
    .prepare(
      `SELECT
         COUNT(*) as totalComplaints,
         SUM(CASE WHEN status != 'Resolved' THEN 1 ELSE 0 END) as openComplaints
       FROM complaints`
    )
    .get() as { totalComplaints: number; openComplaints: number };

  const pendingBedRequests = db
    .prepare(`SELECT COUNT(*) as cnt FROM room_allocations WHERE status = 'Requested'`)
    .get() as { cnt: number };

  // Monthly Revenue Chart (last 6 months)
  const revenueChart = db
    .prepare(
      `SELECT
         rr.billing_month as month,
         COALESCE(SUM(CASE WHEN rr.status = 'Paid' THEN rr.total_amount ELSE 0 END), 0) as collected,
         COALESCE(SUM(CASE WHEN rr.status != 'Paid' THEN rr.total_amount ELSE 0 END), 0) as pending
       FROM rent_records rr
       GROUP BY rr.billing_month
       ORDER BY rr.billing_month ASC
       LIMIT 12`
    )
    .all();

  // Room Occupancy by Room Type
  const occupancyChart = db
    .prepare(
      `SELECT
         r.room_type as roomType,
         COUNT(b.id) as totalBeds,
         SUM(CASE WHEN b.status = 'Occupied' THEN 1 ELSE 0 END) as occupied,
         SUM(CASE WHEN b.status = 'Vacant' THEN 1 ELSE 0 END) as vacant
       FROM rooms r
       LEFT JOIN beds b ON b.room_id = r.id
       GROUP BY r.room_type`
    )
    .all();

  // Payment Status Breakdown
  const paymentStatusChart = db
    .prepare(
      `SELECT status, COUNT(*) as count, COALESCE(SUM(total_amount), 0) as amount
       FROM rent_records
       GROUP BY status`
    )
    .all();

  // Recent Transactions
  const recentTransactions = db
    .prepare(
      `SELECT p.id, p.transaction_id, p.amount, p.payment_method, p.payment_mode, p.paid_at, p.status,
              u.name as student_name, rr.billing_month, inv.invoice_number
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN users u ON u.id = s.user_id
       JOIN rent_records rr ON rr.id = p.rent_record_id
       LEFT JOIN invoices inv ON inv.payment_id = p.id
       ORDER BY p.id DESC LIMIT 6`
    )
    .all();

  // Recent Student Registrations
  const recentRegistrations = db
    .prepare(
      `SELECT s.id, s.student_code, u.name, u.email, u.phone, s.joining_date, s.approval_status,
              r.room_number, b.bed_number
       FROM students s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN room_allocations ra ON ra.student_id = s.id AND ra.status = 'Active'
       LEFT JOIN rooms r ON r.id = ra.room_id
       LEFT JOIN beds b ON b.id = ra.bed_id
       ORDER BY s.id DESC LIMIT 6`
    )
    .all();

  res.json({
    kpis: {
      totalRooms: roomStats.totalRooms || 0,
      totalBeds: bedStats.totalBeds || 0,
      occupiedBeds: bedStats.occupiedBeds || 0,
      vacantBeds: bedStats.vacantBeds || 0,
      maintenanceBeds: bedStats.maintenanceBeds || 0,
      totalStudents: studentStats.totalStudents || 0,
      pendingApprovals: studentStats.pendingApprovals || 0,
      pendingBedRequests: pendingBedRequests.cnt || 0,
      monthlyRevenue: monthlyRevRow.monthlyRevenue || 0,
      pendingRent: pendingRentRow.pendingRent || 0,
      totalComplaints: complaintStats.totalComplaints || 0,
      openComplaints: complaintStats.openComplaints || 0,
    },
    charts: {
      revenueChart,
      occupancyChart,
      paymentStatusChart,
    },
    recentTransactions,
    recentRegistrations,
  });
});

// ============================================================
// ROOMS & BEDS MANAGEMENT
// ============================================================

apiRouter.get('/rooms', requireAuth, (req: AuthedRequest, res) => {
  const roomType = typeof req.query.roomType === 'string' ? req.query.roomType : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';

  const rooms = db.prepare('SELECT * FROM rooms ORDER BY floor_number ASC, room_number ASC').all() as Array<{
    id: number;
    room_number: string;
    room_type: string;
    capacity: number;
    floor_number: number;
    monthly_rent: number;
    facilities: string;
    status: string;
    created_at: string;
  }>;

  const beds = db
    .prepare(
      `SELECT b.id, b.room_id, b.bed_number, b.status, b.current_student_id,
              u.name as student_name, s.student_code
       FROM beds b
       LEFT JOIN students s ON s.id = b.current_student_id
       LEFT JOIN users u ON u.id = s.user_id
       ORDER BY b.bed_number ASC`
    )
    .all() as Array<{
    id: number;
    room_id: number;
    bed_number: string;
    status: string;
    current_student_id: number | null;
    student_name: string | null;
    student_code: string | null;
  }>;

  const isOwner = req.authUser?.role === 'owner';

  const result = rooms
    .map((r) => {
      const roomBeds = beds
        .filter((b) => b.room_id === r.id)
        .map((b) => ({
          id: b.id,
          room_id: b.room_id,
          bed_number: b.bed_number,
          status: b.status,
          current_student_id: isOwner ? b.current_student_id : null,
          student_name: isOwner ? b.student_name : null,
          student_code: isOwner ? b.student_code : null,
        }));
      const occupiedBeds = roomBeds.filter((b) => b.status === 'Occupied').length;
      const vacantBeds = roomBeds.filter((b) => b.status === 'Vacant').length;
      let parsedFacilities: string[] = [];
      try {
        parsedFacilities = JSON.parse(r.facilities);
      } catch {
        parsedFacilities = [];
      }
      return {
        ...r,
        facilities: parsedFacilities,
        occupiedBeds,
        vacantBeds,
        beds: roomBeds,
      };
    })
    .filter((r) => (!roomType || roomType === 'All' || r.room_type === roomType))
    .filter((r) => (!status || status === 'All' || r.status === status));

  res.json(result);
});

const roomSchema = z.object({
  roomNumber: z.string().trim().min(1).max(20),
  roomType: z.enum(['Single Seater', 'Double Seater', 'Triple Seater', 'Four Seater']),
  floorNumber: z.coerce.number().int().min(0).max(50),
  monthlyRent: z.coerce.number().min(0).max(1000000),
  facilities: z.array(z.string().trim().min(1).max(60)).default([]),
  status: z.enum(['Available', 'Occupied', 'Maintenance']).default('Available'),
});

apiRouter.post('/rooms', requireAuth, requireOwner, (req, res) => {
  const parsed = roomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid room data.' });
    return;
  }

  const cap = ROOM_CAPACITY_MAP[parsed.data.roomType];
  try {
    const created = runInTransaction(() => {
      const dup = db
        .prepare('SELECT id FROM rooms WHERE room_number = ?')
        .get(parsed.data.roomNumber);
      if (dup) return { conflict: true as const };

      const rRes = db
        .prepare(
          `INSERT INTO rooms (room_number, room_type, capacity, floor_number, monthly_rent, facilities, status)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          parsed.data.roomNumber,
          parsed.data.roomType,
          cap,
          parsed.data.floorNumber,
          parsed.data.monthlyRent,
          JSON.stringify(parsed.data.facilities),
          parsed.data.status
        );
      const roomId = Number(rRes.lastInsertRowid);

      const letters = ['A', 'B', 'C', 'D'];
      const bedStatus = parsed.data.status === 'Maintenance' ? 'Maintenance' : 'Vacant';
      const insertBed = db.prepare('INSERT INTO beds (room_id, bed_number, status) VALUES (?, ?, ?)');
      for (let i = 0; i < cap; i++) {
        insertBed.run(roomId, `${parsed.data.roomNumber}-${letters[i]}`, bedStatus);
      }
      return { id: roomId };
    });

    if ('conflict' in created) {
      res.status(409).json({ error: `Room ${parsed.data.roomNumber} already exists.` });
      return;
    }

    res.status(201).json({ id: created.id, message: `Room ${parsed.data.roomNumber} created with ${cap} beds.` });
  } catch (err) {
    console.error('Create room error:', err);
    res.status(500).json({ error: 'Failed to create room.' });
  }
});

apiRouter.put('/rooms/:id', requireAuth, requireOwner, (req, res) => {
  const roomId = parsePositiveInt(req.params.id);
  if (!roomId) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = roomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid room data.' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const existing = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as
        | { id: number; room_number: string; capacity: number; status: string }
        | undefined;
      if (!existing) return { error: 'Room not found.', code: 404 as const };

      const dup = db
        .prepare('SELECT id FROM rooms WHERE room_number = ? AND id != ?')
        .get(parsed.data.roomNumber, roomId);
      if (dup) return { error: `Room number ${parsed.data.roomNumber} is already used.`, code: 409 as const };

      const newCap = ROOM_CAPACITY_MAP[parsed.data.roomType];
      const currentBeds = db
        .prepare('SELECT id, bed_number, status FROM beds WHERE room_id = ? ORDER BY bed_number ASC')
        .all(roomId) as Array<{ id: number; bed_number: string; status: string }>;
      const occupiedCount = currentBeds.filter((b) => b.status === 'Occupied').length;

      if (newCap < occupiedCount) {
        return {
          error: `Cannot reduce capacity to ${newCap} because ${occupiedCount} beds are currently occupied.`,
          code: 400 as const,
        };
      }

      if (parsed.data.status === 'Maintenance' && occupiedCount > 0) {
        return {
          error: 'Vacate occupied beds before placing this room under Maintenance.',
          code: 400 as const,
        };
      }

      db.prepare(
        `UPDATE rooms
         SET room_number = ?, room_type = ?, capacity = ?, floor_number = ?, monthly_rent = ?, facilities = ?, status = ?
         WHERE id = ?`
      ).run(
        parsed.data.roomNumber,
        parsed.data.roomType,
        newCap,
        parsed.data.floorNumber,
        parsed.data.monthlyRent,
        JSON.stringify(parsed.data.facilities),
        parsed.data.status,
        roomId
      );

      // Update bed statuses if toggling maintenance
      if (parsed.data.status === 'Maintenance') {
        db.prepare(`UPDATE beds SET status = 'Maintenance' WHERE room_id = ? AND status = 'Vacant'`).run(roomId);
      } else {
        db.prepare(`UPDATE beds SET status = 'Vacant' WHERE room_id = ? AND status = 'Maintenance'`).run(roomId);
      }

      // Adjust bed count if capacity changed
      const letters = ['A', 'B', 'C', 'D'];
      if (newCap > currentBeds.length) {
        const existingNums = new Set(currentBeds.map((b) => b.bed_number));
        const insertBed = db.prepare('INSERT INTO beds (room_id, bed_number, status) VALUES (?, ?, ?)');
        for (let i = 0; i < newCap; i++) {
          const candidate = `${parsed.data.roomNumber}-${letters[i]}`;
          if (!existingNums.has(candidate)) {
            insertBed.run(roomId, candidate, parsed.data.status === 'Maintenance' ? 'Maintenance' : 'Vacant');
          }
        }
      } else if (newCap < currentBeds.length) {
        const toRemove = currentBeds.length - newCap;
        const removable = currentBeds.filter((b) => b.status !== 'Occupied').slice(-toRemove);
        const delBed = db.prepare('DELETE FROM beds WHERE id = ?');
        for (const b of removable) {
          delBed.run(b.id);
        }
      }

      recalculateRoomStatus(roomId);
      return { ok: true as const };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }

    res.json({ message: 'Room updated successfully.' });
  } catch (err) {
    console.error('Update room error:', err);
    res.status(500).json({ error: 'Failed to update room.' });
  }
});

apiRouter.delete('/rooms/:id', requireAuth, requireOwner, (req, res) => {
  const roomId = parsePositiveInt(req.params.id);
  if (!roomId) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }

  const occupied = db
    .prepare(`SELECT COUNT(*) as cnt FROM beds WHERE room_id = ? AND status = 'Occupied'`)
    .get(roomId) as { cnt: number };
  if (occupied.cnt > 0) {
    res.status(400).json({ error: 'Cannot delete a room with occupied beds. Vacate all beds first.' });
    return;
  }

  const info = db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  res.json({ message: 'Room deleted successfully.' });
});

apiRouter.get('/beds', requireAuth, requireOwner, (_req, res) => {
  const beds = db
    .prepare(
      `SELECT b.id, b.room_id, b.bed_number, b.status, b.current_student_id,
              r.room_number, r.room_type, r.floor_number, r.monthly_rent, r.status as room_status,
              u.name as student_name, u.phone as student_phone, s.student_code,
              ra.id as allocation_id, ra.allocated_at, ra.monthly_rent as allocated_rent
       FROM beds b
       JOIN rooms r ON r.id = b.room_id
       LEFT JOIN students s ON s.id = b.current_student_id
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN room_allocations ra ON ra.bed_id = b.id AND ra.status = 'Active'
       ORDER BY r.floor_number ASC, r.room_number ASC, b.bed_number ASC`
    )
    .all();
  res.json(beds);
});

apiRouter.post('/beds/allocate', requireAuth, requireOwner, (req, res) => {
  const schema = z.object({
    studentId: z.coerce.number().int().positive(),
    bedId: z.coerce.number().int().positive(),
    monthlyRent: z.coerce.number().min(0).optional(),
    notes: z.string().trim().max(250).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a valid student and vacant bed.' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const student = db
        .prepare(
          `SELECT s.id, s.user_id, s.monthly_rent_override, s.approval_status, s.is_active, u.name
           FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?`
        )
        .get(parsed.data.studentId) as
        | {
            id: number;
            user_id: number;
            monthly_rent_override: number | null;
            approval_status: string;
            is_active: number;
            name: string;
          }
        | undefined;

      if (!student || student.is_active !== 1 || student.approval_status !== 'approved') {
        return { error: 'Student must be approved and active before bed allocation.', code: 400 as const };
      }

      const activeStudentAlloc = db
        .prepare(`SELECT id FROM room_allocations WHERE student_id = ? AND status = 'Active'`)
        .get(student.id);
      if (activeStudentAlloc) {
        return {
          error: 'This student already has an active bed. Use "Change Bed" instead.',
          code: 409 as const,
        };
      }

      const bed = db
        .prepare(
          `SELECT b.id, b.room_id, b.bed_number, b.status, r.room_number, r.monthly_rent, r.status as room_status
           FROM beds b JOIN rooms r ON r.id = b.room_id WHERE b.id = ?`
        )
        .get(parsed.data.bedId) as
        | {
            id: number;
            room_id: number;
            bed_number: string;
            status: string;
            room_number: string;
            monthly_rent: number;
            room_status: string;
          }
        | undefined;

      if (!bed) return { error: 'Bed not found.', code: 404 as const };
      if (bed.status !== 'Vacant' || bed.room_status === 'Maintenance') {
        return { error: `Bed ${bed.bed_number} is not available for allocation.`, code: 409 as const };
      }

      const rentAmount =
        parsed.data.monthlyRent ?? student.monthly_rent_override ?? bed.monthly_rent;
      const today = new Date().toISOString().slice(0, 10);

      const allocRes = db
        .prepare(
          `INSERT INTO room_allocations (student_id, room_id, bed_id, allocated_at, monthly_rent, status, notes)
           VALUES (?, ?, ?, ?, ?, 'Active', ?)`
        )
        .run(student.id, bed.room_id, bed.id, today, rentAmount, parsed.data.notes);
      const allocId = Number(allocRes.lastInsertRowid);

      db.prepare(`UPDATE beds SET status = 'Occupied', current_student_id = ? WHERE id = ?`).run(
        student.id,
        bed.id
      );
      recalculateRoomStatus(bed.room_id);

      // Dismiss any pending requests from this student
      db.prepare(
        `UPDATE room_allocations SET status = 'Rejected' WHERE student_id = ? AND status = 'Requested'`
      ).run(student.id);

      createInitialRentAndInvoiceForAllocation(
        student.id,
        allocId,
        bed.room_number,
        bed.bed_number,
        rentAmount
      );

      notifyUser(
        student.user_id,
        'Bed Allocated',
        `You have been allocated Room ${bed.room_number}, Bed ${bed.bed_number} at ₹${rentAmount.toLocaleString('en-IN')}/month.`,
        'allocation'
      );

      return { ok: true as const, message: `Bed ${bed.bed_number} allocated to ${student.name}.` };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }

    res.json({ message: result.message });
  } catch (err) {
    console.error('Allocate bed error:', err);
    res.status(409).json({ error: 'Unable to allocate bed — bed may already be occupied.' });
  }
});

apiRouter.post('/beds/change', requireAuth, requireOwner, (req, res) => {
  const schema = z.object({
    studentId: z.coerce.number().int().positive(),
    newBedId: z.coerce.number().int().positive(),
    monthlyRent: z.coerce.number().min(0).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a student and a vacant destination bed.' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const currentAlloc = db
        .prepare(
          `SELECT ra.id, ra.room_id, ra.bed_id, s.user_id, s.monthly_rent_override, u.name
           FROM room_allocations ra
           JOIN students s ON s.id = ra.student_id
           JOIN users u ON u.id = s.user_id
           WHERE ra.student_id = ? AND ra.status = 'Active'`
        )
        .get(parsed.data.studentId) as
        | {
            id: number;
            room_id: number;
            bed_id: number;
            user_id: number;
            monthly_rent_override: number | null;
            name: string;
          }
        | undefined;

      if (!currentAlloc) {
        return { error: 'Student does not currently have an active bed.', code: 404 as const };
      }

      const newBed = db
        .prepare(
          `SELECT b.id, b.room_id, b.bed_number, b.status, r.room_number, r.monthly_rent, r.status as room_status
           FROM beds b JOIN rooms r ON r.id = b.room_id WHERE b.id = ?`
        )
        .get(parsed.data.newBedId) as
        | {
            id: number;
            room_id: number;
            bed_number: string;
            status: string;
            room_number: string;
            monthly_rent: number;
            room_status: string;
          }
        | undefined;

      if (!newBed || newBed.status !== 'Vacant' || newBed.room_status === 'Maintenance') {
        return { error: 'Destination bed is not vacant.', code: 409 as const };
      }

      const today = new Date().toISOString().slice(0, 10);

      // Vacate old bed
      db.prepare(`UPDATE room_allocations SET status = 'Vacated', vacated_at = ? WHERE id = ?`).run(
        today,
        currentAlloc.id
      );
      db.prepare(`UPDATE beds SET status = 'Vacant', current_student_id = NULL WHERE id = ?`).run(
        currentAlloc.bed_id
      );
      recalculateRoomStatus(currentAlloc.room_id);

      // Allocate new bed
      const rentAmount =
        parsed.data.monthlyRent ?? currentAlloc.monthly_rent_override ?? newBed.monthly_rent;

      db.prepare(
        `INSERT INTO room_allocations (student_id, room_id, bed_id, allocated_at, monthly_rent, status, notes)
         VALUES (?, ?, ?, ?, ?, 'Active', 'Bed transfer')`
      ).run(parsed.data.studentId, newBed.room_id, newBed.id, today, rentAmount);

      db.prepare(`UPDATE beds SET status = 'Occupied', current_student_id = ? WHERE id = ?`).run(
        parsed.data.studentId,
        newBed.id
      );
      recalculateRoomStatus(newBed.room_id);

      notifyUser(
        currentAlloc.user_id,
        'Room / Bed Changed',
        `Your allocation has been moved to Room ${newBed.room_number}, Bed ${newBed.bed_number}.`,
        'allocation'
      );

      return { ok: true as const, message: `${currentAlloc.name} moved to Bed ${newBed.bed_number}.` };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }

    res.json({ message: result.message });
  } catch (err) {
    console.error('Change bed error:', err);
    res.status(409).json({ error: 'Could not transfer bed allocation.' });
  }
});

apiRouter.post('/beds/vacate', requireAuth, requireOwner, (req, res) => {
  const schema = z.object({ bedId: z.coerce.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid bedId required.' });
    return;
  }

  const result = runInTransaction(() => {
    const bed = db
      .prepare('SELECT id, room_id, bed_number, current_student_id FROM beds WHERE id = ?')
      .get(parsed.data.bedId) as
      | { id: number; room_id: number; bed_number: string; current_student_id: number | null }
      | undefined;

    if (!bed || !bed.current_student_id) {
      return { error: 'Bed is already vacant.', code: 400 as const };
    }

    const st = db
      .prepare('SELECT user_id FROM students WHERE id = ?')
      .get(bed.current_student_id) as { user_id: number } | undefined;

    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      `UPDATE room_allocations SET status = 'Vacated', vacated_at = ? WHERE bed_id = ? AND status = 'Active'`
    ).run(today, bed.id);

    db.prepare(`UPDATE beds SET status = 'Vacant', current_student_id = NULL WHERE id = ?`).run(bed.id);
    recalculateRoomStatus(bed.room_id);

    if (st) {
      notifyUser(
        st.user_id,
        'Bed Vacated / Checkout Recorded',
        `Your allocation for Bed ${bed.bed_number} has been marked as vacated.`,
        'allocation'
      );
    }

    return { ok: true as const, message: `Bed ${bed.bed_number} is now vacant.` };
  });

  if ('error' in result) {
    res.status(result.code ?? 400).json({ error: result.error });
    return;
  }
  res.json({ message: result.message });
});

apiRouter.get('/allocations/requests', requireAuth, requireOwner, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT ra.id, ra.student_id, ra.room_id, ra.bed_id, ra.monthly_rent, ra.notes, ra.created_at,
              u.name as student_name, u.email as student_email, u.phone as student_phone,
              s.student_code, r.room_number, r.room_type, b.bed_number, b.status as bed_status
       FROM room_allocations ra
       JOIN students s ON s.id = ra.student_id
       JOIN users u ON u.id = s.user_id
       JOIN rooms r ON r.id = ra.room_id
       JOIN beds b ON b.id = ra.bed_id
       WHERE ra.status = 'Requested'
       ORDER BY ra.id DESC`
    )
    .all();
  res.json(rows);
});

apiRouter.post('/allocations/requests/:id/decide', requireAuth, requireOwner, (req, res) => {
  const reqId = parsePositiveInt(req.params.id);
  const schema = z.object({ action: z.enum(['approve', 'reject']) });
  const parsed = schema.safeParse(req.body);
  if (!reqId || !parsed.success) {
    res.status(400).json({ error: 'Invalid decision request.' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const allocReq = db
        .prepare(
          `SELECT ra.*, s.user_id, r.room_number, b.bed_number, b.status as bed_status
           FROM room_allocations ra
           JOIN students s ON s.id = ra.student_id
           JOIN rooms r ON r.id = ra.room_id
           JOIN beds b ON b.id = ra.bed_id
           WHERE ra.id = ? AND ra.status = 'Requested'`
        )
        .get(reqId) as
        | {
            id: number;
            student_id: number;
            room_id: number;
            bed_id: number;
            monthly_rent: number;
            user_id: number;
            room_number: string;
            bed_number: string;
            bed_status: string;
          }
        | undefined;

      if (!allocReq) return { error: 'Allocation request not found.', code: 404 as const };

      if (parsed.data.action === 'reject') {
        db.prepare(`UPDATE room_allocations SET status = 'Rejected' WHERE id = ?`).run(reqId);
        notifyUser(
          allocReq.user_id,
          'Bed Request Declined',
          `Your request for Bed ${allocReq.bed_number} (Room ${allocReq.room_number}) was declined by the owner.`,
          'allocation'
        );
        return { ok: true as const, message: 'Booking request declined.' };
      }

      if (allocReq.bed_status !== 'Vacant') {
        return {
          error: `Bed ${allocReq.bed_number} is no longer vacant and cannot be approved.`,
          code: 409 as const,
        };
      }

      // If student already has an active bed, vacate it cleanly during transfer
      const existingActive = db
        .prepare(`SELECT id, room_id, bed_id FROM room_allocations WHERE student_id = ? AND status = 'Active'`)
        .get(allocReq.student_id) as { id: number; room_id: number; bed_id: number } | undefined;

      const today = new Date().toISOString().slice(0, 10);
      if (existingActive) {
        db.prepare(`UPDATE room_allocations SET status = 'Vacated', vacated_at = ? WHERE id = ?`).run(
          today,
          existingActive.id
        );
        db.prepare(`UPDATE beds SET status = 'Vacant', current_student_id = NULL WHERE id = ?`).run(
          existingActive.bed_id
        );
        recalculateRoomStatus(existingActive.room_id);
      }

      db.prepare(
        `UPDATE room_allocations SET status = 'Active', allocated_at = ? WHERE id = ?`
      ).run(today, reqId);
      db.prepare(`UPDATE beds SET status = 'Occupied', current_student_id = ? WHERE id = ?`).run(
        allocReq.student_id,
        allocReq.bed_id
      );
      recalculateRoomStatus(allocReq.room_id);

      // Reject any other competing requests for the same bed
      db.prepare(
        `UPDATE room_allocations SET status = 'Rejected' WHERE bed_id = ? AND status = 'Requested' AND id != ?`
      ).run(allocReq.bed_id, reqId);

      createInitialRentAndInvoiceForAllocation(
        allocReq.student_id,
        reqId,
        allocReq.room_number,
        allocReq.bed_number,
        allocReq.monthly_rent
      );

      notifyUser(
        allocReq.user_id,
        'Bed Request Approved',
        `Your request for Room ${allocReq.room_number}, Bed ${allocReq.bed_number} has been approved!`,
        'allocation'
      );

      return { ok: true as const, message: `Approved allocation for Bed ${allocReq.bed_number}.` };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }
    res.json({ message: result.message });
  } catch (err) {
    console.error('Allocation decision error:', err);
    res.status(409).json({ error: 'Could not approve request due to bed availability conflict.' });
  }
});

// ============================================================
// STUDENT MANAGEMENT, INVITATIONS & PASSWORD RESETS (OWNER)
// ============================================================

apiRouter.get('/students', requireAuth, requireOwner, (_req, res) => {
  refreshOverdueStatuses();
  const rows = db
    .prepare(
      `SELECT s.*, u.name, u.email, u.phone, u.status as account_status,
              CASE WHEN u.password_hash IS NOT NULL THEN 1 ELSE 0 END as has_password,
              ra.id as allocation_id, ra.room_id, ra.bed_id, ra.monthly_rent as allocated_rent, ra.allocated_at,
              r.room_number, r.room_type, b.bed_number,
              COALESCE((SELECT SUM(total_amount) FROM rent_records WHERE student_id = s.id AND status IN ('Pending', 'Overdue')), 0) as pending_amount,
              COALESCE((SELECT SUM(amount) FROM payments WHERE student_id = s.id AND status = 'Verified'), 0) as total_paid
       FROM students s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN room_allocations ra ON ra.student_id = s.id AND ra.status = 'Active'
       LEFT JOIN rooms r ON r.id = ra.room_id
       LEFT JOIN beds b ON b.id = ra.bed_id
       ORDER BY s.id DESC`
    )
    .all();
  res.json(rows);
});

const createStudentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().min(7).max(25),
  password: z.string().min(8).max(128),
  guardianName: z.string().trim().max(100).optional().default(''),
  guardianPhone: z.string().trim().max(25).optional().default(''),
  collegeOrWork: z.string().trim().max(150).optional().default(''),
  address: z.string().trim().max(250).optional().default(''),
  idProofType: z.string().trim().max(50).optional().default('Aadhaar Card'),
  idProofNumber: z.string().trim().max(50).optional().default(''),
  joiningDate: z.string().trim().optional(),
  monthlyRentOverride: z.coerce.number().min(0).optional().nullable(),
  bedId: z.coerce.number().int().positive().optional().nullable(),
});

apiRouter.post('/students', requireAuth, requireOwner, (req, res) => {
  const parsed = createStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid student details.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  try {
    const result = runInTransaction(() => {
      const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (dup) return { error: 'A user with this email already exists.', code: 409 as const };

      const uRes = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, phone, status)
           VALUES (?, ?, ?, 'student', ?, 'active')`
        )
        .run(parsed.data.name, email, hashPassword(parsed.data.password), parsed.data.phone);
      const userId = Number(uRes.lastInsertRowid);

      const code = getNextStudentCode();
      const joining = parsed.data.joiningDate || new Date().toISOString().slice(0, 10);

      const sRes = db
        .prepare(
          `INSERT INTO students (user_id, student_code, guardian_name, guardian_phone, college_or_work, address, id_proof_type, id_proof_number, joining_date, monthly_rent_override, approval_status, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 1)`
        )
        .run(
          userId,
          code,
          parsed.data.guardianName,
          parsed.data.guardianPhone,
          parsed.data.collegeOrWork,
          parsed.data.address,
          parsed.data.idProofType,
          parsed.data.idProofNumber,
          joining,
          parsed.data.monthlyRentOverride ?? null
        );
      const studentId = Number(sRes.lastInsertRowid);

      if (parsed.data.bedId) {
        const bed = db
          .prepare(
            `SELECT b.id, b.room_id, b.bed_number, b.status, r.room_number, r.monthly_rent, r.status as room_status
             FROM beds b JOIN rooms r ON r.id = b.room_id WHERE b.id = ?`
          )
          .get(parsed.data.bedId) as
          | {
              id: number;
              room_id: number;
              bed_number: string;
              status: string;
              room_number: string;
              monthly_rent: number;
              room_status: string;
            }
          | undefined;
        if (!bed || bed.status !== 'Vacant' || bed.room_status === 'Maintenance') {
          throw new Error('BED_UNAVAILABLE');
        }
        const rent = parsed.data.monthlyRentOverride ?? bed.monthly_rent;
        const aRes = db
          .prepare(
            `INSERT INTO room_allocations (student_id, room_id, bed_id, allocated_at, monthly_rent, status, notes)
             VALUES (?, ?, ?, ?, ?, 'Active', 'Allocated at onboarding')`
          )
          .run(studentId, bed.room_id, bed.id, joining, rent);
        const allocId = Number(aRes.lastInsertRowid);

        db.prepare(`UPDATE beds SET status = 'Occupied', current_student_id = ? WHERE id = ?`).run(
          studentId,
          bed.id
        );
        recalculateRoomStatus(bed.room_id);
        createInitialRentAndInvoiceForAllocation(studentId, allocId, bed.room_number, bed.bed_number, rent);
      }

      notifyUser(
        userId,
        'Student Portal Activated',
        `Welcome ${parsed.data.name}! Your student account (${code}) has been created by the hostel office.`,
        'system'
      );

      return { ok: true as const, id: studentId, studentCode: code };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }

    res.status(201).json({ id: result.id, message: `Student ${result.studentCode} registered successfully.` });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'BED_UNAVAILABLE') {
      res.status(409).json({ error: 'Selected bed is not available.' });
      return;
    }
    console.error('Create student error:', err);
    res.status(500).json({ error: 'Failed to create student.' });
  }
});

apiRouter.put('/students/:id', requireAuth, requireOwner, (req, res) => {
  const studentId = parsePositiveInt(req.params.id);
  if (!studentId) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }

  const schema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(25).optional(),
    guardianName: z.string().trim().max(100).optional(),
    guardianPhone: z.string().trim().max(25).optional(),
    collegeOrWork: z.string().trim().max(150).optional(),
    address: z.string().trim().max(250).optional(),
    idProofType: z.string().trim().max(50).optional(),
    idProofNumber: z.string().trim().max(50).optional(),
    monthlyRentOverride: z.coerce.number().min(0).nullable().optional(),
    approvalStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
    isActive: z.boolean().optional(),
    newPassword: z.string().min(8).max(128).optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
    return;
  }

  const st = db
    .prepare('SELECT id, user_id, approval_status FROM students WHERE id = ?')
    .get(studentId) as { id: number; user_id: number; approval_status: string } | undefined;

  if (!st) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  runInTransaction(() => {
    const d = parsed.data;
    if (d.name !== undefined || d.phone !== undefined) {
      db.prepare(
        'UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone) WHERE id = ?'
      ).run(d.name ?? null, d.phone ?? null, st.user_id);
    }

    if (d.newPassword) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(d.newPassword),
        st.user_id
      );
    }

    if (d.approvalStatus !== undefined) {
      db.prepare('UPDATE students SET approval_status = ? WHERE id = ?').run(d.approvalStatus, studentId);
      const userStatus = d.approvalStatus === 'approved' ? 'active' : d.approvalStatus === 'pending' ? 'pending' : 'inactive';
      db.prepare('UPDATE users SET status = ? WHERE id = ?').run(userStatus, st.user_id);
      if (d.approvalStatus === 'approved' && st.approval_status !== 'approved') {
        notifyUser(
          st.user_id,
          'Registration Approved',
          'Your student portal account has been approved by the hostel owner.',
          'system'
        );
      }
    }

    if (d.isActive !== undefined) {
      db.prepare('UPDATE students SET is_active = ? WHERE id = ?').run(d.isActive ? 1 : 0, studentId);
      db.prepare('UPDATE users SET status = ? WHERE id = ?').run(d.isActive ? 'active' : 'inactive', st.user_id);
    }

    db.prepare(
      `UPDATE students
       SET guardian_name = COALESCE(?, guardian_name),
           guardian_phone = COALESCE(?, guardian_phone),
           college_or_work = COALESCE(?, college_or_work),
           address = COALESCE(?, address),
           id_proof_type = COALESCE(?, id_proof_type),
           id_proof_number = COALESCE(?, id_proof_number)
       WHERE id = ?`
    ).run(
      d.guardianName ?? null,
      d.guardianPhone ?? null,
      d.collegeOrWork ?? null,
      d.address ?? null,
      d.idProofType ?? null,
      d.idProofNumber ?? null,
      studentId
    );

    if (d.monthlyRentOverride !== undefined) {
      db.prepare('UPDATE students SET monthly_rent_override = ? WHERE id = ?').run(
        d.monthlyRentOverride,
        studentId
      );
      if (d.monthlyRentOverride !== null) {
        db.prepare(
          `UPDATE room_allocations SET monthly_rent = ? WHERE student_id = ? AND status = 'Active'`
        ).run(d.monthlyRentOverride, studentId);
      }
    }
  });

  res.json({ message: 'Student record updated.' });
});

apiRouter.delete('/students/:id', requireAuth, requireOwner, (req, res) => {
  const studentId = parsePositiveInt(req.params.id);
  if (!studentId) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }

  const st = db.prepare('SELECT id, user_id FROM students WHERE id = ?').get(studentId) as
    | { id: number; user_id: number }
    | undefined;
  if (!st) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  runInTransaction(() => {
    const activeAlloc = db
      .prepare(`SELECT id, room_id, bed_id FROM room_allocations WHERE student_id = ? AND status = 'Active'`)
      .get(studentId) as { id: number; room_id: number; bed_id: number } | undefined;

    if (activeAlloc) {
      db.prepare(`UPDATE beds SET status = 'Vacant', current_student_id = NULL WHERE id = ?`).run(
        activeAlloc.bed_id
      );
      recalculateRoomStatus(activeAlloc.room_id);
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(st.user_id);
  });

  res.json({ message: 'Student account deleted and bed released.' });
});

apiRouter.get('/invitations', requireAuth, requireOwner, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT i.id, i.code, i.label, i.is_used, i.created_at, u.name as used_by_name, u.email as used_by_email
       FROM invitations i
       LEFT JOIN users u ON u.id = i.used_by_user_id
       ORDER BY i.id DESC LIMIT 30`
    )
    .all();
  res.json(rows);
});

apiRouter.post('/invitations', requireAuth, requireOwner, (req: AuthedRequest, res) => {
  const schema = z.object({ label: z.string().trim().max(100).optional().default('') });
  const parsed = schema.safeParse(req.body);
  const label = parsed.success ? parsed.data.label : '';
  const code = generateInviteCode();

  db.prepare('INSERT INTO invitations (code, label, created_by) VALUES (?, ?, ?)').run(
    code,
    label,
    req.authUser!.id
  );
  res.status(201).json({ code, label, message: `Invitation code ${code} generated.` });
});

apiRouter.get('/owner/password-resets', requireAuth, requireOwner, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT pr.id, pr.status, pr.expires_at, pr.created_at, u.name, u.email, u.role
       FROM password_resets pr
       JOIN users u ON u.id = pr.user_id
       ORDER BY pr.id DESC LIMIT 20`
    )
    .all();
  res.json(rows);
});

apiRouter.post('/owner/password-resets/:id/issue-code', requireAuth, requireOwner, (req, res) => {
  const resetId = parsePositiveInt(req.params.id);
  if (!resetId) {
    res.status(400).json({ error: 'Invalid reset request ID.' });
    return;
  }

  const row = db
    .prepare('SELECT id, user_id FROM password_resets WHERE id = ?')
    .get(resetId) as { id: number; user_id: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Password reset request not found.' });
    return;
  }

  const code = generateResetCode();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString(); // 30 minutes
  db.prepare(
    `UPDATE password_resets SET reset_code_hash = ?, status = 'Code Issued', expires_at = ? WHERE id = ?`
  ).run(hashPassword(code), expiresAt, resetId);

  res.json({
    code,
    expiresAt,
    message: 'Share this 6-digit reset code securely with the resident. It expires in 30 minutes.',
  });
});

// ============================================================
// RENT, PAYMENTS & INVOICES
// ============================================================

apiRouter.get('/rent', requireAuth, (req: AuthedRequest, res) => {
  refreshOverdueStatuses();
  const user = req.authUser!;

  if (user.role === 'owner') {
    const rows = db
      .prepare(
        `SELECT rr.*, u.name as student_name, u.email as student_email, u.phone as student_phone,
                s.student_code, r.room_number, b.bed_number,
                inv.id as invoice_id, inv.invoice_number, inv.payment_date, inv.transaction_id
         FROM rent_records rr
         JOIN students s ON s.id = rr.student_id
         JOIN users u ON u.id = s.user_id
         LEFT JOIN room_allocations ra ON ra.id = rr.allocation_id
         LEFT JOIN rooms r ON r.id = ra.room_id
         LEFT JOIN beds b ON b.id = ra.bed_id
         LEFT JOIN invoices inv ON inv.rent_record_id = rr.id
         ORDER BY rr.billing_month DESC, rr.id DESC`
      )
      .all();
    res.json(rows);
    return;
  }

  const rows = db
    .prepare(
      `SELECT rr.*, r.room_number, b.bed_number,
              inv.id as invoice_id, inv.invoice_number, inv.payment_date, inv.transaction_id
       FROM rent_records rr
       LEFT JOIN room_allocations ra ON ra.id = rr.allocation_id
       LEFT JOIN rooms r ON r.id = ra.room_id
       LEFT JOIN beds b ON b.id = ra.bed_id
       LEFT JOIN invoices inv ON inv.rent_record_id = rr.id
       WHERE rr.student_id = ?
       ORDER BY rr.billing_month DESC, rr.id DESC`
    )
    .all(user.studentId!);
  res.json(rows);
});

apiRouter.post('/rent/generate-monthly', requireAuth, requireOwner, (req, res) => {
  const schema = z.object({
    billingMonth: z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM format'),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid billing period.' });
    return;
  }

  const activeAllocs = db
    .prepare(
      `SELECT ra.id as allocation_id, ra.student_id, ra.monthly_rent,
              s.user_id, s.monthly_rent_override, r.room_number, b.bed_number
       FROM room_allocations ra
       JOIN students s ON s.id = ra.student_id
       JOIN rooms r ON r.id = ra.room_id
       JOIN beds b ON b.id = ra.bed_id
       WHERE ra.status = 'Active' AND s.is_active = 1`
    )
    .all() as Array<{
    allocation_id: number;
    student_id: number;
    monthly_rent: number;
    user_id: number;
    monthly_rent_override: number | null;
    room_number: string;
    bed_number: string;
  }>;

  let createdCount = 0;
  const today = new Date().toISOString().slice(0, 10);

  runInTransaction(() => {
    for (const a of activeAllocs) {
      const exists = db
        .prepare('SELECT id FROM rent_records WHERE student_id = ? AND billing_month = ?')
        .get(a.student_id, parsed.data.billingMonth);
      if (exists) continue;

      const rentAmt = a.monthly_rent_override ?? a.monthly_rent;
      const status = parsed.data.dueDate < today ? 'Overdue' : 'Pending';

      const rrRes = db
        .prepare(
          `INSERT INTO rent_records (student_id, allocation_id, billing_month, base_rent, late_fee, total_amount, due_date, status)
           VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
        )
        .run(
          a.student_id,
          a.allocation_id,
          parsed.data.billingMonth,
          rentAmt,
          rentAmt,
          parsed.data.dueDate,
          status
        );
      const rentId = Number(rrRes.lastInsertRowid);
      const invNum = generateUniqueInvoiceNumber(parsed.data.billingMonth);

      db.prepare(
        `INSERT INTO invoices (invoice_number, rent_record_id, student_id, room_number, bed_number, billing_month, rent_amount, late_fee, total_amount, due_date, invoice_date, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(
        invNum,
        rentId,
        a.student_id,
        a.room_number,
        a.bed_number,
        parsed.data.billingMonth,
        rentAmt,
        rentAmt,
        parsed.data.dueDate,
        today,
        status
      );

      notifyUser(
        a.user_id,
        `Rent Invoice Generated (${parsed.data.billingMonth})`,
        `Invoice ${invNum} for ₹${rentAmt.toLocaleString('en-IN')} is due on ${parsed.data.dueDate}.`,
        'payment'
      );
      createdCount += 1;
    }
  });

  res.status(201).json({
    createdCount,
    message:
      createdCount > 0
        ? `Generated ${createdCount} monthly rent invoices for ${parsed.data.billingMonth}.`
        : `All allocated students already have invoices for ${parsed.data.billingMonth}.`,
  });
});

apiRouter.put('/rent/:id', requireAuth, requireOwner, (req, res) => {
  const rentId = parsePositiveInt(req.params.id);
  if (!rentId) {
    res.status(400).json({ error: 'Invalid rent record ID.' });
    return;
  }

  const schema = z.object({
    baseRent: z.coerce.number().min(0).optional(),
    lateFee: z.coerce.number().min(0).optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(['Paid', 'Pending', 'Overdue']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid rent update payload.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM rent_records WHERE id = ?').get(rentId) as
    | { id: number; base_rent: number; late_fee: number; due_date: string; status: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Rent record not found.' });
    return;
  }

  const baseRent = parsed.data.baseRent ?? existing.base_rent;
  const lateFee = parsed.data.lateFee ?? existing.late_fee;
  const totalAmount = baseRent + lateFee;
  const dueDate = parsed.data.dueDate ?? existing.due_date;
  const status = parsed.data.status ?? existing.status;

  runInTransaction(() => {
    db.prepare(
      `UPDATE rent_records SET base_rent = ?, late_fee = ?, total_amount = ?, due_date = ?, status = ? WHERE id = ?`
    ).run(baseRent, lateFee, totalAmount, dueDate, status, rentId);

    db.prepare(
      `UPDATE invoices SET rent_amount = ?, late_fee = ?, total_amount = ?, due_date = ?, status = ? WHERE rent_record_id = ?`
    ).run(baseRent, lateFee, totalAmount, dueDate, status, rentId);
  });

  res.json({ message: 'Rent record and linked invoice updated.' });
});

apiRouter.post('/payments/offline', requireAuth, requireOwner, (req: AuthedRequest, res) => {
  const schema = z.object({
    rentRecordId: z.coerce.number().int().positive(),
    paymentMethod: z.enum(['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Card']),
    referenceNumber: z.string().trim().max(80).optional().default(''),
    notes: z.string().trim().max(250).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid rent record and payment method.' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const rr = db
        .prepare(
          `SELECT rr.*, s.user_id, u.name as student_name
           FROM rent_records rr
           JOIN students s ON s.id = rr.student_id
           JOIN users u ON u.id = s.user_id
           WHERE rr.id = ?`
        )
        .get(parsed.data.rentRecordId) as
        | {
            id: number;
            student_id: number;
            user_id: number;
            billing_month: string;
            total_amount: number;
            status: string;
            student_name: string;
          }
        | undefined;

      if (!rr) return { error: 'Rent record not found.', code: 404 as const };
      if (rr.status === 'Paid') return { error: 'This rent record is already marked Paid.', code: 409 as const };

      const txnId =
        parsed.data.referenceNumber ||
        `OFF-${rr.billing_month.replace('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const paidAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

      const pRes = db
        .prepare(
          `INSERT INTO payments (rent_record_id, student_id, amount, payment_method, payment_mode, transaction_id, status, paid_at, recorded_by, notes)
           VALUES (?, ?, ?, ?, 'Offline', ?, 'Verified', ?, ?, ?)`
        )
        .run(
          rr.id,
          rr.student_id,
          rr.total_amount,
          parsed.data.paymentMethod,
          txnId,
          paidAt,
          req.authUser!.id,
          parsed.data.notes || 'Recorded offline by hostel owner'
        );
      const paymentId = Number(pRes.lastInsertRowid);

      db.prepare(`UPDATE rent_records SET status = 'Paid' WHERE id = ?`).run(rr.id);
      db.prepare(
        `UPDATE invoices SET status = 'Paid', payment_id = ?, payment_date = ?, transaction_id = ? WHERE rent_record_id = ?`
      ).run(paymentId, paidAt, txnId, rr.id);

      notifyUser(
        rr.user_id,
        'Payment Receipt Issued',
        `Your offline rent payment of ₹${rr.total_amount.toLocaleString('en-IN')} (${rr.billing_month}) via ${parsed.data.paymentMethod} was recorded. Receipt TXN: ${txnId}.`,
        'payment'
      );

      return { ok: true as const, transactionId: txnId, paymentId };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }

    res.status(201).json({
      transactionId: result.transactionId,
      message: 'Offline payment recorded and receipt generated.',
    });
  } catch (err) {
    console.error('Offline payment error:', err);
    res.status(500).json({ error: 'Could not record payment (check if reference ID is unique).' });
  }
});

// Online Payment Gateway (Razorpay Live or Server-Verified HMAC Sandbox)
apiRouter.post('/payments/create-order', requireAuth, requireStudent, async (req: AuthedRequest, res) => {
  const schema = z.object({ rentRecordId: z.coerce.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid rentRecordId required.' });
    return;
  }

  const rr = db
    .prepare(
      `SELECT rr.*, inv.invoice_number
       FROM rent_records rr
       LEFT JOIN invoices inv ON inv.rent_record_id = rr.id
       WHERE rr.id = ? AND rr.student_id = ?`
    )
    .get(parsed.data.rentRecordId, req.authUser!.studentId!) as
    | {
        id: number;
        total_amount: number;
        billing_month: string;
        status: string;
        invoice_number: string | null;
      }
    | undefined;

  if (!rr) {
    res.status(404).json({ error: 'Rent invoice not found for your account.' });
    return;
  }
  if (rr.status === 'Paid') {
    res.status(409).json({ error: 'This invoice is already paid.' });
    return;
  }

  const amountPaise = Math.round(rr.total_amount * 100);
  const receipt = rr.invoice_number || `RENT-${rr.id}`;

  if (isLiveRazorpayConfigured()) {
    try {
      const authBasic = Buffer.from(
        `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
      ).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authBasic}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
        }),
      });
      if (!rzpRes.ok) {
        const errText = await rzpRes.text();
        console.error('Razorpay API order error:', errText);
        res.status(502).json({ error: 'Payment gateway could not initialize order.' });
        return;
      }
      const orderData = (await rzpRes.json()) as { id: string; amount: number; currency: string };
      res.json({
        mode: 'live',
        keyId: getRazorpayKeyId(),
        orderId: orderData.id,
        amount: rr.total_amount,
        amountPaise: orderData.amount,
        currency: orderData.currency,
        receipt,
        billingMonth: rr.billing_month,
      });
      return;
    } catch (err) {
      console.error('Razorpay network error:', err);
      res.status(502).json({ error: 'Payment gateway unavailable.' });
      return;
    }
  }

  // Server-signed Sandbox Order (uses the same server-side HMAC-SHA256 verification flow)
  const orderId = `order_rzp_${crypto.randomBytes(6).toString('hex')}`;
  res.json({
    mode: 'sandbox',
    keyId: getRazorpayKeyId(),
    orderId,
    amount: rr.total_amount,
    amountPaise,
    currency: 'INR',
    receipt,
    billingMonth: rr.billing_month,
  });
});

// Sandbox checkout step that issues a signed gateway payment token (only active when live Razorpay keys are unset)
apiRouter.post('/payments/sandbox-authorize', requireAuth, requireStudent, (req: AuthedRequest, res) => {
  if (isLiveRazorpayConfigured()) {
    res.status(403).json({ error: 'Sandbox checkout disabled while live Razorpay is active.' });
    return;
  }
  const schema = z.object({
    orderId: z.string().trim().min(6),
    method: z.enum(['Razorpay UPI', 'Razorpay Card', 'Razorpay NetBanking']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid sandbox authorization payload.' });
    return;
  }

  const paymentId = `pay_rzp_${crypto.randomBytes(6).toString('hex')}`;
  const signature = createPaymentSignature(parsed.data.orderId, paymentId);
  res.json({
    razorpay_order_id: parsed.data.orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
    method: parsed.data.method,
  });
});

apiRouter.post('/payments/verify', requireAuth, requireStudent, (req: AuthedRequest, res) => {
  const schema = z.object({
    rentRecordId: z.coerce.number().int().positive(),
    razorpay_order_id: z.string().trim().min(6),
    razorpay_payment_id: z.string().trim().min(6),
    razorpay_signature: z.string().trim().min(16),
    paymentMethod: z.string().trim().max(50).optional().default('Razorpay Online'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Incomplete payment verification payload.' });
    return;
  }

  const isValid = verifyPaymentSignature(
    parsed.data.razorpay_order_id,
    parsed.data.razorpay_payment_id,
    parsed.data.razorpay_signature
  );
  if (!isValid) {
    res.status(400).json({ error: 'Payment signature verification failed. Transaction rejected.' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const rr = db
        .prepare('SELECT * FROM rent_records WHERE id = ? AND student_id = ?')
        .get(parsed.data.rentRecordId, req.authUser!.studentId!) as
        | { id: number; student_id: number; billing_month: string; total_amount: number; status: string }
        | undefined;

      if (!rr) return { error: 'Rent record not found.', code: 404 as const };
      if (rr.status === 'Paid') return { error: 'Rent record is already paid.', code: 409 as const };

      const paidAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const txnId = `RZP-${parsed.data.razorpay_payment_id.slice(-8).toUpperCase()}`;

      const pRes = db
        .prepare(
          `INSERT INTO payments (rent_record_id, student_id, amount, payment_method, payment_mode, gateway_order_id, gateway_payment_id, transaction_id, status, paid_at, recorded_by, notes)
           VALUES (?, ?, ?, ?, 'Online', ?, ?, ?, 'Verified', ?, ?, 'Verified via HMAC-SHA256 gateway signature')`
        )
        .run(
          rr.id,
          rr.student_id,
          rr.total_amount,
          parsed.data.paymentMethod,
          parsed.data.razorpay_order_id,
          parsed.data.razorpay_payment_id,
          txnId,
          paidAt,
          req.authUser!.id
        );
      const paymentId = Number(pRes.lastInsertRowid);

      db.prepare(`UPDATE rent_records SET status = 'Paid' WHERE id = ?`).run(rr.id);
      db.prepare(
        `UPDATE invoices SET status = 'Paid', payment_id = ?, payment_date = ?, transaction_id = ? WHERE rent_record_id = ?`
      ).run(paymentId, paidAt, txnId, rr.id);

      notifyUser(
        req.authUser!.id,
        'Rent Payment Confirmed',
        `Payment of ₹${rr.total_amount.toLocaleString('en-IN')} for ${rr.billing_month} verified (TXN: ${txnId}). Receipt ready to download.`,
        'payment'
      );

      notifyAllOwners(
        'Online Rent Payment Received',
        `${req.authUser!.name} paid ₹${rr.total_amount.toLocaleString('en-IN')} for ${rr.billing_month} (${txnId}).`,
        'payment'
      );

      return { ok: true as const, transactionId: txnId, paymentId };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }

    res.json({
      transactionId: result.transactionId,
      message: 'Payment verified and receipt generated successfully.',
    });
  } catch (err) {
    console.error('Verify payment error:', err);
    res.status(500).json({ error: 'Payment recording failed.' });
  }
});

apiRouter.get('/payments', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'owner') {
    const rows = db
      .prepare(
        `SELECT p.*, u.name as student_name, s.student_code, rr.billing_month, inv.invoice_number
         FROM payments p
         JOIN students s ON s.id = p.student_id
         JOIN users u ON u.id = s.user_id
         JOIN rent_records rr ON rr.id = p.rent_record_id
         LEFT JOIN invoices inv ON inv.payment_id = p.id
         ORDER BY p.id DESC`
      )
      .all();
    res.json(rows);
    return;
  }

  const rows = db
    .prepare(
      `SELECT p.*, rr.billing_month, inv.invoice_number
       FROM payments p
       JOIN rent_records rr ON rr.id = p.rent_record_id
       LEFT JOIN invoices inv ON inv.payment_id = p.id
       WHERE p.student_id = ?
       ORDER BY p.id DESC`
    )
    .all(user.studentId!);
  res.json(rows);
});

apiRouter.get('/invoices', requireAuth, (req: AuthedRequest, res) => {
  refreshOverdueStatuses();
  const user = req.authUser!;
  if (user.role === 'owner') {
    const rows = db
      .prepare(
        `SELECT inv.*, u.name as student_name, u.email as student_email, u.phone as student_phone,
                s.student_code, p.payment_method, p.payment_mode
         FROM invoices inv
         JOIN students s ON s.id = inv.student_id
         JOIN users u ON u.id = s.user_id
         LEFT JOIN payments p ON p.id = inv.payment_id
         ORDER BY inv.id DESC`
      )
      .all();
    res.json(rows);
    return;
  }

  const rows = db
    .prepare(
      `SELECT inv.*, u.name as student_name, u.email as student_email, u.phone as student_phone,
              s.student_code, p.payment_method, p.payment_mode
       FROM invoices inv
       JOIN students s ON s.id = inv.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN payments p ON p.id = inv.payment_id
       WHERE inv.student_id = ?
       ORDER BY inv.id DESC`
    )
    .all(user.studentId!);
  res.json(rows);
});

// ============================================================
// STAFF, COMPLAINTS & QUERIES
// ============================================================

apiRouter.get('/staff', requireAuth, requireOwner, (_req, res) => {
  const rows = db.prepare('SELECT * FROM staff ORDER BY id ASC').all();
  res.json(rows);
});

const staffSchema = z.object({
  name: z.string().trim().min(2).max(100),
  role: z.string().trim().min(2).max(80),
  department: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(7).max(25),
  email: z.string().trim().max(120).optional().default(''),
  status: z.enum(['Active', 'Inactive']).optional().default('Active'),
});

apiRouter.post('/staff', requireAuth, requireOwner, (req, res) => {
  const parsed = staffSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid staff details.' });
    return;
  }
  const d = parsed.data;
  const info = db
    .prepare('INSERT INTO staff (name, role, department, phone, email, status) VALUES (?, ?, ?, ?, ?, ?)')
    .run(d.name, d.role, d.department, d.phone, d.email, d.status);
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'Staff member added.' });
});

apiRouter.delete('/staff/:id', requireAuth, requireOwner, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid staff ID.' });
    return;
  }
  db.prepare('DELETE FROM staff WHERE id = ?').run(id);
  res.json({ message: 'Staff member removed.' });
});

apiRouter.get('/complaints', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'owner') {
    const rows = db
      .prepare(
        `SELECT c.*, u.name as student_name, u.phone as student_phone, s.student_code,
                st.name as staff_name, st.role as staff_role
         FROM complaints c
         JOIN students s ON s.id = c.student_id
         JOIN users u ON u.id = s.user_id
         LEFT JOIN staff st ON st.id = c.assigned_staff_id
         ORDER BY c.id DESC`
      )
      .all();
    res.json(rows);
    return;
  }

  const rows = db
    .prepare(
      `SELECT c.*, st.name as staff_name, st.role as staff_role
       FROM complaints c
       LEFT JOIN staff st ON st.id = c.assigned_staff_id
       WHERE c.student_id = ?
       ORDER BY c.id DESC`
    )
    .all(user.studentId!);
  res.json(rows);
});

apiRouter.post('/complaints', requireAuth, requireStudent, (req: AuthedRequest, res) => {
  const schema = z.object({
    category: z.enum(['Electricity', 'Water', 'Cleaning', 'Maintenance', 'Wi-Fi', 'Other']),
    subject: z.string().trim().min(3).max(150),
    description: z.string().trim().min(5).max(1000),
    priority: z.enum(['Low', 'Medium', 'High']).optional().default('Medium'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid complaint details.' });
    return;
  }

  const alloc = db
    .prepare(
      `SELECT r.room_number FROM room_allocations ra
       JOIN rooms r ON r.id = ra.room_id
       WHERE ra.student_id = ? AND ra.status = 'Active'`
    )
    .get(req.authUser!.studentId!) as { room_number: string } | undefined;

  const roomNumber = alloc?.room_number || 'Unassigned';

  const info = db
    .prepare(
      `INSERT INTO complaints (student_id, room_number, category, subject, description, priority, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Pending')`
    )
    .run(
      req.authUser!.studentId!,
      roomNumber,
      parsed.data.category,
      parsed.data.subject,
      parsed.data.description,
      parsed.data.priority
    );

  notifyAllOwners(
    `New ${parsed.data.category} Complaint (Room ${roomNumber})`,
    `${req.authUser!.name}: ${parsed.data.subject}`,
    'complaint'
  );

  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'Complaint submitted successfully.' });
});

apiRouter.put('/complaints/:id', requireAuth, requireOwner, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid complaint ID.' });
    return;
  }

  const schema = z.object({
    status: z.enum(['Pending', 'In Progress', 'Resolved']),
    assignedStaffId: z.coerce.number().int().positive().nullable().optional(),
    ownerReply: z.string().trim().max(1000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid complaint update.' });
    return;
  }

  const existing = db
    .prepare(
      `SELECT c.id, c.subject, s.user_id FROM complaints c JOIN students s ON s.id = c.student_id WHERE c.id = ?`
    )
    .get(id) as { id: number; subject: string; user_id: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Complaint not found.' });
    return;
  }

  db.prepare(
    `UPDATE complaints
     SET status = ?, assigned_staff_id = ?, owner_reply = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(parsed.data.status, parsed.data.assignedStaffId ?? null, parsed.data.ownerReply, id);

  notifyUser(
    existing.user_id,
    `Complaint Updated: ${parsed.data.status}`,
    `Your complaint "${existing.subject}" is now ${parsed.data.status}.${parsed.data.ownerReply ? ` Reply: ${parsed.data.ownerReply}` : ''}`,
    'complaint'
  );

  res.json({ message: 'Complaint updated and resident notified.' });
});

apiRouter.get('/queries', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'owner') {
    const rows = db
      .prepare(
        `SELECT q.*, u.name as student_name, u.email as student_email, s.student_code
         FROM queries q
         JOIN students s ON s.id = q.student_id
         JOIN users u ON u.id = s.user_id
         ORDER BY q.id DESC`
      )
      .all();
    res.json(rows);
    return;
  }

  const rows = db
    .prepare('SELECT * FROM queries WHERE student_id = ? ORDER BY id DESC')
    .all(user.studentId!);
  res.json(rows);
});

apiRouter.post('/queries', requireAuth, requireStudent, (req: AuthedRequest, res) => {
  const schema = z.object({
    category: z.enum(['Rent & Billing', 'Room Change', 'Facilities', 'Rules & Policy', 'Guest & Leave', 'Other']),
    subject: z.string().trim().min(3).max(150),
    message: z.string().trim().min(5).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid query.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO queries (student_id, category, subject, message, status)
       VALUES (?, ?, ?, ?, 'Open')`
    )
    .run(req.authUser!.studentId!, parsed.data.category, parsed.data.subject, parsed.data.message);

  notifyAllOwners(
    `New Student Query (${parsed.data.category})`,
    `${req.authUser!.name}: ${parsed.data.subject}`,
    'query'
  );

  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'Query submitted to the hostel office.' });
});

apiRouter.put('/queries/:id', requireAuth, requireOwner, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid query ID.' });
    return;
  }

  const schema = z.object({
    status: z.enum(['Open', 'Answered', 'Closed']),
    ownerReply: z.string().trim().max(1500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reply payload.' });
    return;
  }

  const existing = db
    .prepare(
      `SELECT q.id, q.subject, s.user_id FROM queries q JOIN students s ON s.id = q.student_id WHERE q.id = ?`
    )
    .get(id) as { id: number; subject: string; user_id: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Query not found.' });
    return;
  }

  db.prepare(
    `UPDATE queries SET status = ?, owner_reply = ?, replied_at = datetime('now') WHERE id = ?`
  ).run(parsed.data.status, parsed.data.ownerReply, id);

  notifyUser(
    existing.user_id,
    'Owner Replied to Your Query',
    `Response to "${existing.subject}": ${parsed.data.ownerReply || parsed.data.status}`,
    'query'
  );

  res.json({ message: 'Query response saved.' });
});

// ============================================================
// REPORTS & ANALYTICS (OWNER)
// ============================================================

apiRouter.get('/owner/reports', requireAuth, requireOwner, (req, res) => {
  refreshOverdueStatuses();
  const type = typeof req.query.type === 'string' ? req.query.type : 'monthly_revenue';

  switch (type) {
    case 'monthly_revenue': {
      const rows = db
        .prepare(
          `SELECT rr.billing_month as "Billing Month",
                  COUNT(rr.id) as "Total Invoices",
                  SUM(CASE WHEN rr.status = 'Paid' THEN 1 ELSE 0 END) as "Paid Count",
                  COALESCE(SUM(CASE WHEN rr.status = 'Paid' THEN rr.total_amount ELSE 0 END), 0) as "Collected (INR)",
                  COALESCE(SUM(CASE WHEN rr.status != 'Paid' THEN rr.total_amount ELSE 0 END), 0) as "Pending (INR)",
                  COALESCE(SUM(rr.late_fee), 0) as "Late Fees (INR)"
           FROM rent_records rr
           GROUP BY rr.billing_month
           ORDER BY rr.billing_month DESC`
        )
        .all();
      res.json({ title: 'Monthly Revenue Report', rows });
      return;
    }
    case 'annual_revenue': {
      const rows = db
        .prepare(
          `SELECT substr(rr.billing_month, 1, 4) as "Year",
                  COUNT(rr.id) as "Total Invoices",
                  COALESCE(SUM(rr.total_amount), 0) as "Total Billed (INR)",
                  COALESCE(SUM(CASE WHEN rr.status = 'Paid' THEN rr.total_amount ELSE 0 END), 0) as "Total Collected (INR)",
                  COALESCE(SUM(CASE WHEN rr.status != 'Paid' THEN rr.total_amount ELSE 0 END), 0) as "Outstanding (INR)"
           FROM rent_records rr
           GROUP BY substr(rr.billing_month, 1, 4)
           ORDER BY "Year" DESC`
        )
        .all();
      res.json({ title: 'Annual Revenue Report', rows });
      return;
    }
    case 'occupancy': {
      const rows = db
        .prepare(
          `SELECT r.room_number as "Room No",
                  r.floor_number as "Floor",
                  r.room_type as "Room Type",
                  r.capacity as "Total Beds",
                  SUM(CASE WHEN b.status = 'Occupied' THEN 1 ELSE 0 END) as "Occupied Beds",
                  SUM(CASE WHEN b.status = 'Vacant' THEN 1 ELSE 0 END) as "Vacant Beds",
                  r.monthly_rent as "Rent (INR)",
                  r.status as "Room Status"
           FROM rooms r
           LEFT JOIN beds b ON b.room_id = r.id
           GROUP BY r.id
           ORDER BY r.floor_number ASC, r.room_number ASC`
        )
        .all();
      res.json({ title: 'Room Occupancy Report', rows });
      return;
    }
    case 'vacant_beds': {
      const rows = db
        .prepare(
          `SELECT b.bed_number as "Bed No",
                  r.room_number as "Room No",
                  r.floor_number as "Floor",
                  r.room_type as "Room Type",
                  r.monthly_rent as "Monthly Rent (INR)",
                  b.status as "Status"
           FROM beds b
           JOIN rooms r ON r.id = b.room_id
           WHERE b.status = 'Vacant'
           ORDER BY r.floor_number ASC, b.bed_number ASC`
        )
        .all();
      res.json({ title: 'Vacant Bed Report', rows });
      return;
    }
    case 'student_payments': {
      const rows = db
        .prepare(
          `SELECT p.transaction_id as "Transaction ID",
                  inv.invoice_number as "Invoice No",
                  u.name as "Student Name",
                  s.student_code as "Student ID",
                  rr.billing_month as "Billing Month",
                  p.amount as "Amount (INR)",
                  p.payment_method as "Method",
                  p.payment_mode as "Mode",
                  p.paid_at as "Paid Date"
           FROM payments p
           JOIN students s ON s.id = p.student_id
           JOIN users u ON u.id = s.user_id
           JOIN rent_records rr ON rr.id = p.rent_record_id
           LEFT JOIN invoices inv ON inv.payment_id = p.id
           ORDER BY p.id DESC`
        )
        .all();
      res.json({ title: 'Student Payment Report', rows });
      return;
    }
    case 'pending_rent': {
      const rows = db
        .prepare(
          `SELECT inv.invoice_number as "Invoice No",
                  u.name as "Student Name",
                  u.phone as "Phone",
                  inv.room_number as "Room",
                  inv.bed_number as "Bed",
                  rr.billing_month as "Month",
                  rr.base_rent as "Base Rent (INR)",
                  rr.late_fee as "Late Fee (INR)",
                  rr.total_amount as "Total Due (INR)",
                  rr.due_date as "Due Date",
                  rr.status as "Status"
           FROM rent_records rr
           JOIN students s ON s.id = rr.student_id
           JOIN users u ON u.id = s.user_id
           LEFT JOIN invoices inv ON inv.rent_record_id = rr.id
           WHERE rr.status IN ('Pending', 'Overdue')
           ORDER BY rr.due_date ASC`
        )
        .all();
      res.json({ title: 'Pending & Overdue Rent Report', rows });
      return;
    }
    case 'complaints': {
      const rows = db
        .prepare(
          `SELECT c.id as "Ticket #",
                  u.name as "Student",
                  c.room_number as "Room",
                  c.category as "Category",
                  c.subject as "Subject",
                  c.priority as "Priority",
                  c.status as "Status",
                  COALESCE(st.name, 'Unassigned') as "Assigned Staff",
                  c.created_at as "Submitted At"
           FROM complaints c
           JOIN students s ON s.id = c.student_id
           JOIN users u ON u.id = s.user_id
           LEFT JOIN staff st ON st.id = c.assigned_staff_id
           ORDER BY c.id DESC`
        )
        .all();
      res.json({ title: 'Complaints Report', rows });
      return;
    }
    default:
      res.status(400).json({ error: 'Unknown report type.' });
  }
});

// ============================================================
// STUDENT PORTAL DASHBOARD & BED BOOKING REQUEST
// ============================================================

apiRouter.get('/student/dashboard', requireAuth, requireStudent, (req: AuthedRequest, res) => {
  refreshOverdueStatuses();
  const studentId = req.authUser!.studentId!;

  const profile = db
    .prepare(
      `SELECT s.*, u.name, u.email, u.phone,
              r.room_number, r.room_type, r.floor_number, r.facilities,
              b.bed_number, ra.monthly_rent as allocated_rent, ra.allocated_at
       FROM students s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN room_allocations ra ON ra.student_id = s.id AND ra.status = 'Active'
       LEFT JOIN rooms r ON r.id = ra.room_id
       LEFT JOIN beds b ON b.id = ra.bed_id
       WHERE s.id = ?`
    )
    .get(studentId);

  const nextDue = db
    .prepare(
      `SELECT * FROM rent_records
       WHERE student_id = ? AND status IN ('Pending', 'Overdue')
       ORDER BY due_date ASC LIMIT 1`
    )
    .get(studentId);

  const pendingSummary = db
    .prepare(
      `SELECT COUNT(*) as pendingCount, COALESCE(SUM(total_amount), 0) as pendingTotal
       FROM rent_records WHERE student_id = ? AND status IN ('Pending', 'Overdue')`
    )
    .get(studentId) as { pendingCount: number; pendingTotal: number };

  const recentInvoices = db
    .prepare(
      `SELECT inv.*, u.name as student_name, u.email as student_email, u.phone as student_phone,
              s.student_code, p.payment_method
       FROM invoices inv
       JOIN students s ON s.id = inv.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN payments p ON p.id = inv.payment_id
       WHERE inv.student_id = ?
       ORDER BY inv.id DESC LIMIT 5`
    )
    .all(studentId);

  const complaints = db
    .prepare(
      `SELECT c.*, st.name as staff_name
       FROM complaints c
       LEFT JOIN staff st ON st.id = c.assigned_staff_id
       WHERE c.student_id = ?
       ORDER BY c.id DESC LIMIT 5`
    )
    .all(studentId);

  const bookingRequests = db
    .prepare(
      `SELECT ra.id, ra.status, ra.monthly_rent, ra.created_at, r.room_number, r.room_type, b.bed_number
       FROM room_allocations ra
       JOIN rooms r ON r.id = ra.room_id
       JOIN beds b ON b.id = ra.bed_id
       WHERE ra.student_id = ? AND ra.status = 'Requested'
       ORDER BY ra.id DESC`
    )
    .all(studentId);

  const notifications = db
    .prepare(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 10`
    )
    .all(req.authUser!.id);

  res.json({
    profile,
    nextDue,
    pendingSummary,
    recentInvoices,
    complaints,
    bookingRequests,
    notifications,
  });
});

apiRouter.post('/student/book-bed', requireAuth, requireStudent, (req: AuthedRequest, res) => {
  const schema = z.object({
    bedId: z.coerce.number().int().positive(),
    notes: z.string().trim().max(250).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a valid vacant bed.' });
    return;
  }

  const studentId = req.authUser!.studentId!;
  const result = runInTransaction(() => {
    const bed = db
      .prepare(
        `SELECT b.id, b.room_id, b.bed_number, b.status, r.room_number, r.monthly_rent, r.status as room_status
         FROM beds b JOIN rooms r ON r.id = b.room_id WHERE b.id = ?`
      )
      .get(parsed.data.bedId) as
      | {
          id: number;
          room_id: number;
          bed_number: string;
          status: string;
          room_number: string;
          monthly_rent: number;
          room_status: string;
        }
      | undefined;

    if (!bed) return { error: 'Bed not found.', code: 404 as const };
    if (bed.status !== 'Vacant' || bed.room_status === 'Maintenance') {
      return { error: `Bed ${bed.bed_number} is already occupied or unavailable.`, code: 409 as const };
    }

    const existingReq = db
      .prepare(
        `SELECT id FROM room_allocations WHERE student_id = ? AND bed_id = ? AND status = 'Requested'`
      )
      .get(studentId, bed.id);
    if (existingReq) {
      return { error: 'You already have a pending request for this bed.', code: 409 as const };
    }

    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO room_allocations (student_id, room_id, bed_id, allocated_at, monthly_rent, status, notes)
       VALUES (?, ?, ?, ?, ?, 'Requested', ?)`
    ).run(studentId, bed.room_id, bed.id, today, bed.monthly_rent, parsed.data.notes);

    notifyAllOwners(
      'New Bed Allocation Request',
      `${req.authUser!.name} requested Room ${bed.room_number}, Bed ${bed.bed_number}. Review under Bed Management.`,
      'allocation'
    );

    return {
      ok: true as const,
      message: `Allocation request for Room ${bed.room_number}, Bed ${bed.bed_number} submitted for Owner approval.`,
    };
  });

  if ('error' in result) {
    res.status(result.code ?? 400).json({ error: result.error });
    return;
  }
  res.status(201).json({ message: result.message });
});
