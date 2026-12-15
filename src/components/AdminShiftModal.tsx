import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Trash2, UserPlus, X, XCircle } from 'lucide-react';
import {
  ParticipationMode,
  RegistrationDeskType,
  ShiftCategory,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  TimePeriod,
  VolunteerRole,
} from '../types/volunteer.ts';
import { apiService } from '../services/apiService.ts';
import {
  getDisplayName,
  getParticipantApprovalStatus,
  getShiftCapacityState,
  MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface AdminShiftModalProps {
  open: boolean;
  shift: ShiftSlot | null; // null = create new shift
  defaultDate?: string;
  defaultIsPrepWindow?: boolean;
  isAdmin?: boolean;
  onSaved: (updatedOrCreated: ShiftSlot) => void;
  onDeleted: (deletedId: string) => void;
  onClose: () => void;
}

export const AdminShiftModal: React.FC<AdminShiftModalProps> = ({
  open,
  shift,
  defaultDate,
  defaultIsPrepWindow = false,
  isAdmin = false,
  onSaved,
  onDeleted,
  onClose,
}) => {
  const isEditing = Boolean(shift);

  const [date, setDate] = useState(shift?.date || '2027-01-11');
  const [timeRange, setTimeRange] = useState(shift?.timeRange || '09:30 - 11:30');
  const [startTime, setStartTime] = useState(shift?.startTime || '09:30');
  const [period, setPeriod] = useState<TimePeriod>(shift?.period || 'Morning');
  const [category, setCategory] = useState<ShiftCategory>(
    shift?.category || 'activity',
  );
  const [deskType, setDeskType] = useState<RegistrationDeskType>(
    shift?.deskType || 'Registration Desk',
  );
  const [activitiesText, setActivitiesText] = useState(
    shift?.activities.join(', ') || '',
  );
  const [activitiesLo, setActivitiesLo] = useState(shift?.activitiesLo || '');
  const [leadersText, setLeadersText] = useState(shift?.leaders.join(', ') || '');
  const [minVolunteers, setMinVolunteers] = useState(shift?.minVolunteers ?? 2);
  const [maxVolunteers, setMaxVolunteers] = useState(
    Math.max(
      MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
      shift?.maxVolunteers ?? MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
    ),
  );
  const [status, setStatus] = useState<ShiftStatus>(shift?.status || 'Pending');
  const [notes, setNotes] = useState(shift?.notes || '');
  const [isPrepWindow, setIsPrepWindow] = useState(
    Boolean(shift?.isPrepWindow ?? defaultIsPrepWindow),
  );

  // Manual volunteer add form
  const [volName, setVolName] = useState('');
  const [volNickname, setVolNickname] = useState('');
  const [volPhone, setVolPhone] = useState('');
  const [volEmail, setVolEmail] = useState('');
  const [volLang, setVolLang] = useState<SpokenLanguages>('LA+EN');
  const [volRole, setVolRole] = useState<VolunteerRole>('Volunteer');
  const [volMode, setVolMode] = useState<ParticipationMode>('onsite');
  const [volStatus, setVolStatus] = useState<ShiftStatus>('Pending');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setDate(shift?.date || defaultDate || '2027-01-11');
    setTimeRange(shift?.timeRange || '09:30 - 11:30');
    setStartTime(shift?.startTime || '09:30');
    setPeriod(shift?.period || 'Morning');
    setCategory(shift?.category || 'activity');
    setDeskType(shift?.deskType || 'Registration Desk');
    setActivitiesText(shift?.activities.join(', ') || '');
    setActivitiesLo(shift?.activitiesLo || '');
    setLeadersText(shift?.leaders.join(', ') || '');
    setMinVolunteers(shift?.minVolunteers ?? 2);
    setMaxVolunteers(
      shift?.category === 'registration'
        ? Math.max(1, shift.maxVolunteers ?? 1)
        : Math.max(
            MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
            shift?.maxVolunteers ?? MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
          ),
    );
    setStatus(shift?.status || 'Pending');
    setNotes(shift?.notes || '');
    setIsPrepWindow(Boolean(shift ? shift.isPrepWindow : defaultIsPrepWindow));
    setVolMode(shift?.category === 'online' ? 'online' : 'onsite');
    setVolStatus(shift?.status || 'Pending');
  }, [open, shift, defaultDate, defaultIsPrepWindow]);

  if (!open) return null;

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    const activities = activitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const leaders = leadersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (isEditing && shift) {
        const updated = await apiService.adminUpdateShift(shift.id, {
          date,
          timeRange,
          startTime,
          period,
          category,
          deskType: category === 'registration' ? deskType : undefined,
          activities,
          activitiesLo,
          leaders,
          minVolunteers: Number.isFinite(Number(minVolunteers))
            ? Math.max(0, Number(minVolunteers))
            : 2,
          maxVolunteers:
            category === 'registration'
              ? Math.max(1, Number(maxVolunteers) || 1)
              : Math.max(
                  MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
                  Number(maxVolunteers) || MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
                ),
          status,
          notes,
          isPrepWindow: category === 'activity' ? isPrepWindow : false,
        });
        onSaved(updated);
      } else {
        const created = await apiService.adminCreateShift({
          date,
          timeRange,
          startTime,
          period,
          category,
          deskType: category === 'registration' ? deskType : undefined,
          activities,
          activitiesLo,
          leaders,
          minVolunteers: Number.isFinite(Number(minVolunteers))
            ? Math.max(0, Number(minVolunteers))
            : 2,
          maxVolunteers:
            category === 'registration'
              ? Math.max(1, Number(maxVolunteers) || 1)
              : Math.max(
                  MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
                  Number(maxVolunteers) || MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
                ),
          status,
          notes,
          isPrepWindow: category === 'activity' ? isPrepWindow : false,
        });
        onSaved(created);
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save shift.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddParticipant = async () => {
    if (!shift || volName.trim().length < 2) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await apiService.adminAddParticipant(shift.id, {
        name: volName.trim(),
        nickname: volNickname.trim() || undefined,
        phone: volPhone.trim() || '020 00000000',
        email: volEmail.trim() || undefined,
        languages: volLang,
        role: volRole,
        participationMode: volMode,
        status: volStatus,
      });
      onSaved(updated);
      setVolName('');
      setVolNickname('');
      setVolPhone('');
      setVolEmail('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add volunteer.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateParticipant = async (
    participant: ShiftParticipant,
    patch: { status?: ShiftStatus; participationMode?: ParticipationMode },
  ) => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await apiService.adminUpdateParticipant(
        shift.id,
        participant.id,
        patch,
      );
      onSaved(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update volunteer.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveParticipant = async (participantId: string) => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await apiService.adminRemoveParticipant(shift.id, participantId);
      onSaved(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove volunteer.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideApproval = async (
    participantId: string,
    decision: 'approve' | 'decline',
  ) => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await apiService.adminDecideShiftApproval(
        shift.id,
        participantId,
        decision,
      );
      onSaved(updated);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update volunteer approval.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiService.adminDeleteShift(shift.id);
      setConfirmDeleteOpen(false);
      onDeleted(shift.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete shift.');
      setConfirmDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-shift-modal-title"
      >
        <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2
                id="admin-shift-modal-title"
                className="text-xl font-bold text-[#0F2942]"
              >
                {isEditing ? 'Admin: Edit Shift & Volunteers' : 'Admin: Add New Shift'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Manually update shift schedule, capacity, leaders, and assigned volunteers.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              aria-label="Close modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {errorMsg && (
            <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSaveShift} className="mt-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Date (ວ.ດ.ປ)
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Time Range (ເວລາ)
                </label>
                <input
                  type="text"
                  required
                  value={timeRange}
                  onChange={(e) => setTimeRange(e.target.value)}
                  placeholder="09:30 - 11:30"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Start Time (24h)
                </label>
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Period
                </label>
                <select
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as TimePeriod)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="Morning">Morning</option>
                  <option value="Afternoon">Afternoon</option>
                  <option value="Evening">Evening</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Shift Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ShiftCategory)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="activity">Activity Shift (PLAY/Movie)</option>
                  <option value="registration">Registration Day Shift</option>
                  <option value="online">Online Volunteer Task (Remote)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ShiftStatus)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="Pending">Pending (ລໍຖ້າ)</option>
                  <option value="Complete">Complete (ສຳເລັດ)</option>
                  <option value="Not show up">Not show up (ບໍ່ໄດ້ມາ)</option>
                </select>
              </div>
            </div>

            {category === 'registration' && (
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Registration Desk Role
                </label>
                <select
                  value={deskType}
                  onChange={(e) =>
                    setDeskType(e.target.value as RegistrationDeskType)
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="Registration Desk">Registration Desk</option>
                  <option value="Computer Desk">Computer Desk</option>
                  <option value="Discharge Desk">Discharge Desk</option>
                  <option value="Nurses Desk Support">Nurses Desk Support</option>
                  <option value="Exam Room Translation">
                    Exam Room Translation
                  </option>
                </select>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Activities (EN, comma-separated)
                </label>
                <input
                  type="text"
                  required
                  value={activitiesText}
                  onChange={(e) => setActivitiesText(e.target.value)}
                  placeholder="PLAY, Storytelling"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Activities (ພາສາລາວ)
                </label>
                <input
                  type="text"
                  value={activitiesLo}
                  onChange={(e) => setActivitiesLo(e.target.value)}
                  placeholder="ກິດຈະກຳຫຼິ້ນຮ່ວມກັບເດັກ"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Volunteer Leaders
                </label>
                <input
                  type="text"
                  value={leadersText}
                  onChange={(e) => setLeadersText(e.target.value)}
                  placeholder="Mailo, Lina"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Min Volunteers
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={minVolunteers}
                  onChange={(e) => setMinVolunteers(Number(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  {category === 'registration'
                    ? 'Standard Volunteers (Min 1)'
                    : 'Standard Volunteers (Min 5)'}
                </label>
                <input
                  type="number"
                  min={category === 'registration' ? 1 : MIN_STANDARD_VOLUNTEERS_PER_SHIFT}
                  max={30}
                  value={maxVolunteers}
                  onChange={(e) => setMaxVolunteers(Number(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono-tabular"
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  {category === 'registration'
                    ? 'Extra volunteers above limit require Admin approval'
                    : '6+ needs Admin approval; Leads & Core Team unlimited'}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                Admin Notes (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Special instructions or supply reminders..."
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>

            {category === 'activity' && (
              <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#0F2942] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPrepWindow}
                  onChange={(e) => setIsPrepWindow(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-orange-700 focus:ring-orange-600"
                />
                <span>
                  72h Prep Window (list under &ldquo;Next 72h Prep&rdquo; on Schedule Calendar)
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              {isEditing ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Shift
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800 disabled:opacity-50"
                >
                  {busy ? 'Saving...' : isEditing ? 'Save Shift Changes' : 'Create Shift'}
                </button>
              </div>
            </div>
          </form>

          {/* Manage Participants Manually (when editing existing shift) */}
          {isEditing && shift && (() => {
            const cap = getShiftCapacityState(shift);
            return (
            <div className="mt-6 pt-5 border-t border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0F2942]">
                  Assigned Volunteers ({cap.regularCount}/{cap.standardLimit} Regular · {cap.unlimitedCount} Lead/Core ∞)
                </h3>
                {cap.pendingApprovalCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                    {cap.pendingApprovalCount} Pending Admin Approval
                  </span>
                )}
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-[#FAF9F6]">
                {shift.participants.map((p) => {
                  const isPending =
                    getParticipantApprovalStatus(p) === 'pending_admin';
                  const modeText =
                    p.participationMode === 'core_team'
                      ? 'BTG Core Team'
                      : p.participationMode === 'online' ||
                          shift.category === 'online'
                        ? 'Online'
                        : 'On-Site';
                  return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#0F2942]">
                        {getDisplayName(p)}
                      </span>{' '}
                      <span className="text-slate-500">
                        · {p.role} · {modeText} · {p.languages} ·{' '}
                        <span className="font-mono-tabular">{p.phone}</span>
                      </span>
                      {isPending && (
                        <span className="ml-2 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          Pending Admin Approval
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isPending && isAdmin && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDecideApproval(p.id, 'approve')}
                            className="min-h-[30px] inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDecideApproval(p.id, 'decline')}
                            className="min-h-[30px] inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                          >
                            <XCircle className="h-3 w-3" />
                            Decline
                          </button>
                        </>
                      )}
                      <select
                        aria-label={`Mode for ${getDisplayName(p)}`}
                        value={
                          p.participationMode ||
                          (shift.category === 'online' ? 'online' : 'onsite')
                        }
                        onChange={(e) =>
                          handleUpdateParticipant(p, {
                            participationMode: e.target.value as ParticipationMode,
                          })
                        }
                        className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="onsite">On-Site</option>
                        <option value="online">Online</option>
                        <option value="core_team">BTG Core Team</option>
                      </select>
                      <select
                        aria-label={`Status for ${getDisplayName(p)}`}
                        value={p.status}
                        onChange={(e) =>
                          handleUpdateParticipant(p, {
                            status: e.target.value as ShiftStatus,
                          })
                        }
                        className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="Pending">Pending</option>
                        <option value="Complete">Complete</option>
                        <option value="Not show up">Not show up</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveParticipant(p.id)}
                        disabled={busy}
                        className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md text-rose-700 hover:bg-rose-100"
                        title="Remove volunteer from shift"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>

              {/* Add Volunteer Manually */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-[#0F2942] flex items-center gap-1.5">
                  <UserPlus className="h-3.5 w-3.5 text-orange-700" />
                  Manually Add Volunteer to Shift
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={volName}
                    onChange={(e) => setVolName(e.target.value)}
                    placeholder="English Full Name (Certificate)"
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <input
                    type="text"
                    value={volNickname}
                    onChange={(e) => setVolNickname(e.target.value)}
                    placeholder="Nickname (optional)"
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <input
                    type="tel"
                    value={volPhone}
                    onChange={(e) => setVolPhone(e.target.value)}
                    placeholder="Phone (e.g. 020 xxxx xxxx)"
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <input
                    type="email"
                    value={volEmail}
                    onChange={(e) => setVolEmail(e.target.value)}
                    placeholder="Email (optional)"
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <div className="flex gap-2">
                    <select
                      value={volMode}
                      onChange={(e) => setVolMode(e.target.value as ParticipationMode)}
                      className="flex-1 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="onsite">On-Site (Hospital)</option>
                      <option value="online">Online (Remote)</option>
                      <option value="core_team">BTG Core Team</option>
                    </select>
                    <select
                      value={volLang}
                      onChange={(e) => setVolLang(e.target.value as SpokenLanguages)}
                      className="w-24 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="LA">LA</option>
                      <option value="EN">EN</option>
                      <option value="LA+EN">LA+EN</option>
                    </select>
                  </div>
                  <select
                    value={volRole}
                    onChange={(e) => setVolRole(e.target.value as VolunteerRole)}
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="Volunteer">Volunteer</option>
                    <option value="Volunteer Lead">Volunteer Lead</option>
                    <option value="Registration/Translation">
                      Reg / Translation
                    </option>
                    <option value="Donation">Donation</option>
                    <option value="Fundraising">Fundraising</option>
                  </select>
                  <select
                    value={volStatus}
                    onChange={(e) => setVolStatus(e.target.value as ShiftStatus)}
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="Pending">Status: Pending</option>
                    <option value="Complete">Status: Complete (Certificate Ready)</option>
                    <option value="Not show up">Status: Not show up</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAddParticipant}
                  disabled={busy || volName.trim().length < 2}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Volunteer
                </button>
              </div>
            </div>
            );
          })()}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete Shift?"
        description={
          shift
            ? `Permanently delete ${shift.date} (${shift.timeRange}) — ${shift.activities.join(', ')}?`
            : ''
        }
        confirmLabel="Delete Shift"
        tone="danger"
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
};
