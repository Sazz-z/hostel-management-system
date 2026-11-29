import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BedDouble,
  Check,
  Edit2,
  Plus,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { AllocationRequestItem, BedDetail, RoomItem, StudentRecord } from '../../lib/types';
import { formatCurrency } from '../../lib/types';

interface OwnerRoomsBedsProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

const ROOM_TYPES = ['Single Seater', 'Double Seater', 'Triple Seater', 'Four Seater'] as const;
const COMMON_FACILITIES = [
  'AC',
  'Air Cooler',
  'Ceiling Fan',
  'Attached Bath',
  'Shared Bath',
  'Study Desk',
  'High-Speed Wi-Fi',
  'Wardrobe',
  'Balcony',
  'Geyser',
  'Locker',
  'Water Purifier',
];

export function OwnerRoomsBeds({ showToast }: OwnerRoomsBedsProps) {
  const [subTab, setSubTab] = useState<'rooms' | 'beds' | 'requests'>('rooms');
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [beds, setBeds] = useState<BedDetail[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [requests, setRequests] = useState<AllocationRequestItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [bedFilter, setBedFilter] = useState<'All' | 'Vacant' | 'Occupied' | 'Maintenance'>('All');

  // Room Modal
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomItem | null>(null);
  const [roomNumber, setRoomNumber] = useState('');
  const [roomType, setRoomType] = useState<RoomItem['room_type']>('Double Seater');
  const [floorNumber, setFloorNumber] = useState(1);
  const [monthlyRent, setMonthlyRent] = useState(8000);
  const [roomStatus, setRoomStatus] = useState<RoomItem['status']>('Available');
  const [facilities, setFacilities] = useState<string[]>(['Study Desk', 'High-Speed Wi-Fi', 'Wardrobe']);
  const [customFacility, setCustomFacility] = useState('');
  const [saving, setSaving] = useState(false);

  // Allocate / Change Bed Modal
  const [allocModalOpen, setAllocModalOpen] = useState(false);
  const [allocMode, setAllocMode] = useState<'allocate' | 'change'>('allocate');
  const [selectedBedId, setSelectedBedId] = useState<number | ''>('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | ''>('');
  const [allocRent, setAllocRent] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [rData, bData, sData, reqData] = await Promise.all([
        apiFetch<RoomItem[]>('/api/rooms'),
        apiFetch<BedDetail[]>('/api/beds'),
        apiFetch<StudentRecord[]>('/api/students'),
        apiFetch<AllocationRequestItem[]>('/api/allocations/requests'),
      ]);
      setRooms(rData);
      setBeds(bData);
      setStudents(sData);
      setRequests(reqData);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load rooms & beds.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openAddRoom() {
    setEditingRoom(null);
    setRoomNumber('');
    setRoomType('Double Seater');
    setFloorNumber(1);
    setMonthlyRent(8000);
    setRoomStatus('Available');
    setFacilities(['Study Desk', 'High-Speed Wi-Fi', 'Wardrobe']);
    setCustomFacility('');
    setRoomModalOpen(true);
  }

  function openEditRoom(r: RoomItem) {
    setEditingRoom(r);
    setRoomNumber(r.room_number);
    setRoomType(r.room_type);
    setFloorNumber(r.floor_number);
    setMonthlyRent(r.monthly_rent);
    setRoomStatus(r.status);
    setFacilities(r.facilities || []);
    setCustomFacility('');
    setRoomModalOpen(true);
  }

  function toggleFacility(fac: string) {
    setFacilities((prev) =>
      prev.includes(fac) ? prev.filter((f) => f !== fac) : [...prev, fac]
    );
  }

  function addCustomFacility() {
    const trimmed = customFacility.trim();
    if (!trimmed) return;
    if (!facilities.includes(trimmed)) {
      setFacilities((prev) => [...prev, trimmed]);
    }
    setCustomFacility('');
  }

  async function handleSaveRoom(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        roomNumber,
        roomType,
        floorNumber: Number(floorNumber),
        monthlyRent: Number(monthlyRent),
        facilities,
        status: roomStatus,
      };
      if (editingRoom) {
        const res = await apiFetch<{ message: string }>(`/api/rooms/${editingRoom.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('success', res.message);
      } else {
        const res = await apiFetch<{ message: string }>('/api/rooms', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('success', res.message);
      }
      setRoomModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save room.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteRoom(room: RoomItem) {
    try {
      const res = await apiFetch<{ message: string }>(`/api/rooms/${room.id}`, {
        method: 'DELETE',
      });
      showToast('success', res.message);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not delete room.');
    }
  }

  function openAllocateModal(bedId?: number) {
    setAllocMode('allocate');
    setSelectedBedId(bedId || '');
    setSelectedStudentId('');
    const matched = beds.find((b) => b.id === bedId);
    setAllocRent(matched ? String(matched.monthly_rent) : '');
    setAllocModalOpen(true);
  }

  function openChangeBedModal(studentId: number) {
    setAllocMode('change');
    setSelectedStudentId(studentId);
    setSelectedBedId('');
    setAllocRent('');
    setAllocModalOpen(true);
  }

  async function handleSubmitAllocation(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStudentId || !selectedBedId) {
      showToast('error', 'Select both a student and a vacant bed.');
      return;
    }
    setSaving(true);
    try {
      if (allocMode === 'allocate') {
        const res = await apiFetch<{ message: string }>('/api/beds/allocate', {
          method: 'POST',
          body: JSON.stringify({
            studentId: Number(selectedStudentId),
            bedId: Number(selectedBedId),
            monthlyRent: allocRent ? Number(allocRent) : undefined,
          }),
        });
        showToast('success', res.message);
      } else {
        const res = await apiFetch<{ message: string }>('/api/beds/change', {
          method: 'POST',
          body: JSON.stringify({
            studentId: Number(selectedStudentId),
            newBedId: Number(selectedBedId),
            monthlyRent: allocRent ? Number(allocRent) : undefined,
          }),
        });
        showToast('success', res.message);
      }
      setAllocModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Allocation failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleVacateBed(bedId: number) {
    try {
      const res = await apiFetch<{ message: string }>('/api/beds/vacate', {
        method: 'POST',
        body: JSON.stringify({ bedId }),
      });
      showToast('success', res.message);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not vacate bed.');
    }
  }

  async function handleDecideRequest(id: number, action: 'approve' | 'reject') {
    try {
      const res = await apiFetch<{ message: string }>(`/api/allocations/requests/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      showToast('success', res.message);
      await loadAll();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to process request.');
    }
  }

  const unallocatedStudents = students.filter(
    (s) => s.approval_status === 'approved' && s.is_active === 1 && !s.bed_id
  );
  const vacantBeds = beds.filter((b) => b.status === 'Vacant' && b.room_status !== 'Maintenance');

  const filteredRooms = rooms.filter((r) => {
    const matchesType = typeFilter === 'All' || r.room_type === typeFilter;
    const matchesSearch =
      !search ||
      r.room_number.toLowerCase().includes(search.toLowerCase()) ||
      r.room_type.toLowerCase().includes(search.toLowerCase()) ||
      r.facilities.some((f) => f.toLowerCase().includes(search.toLowerCase()));
    return matchesType && matchesSearch;
  });

  const filteredBeds = beds.filter((b) => {
    const matchesStatus = bedFilter === 'All' || b.status === bedFilter;
    const matchesSearch =
      !search ||
      b.bed_number.toLowerCase().includes(search.toLowerCase()) ||
      b.room_number.toLowerCase().includes(search.toLowerCase()) ||
      (b.student_name && b.student_name.toLowerCase().includes(search.toLowerCase()));
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Header & Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('rooms')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'rooms' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rooms ({rooms.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('beds')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'beds' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Beds & Allocations ({vacantBeds.length} Vacant)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'requests' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Booking Requests ({requests.length})
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => openAllocateModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Allocate Bed
          </button>
          <button
            type="button"
            onClick={openAddRoom}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#0B1F3A] text-white hover:bg-[#132C50] transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Room
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      {subTab !== 'requests' && (
        <div className="flex flex-wrap items-center gap-3 bg-white p-4 rounded-xl border border-slate-200">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                subTab === 'rooms'
                  ? 'Search room number, type, or facility...'
                  : 'Search bed number, room, or occupant name...'
              }
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
            />
          </div>

          {subTab === 'rooms' ? (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {['All', ...ROOM_TYPES].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    typeFilter === t ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['All', 'Vacant', 'Occupied', 'Maintenance'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setBedFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    bedFilter === st ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ROOMS TAB */}
      {subTab === 'rooms' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {loading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-52 rounded-xl bg-white border border-slate-200 animate-pulse" />
            ))
          ) : filteredRooms.length === 0 ? (
            <div className="col-span-full bg-white rounded-xl border border-slate-200 p-12 text-center">
              <p className="text-sm font-semibold text-slate-900">No rooms match your filter</p>
              <p className="text-xs text-slate-500 mt-1">Try adjusting the room type filter or add a new room.</p>
            </div>
          ) : (
            filteredRooms.map((r) => (
              <div key={r.id} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-bold text-[#0B1F3A] font-mono tabular-nums">
                          Room {r.room_number}
                        </h3>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-500">Floor {r.floor_number}</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {r.room_type} ·{' '}
                        <span
                          className={`font-semibold ${
                            r.status === 'Available'
                              ? 'text-emerald-700'
                              : r.status === 'Occupied'
                                ? 'text-[#0B1F3A]'
                                : 'text-red-700'
                          }`}
                        >
                          {r.status}
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-bold font-mono text-slate-900 tabular-nums">
                        {formatCurrency(r.monthly_rent)}
                      </p>
                      <p className="text-[11px] text-slate-500">per bed / month</p>
                    </div>
                  </div>

                  {/* Occupancy bar */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5">
                      <span>Occupancy</span>
                      <span className="font-mono tabular-nums">
                        {r.occupiedBeds} / {r.capacity} occupied · {r.vacantBeds} vacant
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0B1F3A] rounded-full transition-all"
                        style={{ width: `${r.capacity > 0 ? (r.occupiedBeds / r.capacity) * 100 : 0}%` }}
                      />
                    </div>
                  </div>

                  {/* Beds inline list */}
                  <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5">
                    {r.beds.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between text-xs py-1"
                      >
                        <span className="font-mono font-medium text-slate-800">{b.bed_number}</span>
                        {b.status === 'Occupied' ? (
                          <span className="text-slate-600 truncate max-w-[160px]">{b.student_name}</span>
                        ) : b.status === 'Vacant' ? (
                          <button
                            type="button"
                            onClick={() => openAllocateModal(b.id)}
                            className="text-emerald-700 font-medium hover:underline"
                          >
                            Vacant · Allocate
                          </button>
                        ) : (
                          <span className="text-red-700 font-medium">Maintenance</span>
                        )}
                      </div>
                    ))}
                  </div>

                  {r.facilities.length > 0 && (
                    <p className="text-xs text-slate-500 mt-3 pt-3 border-t border-slate-100 leading-relaxed">
                      {r.facilities.join(' · ')}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openEditRoom(r)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRoom(r)}
                    disabled={r.occupiedBeds > 0}
                    title={r.occupiedBeds > 0 ? 'Vacate occupied beds first' : 'Delete room'}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* BEDS & ALLOCATIONS TAB */}
      {subTab === 'beds' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3.5">Bed No</th>
                  <th className="text-left font-semibold px-4 py-3.5">Room & Type</th>
                  <th className="text-left font-semibold px-4 py-3.5">Status</th>
                  <th className="text-left font-semibold px-4 py-3.5">Allocated Student</th>
                  <th className="text-right font-semibold px-4 py-3.5">Monthly Rent</th>
                  <th className="text-right font-semibold px-5 py-3.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBeds.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No beds match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredBeds.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#0B1F3A]">
                        {b.bed_number}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        <span className="font-medium">Room {b.room_number}</span> · {b.room_type} · Fl {b.floor_number}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold">
                        <span
                          className={
                            b.status === 'Vacant'
                              ? 'text-emerald-700'
                              : b.status === 'Occupied'
                                ? 'text-[#0B1F3A]'
                                : 'text-red-700'
                          }
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        {b.student_name ? (
                          <div>
                            <p className="text-sm font-medium text-slate-900">{b.student_name}</p>
                            <p className="text-xs font-mono text-slate-500">
                              {b.student_code} · Since {b.allocated_at}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-900">
                        {formatCurrency(b.allocated_rent ?? b.monthly_rent)}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {b.status === 'Vacant' && b.room_status !== 'Maintenance' && (
                          <button
                            type="button"
                            onClick={() => openAllocateModal(b.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C50]"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Allocate
                          </button>
                        )}
                        {b.status === 'Occupied' && b.current_student_id && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openChangeBedModal(b.current_student_id!)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                              Change Bed
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVacateBed(b.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                              Vacate
                            </button>
                          </div>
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

      {/* BOOKING REQUESTS TAB */}
      {subTab === 'requests' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Student Bed Allocation Requests</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Approve requests to atomically assign vacant beds and generate initial monthly rent invoices.
            </p>
          </div>
          {requests.length === 0 ? (
            <div className="p-12 text-center">
              <BedDouble className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">No pending bed booking requests</p>
              <p className="text-xs text-slate-500 mt-1">
                When students request a vacant bed from the Student Portal, it appears here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {requests.map((req) => (
                <div key={req.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {req.student_name}{' '}
                      <span className="text-xs font-mono font-normal text-slate-500">
                        ({req.student_code})
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      Requested <span className="font-mono font-semibold text-[#0B1F3A]">Room {req.room_number} · Bed {req.bed_number}</span> ({req.room_type}) ·{' '}
                      <span className="font-mono">{formatCurrency(req.monthly_rent)}/mo</span>
                    </p>
                    {req.notes && (
                      <p className="text-xs text-slate-500 mt-1">Note: {req.notes}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDecideRequest(req.id, 'approve')}
                      disabled={req.bed_status !== 'Vacant'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] disabled:opacity-40"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve & Allocate
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecideRequest(req.id, 'reject')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT ROOM MODAL */}
      {roomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-6 my-auto shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">
                {editingRoom ? `Edit Room ${editingRoom.room_number}` : 'Add New Hostel Room'}
              </h3>
              <button
                type="button"
                onClick={() => setRoomModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRoom} className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Room Number</label>
                  <input
                    type="text"
                    required
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    placeholder="e.g., 204"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Floor Number</label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={30}
                    value={floorNumber}
                    onChange={(e) => setFloorNumber(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Room Type (Auto-creates Beds)
                  </label>
                  <select
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value as RoomItem['room_type'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A] bg-white"
                  >
                    {ROOM_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Monthly Rent per Bed (INR)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={monthlyRent}
                    onChange={(e) => setMonthlyRent(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Room Status</label>
                <select
                  value={roomStatus}
                  onChange={(e) => setRoomStatus(e.target.value as RoomItem['status'])}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A] bg-white"
                >
                  <option value="Available">Available</option>
                  <option value="Occupied">Occupied</option>
                  <option value="Maintenance">Maintenance</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">
                  Room Facilities
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_FACILITIES.map((f) => {
                    const selected = facilities.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => toggleFacility(f)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                          selected
                            ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        {f}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2 mt-2">
                  <input
                    type="text"
                    value={customFacility}
                    onChange={(e) => setCustomFacility(e.target.value)}
                    placeholder="Add custom facility..."
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                  />
                  <button
                    type="button"
                    onClick={addCustomFacility}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 rounded-lg hover:bg-slate-200"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRoomModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingRoom ? 'Save Changes' : 'Create Room & Beds'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ALLOCATE / CHANGE BED MODAL */}
      {allocModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">
                {allocMode === 'allocate' ? 'Allocate Vacant Bed' : 'Change Student Bed'}
              </h3>
              <button
                type="button"
                onClick={() => setAllocModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAllocation} className="space-y-4 mt-4">
              {allocMode === 'allocate' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Select Unallocated Student
                  </label>
                  <select
                    required
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B1F3A]"
                  >
                    <option value="">Choose student...</option>
                    {unallocatedStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.student_code})
                      </option>
                    ))}
                  </select>
                  {unallocatedStudents.length === 0 && (
                    <p className="text-xs text-amber-700 mt-1">
                      All active students currently have beds. Add or approve a student first.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Select Vacant Bed
                </label>
                <select
                  required
                  value={selectedBedId}
                  onChange={(e) => {
                    const id = e.target.value ? Number(e.target.value) : '';
                    setSelectedBedId(id);
                    const found = vacantBeds.find((b) => b.id === id);
                    if (found) setAllocRent(String(found.monthly_rent));
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B1F3A]"
                >
                  <option value="">Choose vacant bed...</option>
                  {vacantBeds.map((b) => (
                    <option key={b.id} value={b.id}>
                      Bed {b.bed_number} · Room {b.room_number} ({b.room_type}) — {formatCurrency(b.monthly_rent)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Monthly Rent Override (INR, optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={allocRent}
                  onChange={(e) => setAllocRent(e.target.value)}
                  placeholder="Defaults to room rent"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setAllocModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] disabled:opacity-60"
                >
                  {saving ? 'Processing...' : allocMode === 'allocate' ? 'Confirm Allocation' : 'Transfer Bed'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
