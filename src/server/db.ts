import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';

function resolveDbPath(): string {
  if (process.env.SQLITE_DB_PATH && process.env.SQLITE_DB_PATH.trim().length > 0) {
    const customPath = path.resolve(process.env.SQLITE_DB_PATH.trim());
    fs.mkdirSync(path.dirname(customPath), { recursive: true });
    return customPath;
  }

  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const dataDir = isVercel
    ? path.join(os.tmpdir(), 'dormdesk')
    : path.resolve(process.cwd(), 'data');

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'hostel.db');
}

const dbPath = resolveDbPath();
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA foreign_keys = ON;');
try {
  db.exec('PRAGMA journal_mode = WAL;');
} catch {
  // Fallback to default journal mode if WAL is unsupported in serverless temp FS
}

export const ROOM_CAPACITY_MAP: Record<string, number> = {
  'Single Seater': 1,
  'Double Seater': 2,
  'Triple Seater': 3,
  'Four Seater': 4,
};

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

let dbInitialized = false;

export function initializeDatabase(): void {
  if (dbInitialized) return;
  dbInitialized = true;

  db.exec(`
    -- 1. Users
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL CHECK(role IN ('owner', 'student')),
      phone TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'pending', 'inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 2. Students
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      student_code TEXT NOT NULL UNIQUE,
      guardian_name TEXT DEFAULT '',
      guardian_phone TEXT DEFAULT '',
      college_or_work TEXT DEFAULT '',
      address TEXT DEFAULT '',
      id_proof_type TEXT DEFAULT 'Aadhaar Card',
      id_proof_number TEXT DEFAULT '',
      joining_date TEXT NOT NULL,
      monthly_rent_override REAL,
      approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending', 'approved', 'rejected')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 3. Rooms
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_number TEXT NOT NULL UNIQUE,
      room_type TEXT NOT NULL CHECK(room_type IN ('Single Seater', 'Double Seater', 'Triple Seater', 'Four Seater')),
      capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 4),
      floor_number INTEGER NOT NULL DEFAULT 1,
      monthly_rent REAL NOT NULL CHECK(monthly_rent >= 0),
      facilities TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'Available' CHECK(status IN ('Available', 'Occupied', 'Maintenance')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 4. Beds
    CREATE TABLE IF NOT EXISTS beds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      bed_number TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'Vacant' CHECK(status IN ('Vacant', 'Occupied', 'Maintenance')),
      current_student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 5. Room Allocations
    CREATE TABLE IF NOT EXISTS room_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      bed_id INTEGER NOT NULL REFERENCES beds(id) ON DELETE CASCADE,
      allocated_at TEXT NOT NULL,
      vacated_at TEXT,
      monthly_rent REAL NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Active', 'Vacated', 'Requested', 'Rejected')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_bed_allocation
      ON room_allocations(bed_id) WHERE status = 'Active';

    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_student_allocation
      ON room_allocations(student_id) WHERE status = 'Active';

    -- 6. Rent Records
    CREATE TABLE IF NOT EXISTS rent_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      allocation_id INTEGER REFERENCES room_allocations(id) ON DELETE SET NULL,
      billing_month TEXT NOT NULL,
      base_rent REAL NOT NULL,
      late_fee REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Paid', 'Pending', 'Overdue')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, billing_month)
    );

    -- 7. Payments
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rent_record_id INTEGER NOT NULL REFERENCES rent_records(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL,
      payment_mode TEXT NOT NULL CHECK(payment_mode IN ('Online', 'Offline')),
      gateway_order_id TEXT,
      gateway_payment_id TEXT,
      transaction_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'Verified' CHECK(status IN ('Verified', 'Pending', 'Failed')),
      paid_at TEXT NOT NULL DEFAULT (datetime('now')),
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT DEFAULT ''
    );

    -- 8. Invoices
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      rent_record_id INTEGER NOT NULL UNIQUE REFERENCES rent_records(id) ON DELETE CASCADE,
      payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      room_number TEXT NOT NULL,
      bed_number TEXT NOT NULL,
      billing_month TEXT NOT NULL,
      rent_amount REAL NOT NULL,
      late_fee REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      due_date TEXT NOT NULL,
      invoice_date TEXT NOT NULL,
      payment_date TEXT,
      transaction_id TEXT,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Paid', 'Pending', 'Overdue'))
    );

    -- 9. Staff
    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      department TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 10. Complaints
    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      room_number TEXT DEFAULT '',
      category TEXT NOT NULL CHECK(category IN ('Electricity', 'Water', 'Cleaning', 'Maintenance', 'Wi-Fi', 'Other')),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High')),
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'In Progress', 'Resolved')),
      assigned_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      owner_reply TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 11. Queries
    CREATE TABLE IF NOT EXISTS queries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('Rent & Billing', 'Room Change', 'Facilities', 'Rules & Policy', 'Guest & Leave', 'Other')),
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'Answered', 'Closed')),
      owner_reply TEXT DEFAULT '',
      replied_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 12. Notifications
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'system' CHECK(type IN ('payment', 'allocation', 'complaint', 'query', 'system')),
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Supporting tables for Invitation Codes & Forgot Password workflow
    CREATE TABLE IF NOT EXISTS invitations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      label TEXT DEFAULT '',
      used_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      is_used INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reset_code_hash TEXT,
      status TEXT NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested', 'Code Issued', 'Completed')),
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  syncEnvOwnerAccount();
  seedInitialHostelData();
  refreshOverdueStatuses();
}

function syncEnvOwnerAccount(): void {
  const envEmail = process.env.OWNER_ADMIN_EMAIL?.trim().toLowerCase();
  const envPass = process.env.OWNER_ADMIN_PASSWORD;
  if (!envEmail || !envPass) return;

  const existing = db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('owner') as
    | { id: number }
    | undefined;
  const hashed = hashPassword(envPass);

  if (existing) {
    db.prepare('UPDATE users SET email = ?, password_hash = ?, status = ? WHERE id = ?').run(
      envEmail,
      hashed,
      'active',
      existing.id
    );
  } else {
    db.prepare(
      'INSERT INTO users (name, email, password_hash, role, phone, status) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('Hostel Administrator', envEmail, hashed, 'owner', '+91 98200 11223', 'active');
  }
}

export function recalculateRoomStatus(roomId: number): void {
  const room = db.prepare('SELECT id, status FROM rooms WHERE id = ?').get(roomId) as
    | { id: number; status: string }
    | undefined;
  if (!room || room.status === 'Maintenance') return;

  const counts = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN status = 'Occupied' THEN 1 ELSE 0 END) as occupied
       FROM beds WHERE room_id = ?`
    )
    .get(roomId) as { total: number; occupied: number };

  const newStatus = counts.total > 0 && counts.occupied >= counts.total ? 'Occupied' : 'Available';
  if (newStatus !== room.status) {
    db.prepare('UPDATE rooms SET status = ? WHERE id = ?').run(newStatus, roomId);
  }
}

