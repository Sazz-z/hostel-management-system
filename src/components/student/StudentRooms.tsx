import React, { useEffect, useState } from 'react';
import { BedDouble, CheckCircle2, Search, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { RoomBed, RoomItem } from '../../lib/types';
import { formatCurrency } from '../../lib/types';

interface StudentRoomsProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

const ROOM_TYPES = ['All', 'Single Seater', 'Double Seater', 'Triple Seater', 'Four Seater'] as const;

export function StudentRooms({ showToast }: StudentRoomsProps) {
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [onlyVacant, setOnlyVacant] = useState(false);
  const [search, setSearch] = useState('');

  // Booking Request Modal
  const [selectedRoom, setSelectedRoom] = useState<RoomItem | null>(null);
  const [selectedBed, setSelectedBed] = useState<RoomBed | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadRooms() {
    setLoading(true);
    try {
      const data = await apiFetch<RoomItem[]>('/api/rooms');
      setRooms(data);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load rooms.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRooms();
  }, []);

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBed) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/student/book-bed', {
        method: 'POST',
        body: JSON.stringify({ bedId: selectedBed.id, notes }),
      });
      showToast('success', res.message);
      setSelectedRoom(null);
      setSelectedBed(null);
      setNotes('');
      await loadRooms();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not submit request.');
    } finally {
      setSubmitting(false);
    }
  }

  const filteredRooms = rooms.filter((r) => {
    if (typeFilter !== 'All' && r.room_type !== typeFilter) return false;
    if (onlyVacant && (r.vacantBeds === 0 || r.status === 'Maintenance')) return false;
    const q = search.toLowerCase();
    if (
      q &&
      !r.room_number.toLowerCase().includes(q) &&
      !r.room_type.toLowerCase().includes(q) &&
      !r.facilities.some((f) => f.toLowerCase().includes(q))
    ) {
      return false;
    }
    return true;
  });

  const totalVacantBeds = rooms
    .filter((r) => r.status !== 'Maintenance')
    .reduce((sum, r) => sum + r.vacantBeds, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Real-Time Room & Bed Availability</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {totalVacantBeds} vacant {totalVacantBeds === 1 ? 'bed' : 'beds'} currently open for
            booking requests across {rooms.length} rooms.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={onlyVacant}
            onChange={(e) => setOnlyVacant(e.target.checked)}
            className="rounded border-slate-300 text-[#0B1F3A] focus:ring-[#0B1F3A]"
          />
          Show rooms with vacant beds only
        </label>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-3 bg-white p-4 rounded-xl border border-slate-200">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search room number or facility (e.g., AC, Balcony, Wi-Fi)..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {ROOM_TYPES.map((t) => (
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
      </div>

      {/* Rooms Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {loading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-56 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))
        ) : filteredRooms.length === 0 ? (
          <div className="col-span-full bg-white rounded-xl border border-slate-200 p-12 text-center">
            <BedDouble className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">No rooms match your filters</p>
          </div>
        ) : (
          filteredRooms.map((r) => {
            const isMaintenance = r.status === 'Maintenance';
            return (
              <div
                key={r.id}
                className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold font-mono text-[#0B1F3A] tabular-nums">
                        Room {r.room_number}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {r.room_type} · Floor {r.floor_number}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-bold font-mono text-slate-900 tabular-nums">
                        {formatCurrency(r.monthly_rent)}
                      </p>
                      <p className="text-[11px] text-slate-500">per month</p>
                    </div>
                  </div>

                  {/* Capacity Stats */}
                  <div className="grid grid-cols-3 gap-2 mt-4 py-3 border-y border-slate-100 text-center">
                    <div>
                      <p className="text-[11px] text-slate-500">Capacity</p>
                      <p className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                        {r.capacity}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Occupied</p>
                      <p className="text-sm font-mono font-bold text-slate-700 tabular-nums">
                        {r.occupiedBeds}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Vacant</p>
                      <p
                        className={`text-sm font-mono font-bold tabular-nums ${
                          isMaintenance
                            ? 'text-red-700'
                            : r.vacantBeds > 0
                              ? 'text-emerald-700'
                              : 'text-slate-400'
                        }`}
                      >
                        {isMaintenance ? 'Maint.' : r.vacantBeds}
                      </p>
                    </div>
                  </div>

                  {/* Facilities */}
                  {r.facilities.length > 0 && (
                    <p className="text-xs text-slate-500 mt-3 leading-relaxed">
                      {r.facilities.join(' · ')}
                    </p>
                  )}
                </div>

                {/* Bed Selection Grid (Vacant Only Interactive) */}
                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700">Beds in Room {r.room_number}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {r.beds.map((b) => {
                      const canBook = !isMaintenance && b.status === 'Vacant';
                      return (
                        <button
                          key={b.id}
                          type="button"
                          disabled={!canBook}
                          onClick={() => {
                            setSelectedRoom(r);
                            setSelectedBed(b);
                            setNotes('');
                          }}
                          className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                            canBook
                              ? 'border-emerald-200 bg-emerald-50/40 hover:bg-[#0B1F3A] hover:text-white hover:border-[#0B1F3A] group'
                              : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <p className="text-xs font-mono font-semibold">{b.bed_number}</p>
                          <p
                            className={`text-[11px] mt-0.5 ${
                              canBook
                                ? 'text-emerald-700 group-hover:text-slate-200'
                                : 'text-slate-400'
                            }`}
                          >
                            {canBook ? 'Vacant · Request' : b.status}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* REQUEST BED MODAL */}
      {selectedRoom && selectedBed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0B1F3A]">Request Bed Allocation</h3>
              <button
                type="button"
                onClick={() => {
                  setSelectedRoom(null);
                  setSelectedBed(null);
                }}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRequest} className="space-y-4 mt-4">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Selected Bed</span>
                  <span className="font-mono font-bold text-[#0B1F3A]">
                    Room {selectedRoom.room_number} · Bed {selectedBed.bed_number}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Room Type</span>
                  <span className="font-medium text-slate-800">{selectedRoom.room_type}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Monthly Rent</span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatCurrency(selectedRoom.monthly_rent)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Additional Notes / Preferred Move-In Date (Optional)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Requesting allocation from 1st of next month."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B1F3A]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRoom(null);
                    setSelectedBed(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132C50] disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {submitting ? 'Submitting...' : 'Submit Allocation Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