export function generateUniqueInvoiceNumber(billingMonth: string): string {
  const ym = billingMonth.replace(/[^0-9]/g, '').slice(0, 6) || '202611';
  const row = db
    .prepare('SELECT COUNT(*) as cnt FROM invoices WHERE invoice_number LIKE ?')
    .get(`INV-${ym}-%`) as { cnt: number };
  let seq = (row?.cnt || 0) + 1;
  while (true) {
    const candidate = `INV-${ym}-${String(seq).padStart(4, '0')}`;
    const exists = db.prepare('SELECT id FROM invoices WHERE invoice_number = ?').get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
}

export function refreshOverdueStatuses(): void {
  const today = new Date().toISOString().slice(0, 10);
  db.prepare(
    `UPDATE rent_records SET status = 'Overdue' WHERE status = 'Pending' AND due_date < ?`
  ).run(today);
  db.prepare(
    `UPDATE invoices SET status = 'Overdue' WHERE status = 'Pending' AND due_date < ?`
  ).run(today);
}

export function notifyAllOwners(
  title: string,
  message: string,
  type: 'payment' | 'allocation' | 'complaint' | 'query' | 'system'
): void {
  const owners = db.prepare("SELECT id FROM users WHERE role = 'owner' AND status = 'active'").all() as {
    id: number;
  }[];
  const stmt = db.prepare(
    'INSERT INTO notifications (user_id, title, message, type) VALUES (?, ?, ?, ?)'
  );
  for (const owner of owners) {
    stmt.run(owner.id, title, message, type);
  }
}

export function notifyUser(
  userId: number,
  title: string,
  message: string,
  type: 'payment' | 'allocation' | 'complaint' | 'query' | 'system'
): void {
  db.prepare('INSERT INTO notifications (user_id, title, message, type) VALUES (?, ?, ?, ?)').run(
    userId,
    title,
    message,
    type
  );
}

function seedInitialHostelData(): void {
  const existingRooms = db.prepare('SELECT COUNT(*) as cnt FROM rooms').get() as { cnt: number };
  if (existingRooms.cnt > 0) return;

  runInTransaction(() => {
    // Seed Staff
    const staffSeed = [
      ['Rajesh Kulkarni', 'Senior Electrician', 'Electrical', '+91 98111 44510', 'rajesh.staff@dormdesk.local'],
      ['Suresh Verma', 'Plumbing Technician', 'Water & Plumbing', '+91 98111 44511', 'suresh.staff@dormdesk.local'],
      ['Meena Devi', 'Housekeeping Supervisor', 'Housekeeping', '+91 98111 44512', 'meena.staff@dormdesk.local'],
      ['Arjun Nair', 'Network & Wi-Fi Admin', 'IT & Network', '+91 98111 44513', 'arjun.staff@dormdesk.local'],
      ['Prakash Yadav', 'Facility Maintenance', 'General Maintenance', '+91 98111 44514', 'prakash.staff@dormdesk.local'],
    ];
    const insertStaff = db.prepare(
      'INSERT INTO staff (name, role, department, phone, email, status) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const staffIds: number[] = [];
    for (const s of staffSeed) {
      const r = insertStaff.run(s[0], s[1], s[2], s[3], s[4], 'Active');
      staffIds.push(Number(r.lastInsertRowid));
    }

    // Seed Rooms & Auto-generate Beds
    const roomsSeed: Array<{
      roomNumber: string;
      roomType: string;
      floor: number;
      rent: number;
      facilities: string[];
      status: string;
    }> = [
      { roomNumber: '101', roomType: 'Single Seater', floor: 1, rent: 12500, facilities: ['AC', 'Attached Bath', 'Study Desk', 'High-Speed Wi-Fi', 'Wardrobe'], status: 'Available' },
      { roomNumber: '102', roomType: 'Single Seater', floor: 1, rent: 12000, facilities: ['AC', 'Attached Bath', 'Study Desk', 'High-Speed Wi-Fi', 'Balcony'], status: 'Available' },
      { roomNumber: '103', roomType: 'Double Seater', floor: 1, rent: 8500, facilities: ['AC', 'Attached Bath', 'Study Desk', 'High-Speed Wi-Fi', 'Wardrobe'], status: 'Available' },
      { roomNumber: '201', roomType: 'Double Seater', floor: 2, rent: 8000, facilities: ['Air Cooler', 'Attached Bath', 'Study Desk', 'High-Speed Wi-Fi', 'Geyser'], status: 'Available' },
      { roomNumber: '202', roomType: 'Triple Seater', floor: 2, rent: 6500, facilities: ['Ceiling Fan', 'Shared Bath', 'Study Desk', 'High-Speed Wi-Fi', 'Locker'], status: 'Available' },
      { roomNumber: '203', roomType: 'Triple Seater', floor: 2, rent: 6800, facilities: ['AC', 'Shared Bath', 'Study Desk', 'High-Speed Wi-Fi', 'Locker'], status: 'Available' },
      { roomNumber: '301', roomType: 'Four Seater', floor: 3, rent: 5200, facilities: ['Ceiling Fan', 'Shared Bath', 'Study Table', 'High-Speed Wi-Fi', 'Water Purifier'], status: 'Available' },
      { roomNumber: '302', roomType: 'Four Seater', floor: 3, rent: 5200, facilities: ['Ceiling Fan', 'Shared Bath', 'Study Table', 'High-Speed Wi-Fi', 'Laundry Access'], status: 'Maintenance' },
    ];

    const insertRoom = db.prepare(
      'INSERT INTO rooms (room_number, room_type, capacity, floor_number, monthly_rent, facilities, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertBed = db.prepare(
      'INSERT INTO beds (room_id, bed_number, status) VALUES (?, ?, ?)'
    );

    const roomBedMap: Record<string, { roomId: number; rent: number; beds: { id: number; bedNumber: string }[] }> = {};

    for (const r of roomsSeed) {
      const cap = ROOM_CAPACITY_MAP[r.roomType] || 1;
      const roomRes = insertRoom.run(
        r.roomNumber,
        r.roomType,
        cap,
        r.floor,
        r.rent,
        JSON.stringify(r.facilities),
        r.status
      );
      const roomId = Number(roomRes.lastInsertRowid);
      const bedList: { id: number; bedNumber: string }[] = [];
      const letters = ['A', 'B', 'C', 'D'];
      for (let i = 0; i < cap; i++) {
        const bedNum = `${r.roomNumber}-${letters[i]}`;
        const bedStatus = r.status === 'Maintenance' ? 'Maintenance' : 'Vacant';
        const bRes = insertBed.run(roomId, bedNum, bedStatus);
        bedList.push({ id: Number(bRes.lastInsertRowid), bedNumber: bedNum });
      }
      roomBedMap[r.roomNumber] = { roomId, rent: r.rent, beds: bedList };
    }

    // Seed Sample Residents (password_hash NULL until activated/invited by owner — zero hardcoded passwords)
    const studentsSeed = [
      {
        name: 'Aarav Sharma',
        email: 'aarav.sharma@university.edu',
        phone: '+91 98765 10201',
        code: 'STU-2026-001',
        guardianName: 'Vikram Sharma',
        guardianPhone: '+91 98765 00101',
        college: 'B.Tech Computer Science, NIT',
        address: 'Jaipur, Rajasthan',
        idNum: 'XXXX-XXXX-4821',
        joining: '2026-06-01',
        room: '101',
        bedIdx: 0,
      },
      {
        name: 'Priya Menon',
        email: 'priya.menon@university.edu',
        phone: '+91 98765 10202',
        code: 'STU-2026-002',
        guardianName: 'Suresh Menon',
        guardianPhone: '+91 98765 00102',
        college: 'MBA Finance, Symbiosis',
        address: 'Kochi, Kerala',
        idNum: 'XXXX-XXXX-9104',
        joining: '2026-06-05',
        room: '103',
        bedIdx: 0,
      },
      {
        name: 'Rohan Deshmukh',
        email: 'rohan.deshmukh@university.edu',
        phone: '+91 98765 10203',
        code: 'STU-2026-003',
        guardianName: 'Anil Deshmukh',
        guardianPhone: '+91 98765 00103',
        college: 'B.Arch Architecture, COEP',
        address: 'Pune, Maharashtra',
        idNum: 'XXXX-XXXX-3319',
        joining: '2026-07-01',
        room: '103',
        bedIdx: 1,
      },
      {
        name: 'Sneha Iyer',
        email: 'sneha.iyer@university.edu',
        phone: '+91 98765 10204',
        code: 'STU-2026-004',
        guardianName: 'Ramesh Iyer',
        guardianPhone: '+91 98765 00104',
        college: 'M.Sc Data Science, IIIT',
        address: 'Chennai, Tamil Nadu',
        idNum: 'XXXX-XXXX-7742',
        joining: '2026-07-10',
        room: '201',
        bedIdx: 0,
      },
      {
        name: 'Kabir Verma',
        email: 'kabir.verma@university.edu',
        phone: '+91 98765 10205',
        code: 'STU-2026-005',
        guardianName: 'Manoj Verma',
        guardianPhone: '+91 98765 00105',
        college: 'B.Tech Mechanical, VIT',
        address: 'Lucknow, Uttar Pradesh',
        idNum: 'XXXX-XXXX-5518',
        joining: '2026-08-01',
        room: '202',
        bedIdx: 0,
      },
      {
        name: 'Ananya Gupta',
        email: 'ananya.gupta@university.edu',
        phone: '+91 98765 10206',
        code: 'STU-2026-006',
        guardianName: 'Deepak Gupta',
        guardianPhone: '+91 98765 00106',
        college: 'B.Des Product Design, NID',
        address: 'Indore, Madhya Pradesh',
        idNum: 'XXXX-XXXX-6620',
        joining: '2026-08-15',
        room: '202',
        bedIdx: 1,
      },
      {
        name: 'Dev Patel',
        email: 'dev.patel@university.edu',
        phone: '+91 98765 10207',
        code: 'STU-2026-007',
        guardianName: 'Kiran Patel',
        guardianPhone: '+91 98765 00107',
        college: 'B.Tech Electronics, DAIICT',
        address: 'Ahmedabad, Gujarat',
        idNum: 'XXXX-XXXX-2093',
        joining: '2026-09-01',
        room: '301',
        bedIdx: 0,
      },
    ];

    const insertUser = db.prepare(
      'INSERT INTO users (name, email, password_hash, role, phone, status) VALUES (?, ?, NULL, ?, ?, ?)'
    );
    const insertStudent = db.prepare(
      `INSERT INTO students (user_id, student_code, guardian_name, guardian_phone, college_or_work, address, id_proof_number, joining_date, approval_status, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', 1)`
    );
    const insertAlloc = db.prepare(
      `INSERT INTO room_allocations (student_id, room_id, bed_id, allocated_at, monthly_rent, status, notes)
       VALUES (?, ?, ?, ?, ?, 'Active', 'Initial allocation')`
    );
    const updateBed = db.prepare(
      `UPDATE beds SET status = 'Occupied', current_student_id = ? WHERE id = ?`
    );

    const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
    const insertRent = db.prepare(
      `INSERT INTO rent_records (student_id, allocation_id, billing_month, base_rent, late_fee, total_amount, due_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertPayment = db.prepare(
      `INSERT INTO payments (rent_record_id, student_id, amount, payment_method, payment_mode, gateway_order_id, gateway_payment_id, transaction_id, status, paid_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Verified', ?, ?)`
    );
    const insertInvoice = db.prepare(
      `INSERT INTO invoices (invoice_number, rent_record_id, payment_id, student_id, room_number, bed_number, billing_month, rent_amount, late_fee, total_amount, due_date, invoice_date, payment_date, transaction_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const createdStudentIds: number[] = [];
    let txnCounter = 1001;

    for (let idx = 0; idx < studentsSeed.length; idx++) {
      const st = studentsSeed[idx];
      const uRes = insertUser.run(st.name, st.email, 'student', st.phone, 'active');
      const userId = Number(uRes.lastInsertRowid);
      const sRes = insertStudent.run(
        userId,
        st.code,
        st.guardianName,
        st.guardianPhone,
        st.college,
        st.address,
        st.idNum,
        st.joining
      );
      const studentId = Number(sRes.lastInsertRowid);
      createdStudentIds.push(studentId);

      const rm = roomBedMap[st.room];
      const bed = rm.beds[st.bedIdx];
      const allocRes = insertAlloc.run(studentId, rm.roomId, bed.id, st.joining, rm.rent);
      const allocId = Number(allocRes.lastInsertRowid);
      updateBed.run(studentId, bed.id);
      recalculateRoomStatus(rm.roomId);

      // Generate historical rent records from joining month through 2026-11
      const joinYm = st.joining.slice(0, 7);
      for (const m of months) {
        if (m < joinYm) continue;
        const dueDate = `${m}-05`;
        const invDate = `${m}-01`;
        const isCurrentMonth = m === '2026-11';
        let status: 'Paid' | 'Pending' | 'Overdue' = 'Paid';
        let lateFee = 0;

        if (isCurrentMonth && idx === 4) {
          status = 'Overdue';
          lateFee = 500;
        } else if (isCurrentMonth && (idx === 5 || idx === 6)) {
          status = 'Pending';
        }

        const totalAmount = rm.rent + lateFee;
        const rRes = insertRent.run(
          studentId,
          allocId,
          m,
          rm.rent,
          lateFee,
          totalAmount,
          isCurrentMonth && status === 'Pending' ? '2026-12-05' : dueDate,
          status
        );
        const rentId = Number(rRes.lastInsertRowid);
        const invNum = generateUniqueInvoiceNumber(m);

        let paymentId: number | null = null;
        let txnId: string | null = null;
        let paidAt: string | null = null;

        if (status === 'Paid') {
          txnId = `TXN-${m.replace('-', '')}-${txnCounter++}`;
          paidAt = `${m}-03 11:20:00`;
          const isOnline = idx % 2 === 0;
          const pRes = insertPayment.run(
            rentId,
            studentId,
            totalAmount,
            isOnline ? 'Razorpay UPI' : 'Bank Transfer',
            isOnline ? 'Online' : 'Offline',
            isOnline ? `order_seed_${txnCounter}` : null,
            isOnline ? `pay_seed_${txnCounter}` : null,
            txnId,
            paidAt,
            'Monthly rent settlement'
          );
          paymentId = Number(pRes.lastInsertRowid);
        }

        insertInvoice.run(
          invNum,
          rentId,
          paymentId,
          studentId,
          st.room,
          bed.bedNumber,
          m,
          rm.rent,
          lateFee,
          totalAmount,
          isCurrentMonth && status === 'Pending' ? '2026-12-05' : dueDate,
          invDate,
          paidAt,
          txnId,
          status
        );
      }
    }

    // Seed Complaints
    const insertComplaint = db.prepare(
      `INSERT INTO complaints (student_id, room_number, category, subject, description, priority, status, assigned_staff_id, owner_reply)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertComplaint.run(
      createdStudentIds[0],
      '101',
      'Wi-Fi',
      'Intermittent Wi-Fi signal near study desk',
      'The 5GHz hostel Wi-Fi drops frequently during evening video lectures on the 1st floor east wing.',
      'High',
      'In Progress',
      staffIds[3],
      'Assigned to Arjun Nair. Access point repeater replacement scheduled for 4 PM today.'
    );
    insertComplaint.run(
      createdStudentIds[1],
      '103',
      'Water',
      'Geyser taking too long to heat',
      'Bathroom water heater in Room 103 takes over 25 minutes to reach warm temperature.',
      'Medium',
      'Pending',
      staffIds[1],
      ''
    );
    insertComplaint.run(
      createdStudentIds[4],
      '202',
      'Electricity',
      'Study lamp socket loose on Bed A',
      'The wall power socket beside bed 202-A sparks slightly when plugging in a laptop charger.',
      'High',
      'Resolved',
      staffIds[0],
      'Socket module replaced and tested by Rajesh Kulkarni.'
    );

    // Seed Queries
    const insertQuery = db.prepare(
      `INSERT INTO queries (student_id, category, subject, message, status, owner_reply, replied_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertQuery.run(
      createdStudentIds[2],
      'Room Change',
      'Request to shift to Single Seater next semester',
      'Hello Sir, I would like to know if Room 102 Single Seater will remain available for December allocation.',
      'Answered',
      'Room 102 is currently vacant. You can submit a bed allocation request directly from your Room Availability tab.',
      '2026-11-24 14:30:00'
    );
    insertQuery.run(
      createdStudentIds[3],
      'Guest & Leave',
      'Parent visit approval for weekend',
      'My parents are visiting on Saturday morning from 10 AM to 4 PM. Please confirm visitor pass procedure.',
      'Open',
      '',
      null
    );
  });
}
