import React, { useEffect, useState } from 'react';
import { AlertTriangle, Users, X } from 'lucide-react';
import type { ShiftSlot, UILanguage } from '../types/volunteer.ts';
import {
  formatDateWithYear,
  getShiftActivitiesText,
  getShiftCapacityState,
} from '../utils/shiftHelpers.ts';

interface CancelShiftRequestModalProps {
  open: boolean;
  shift: ShiftSlot | null;
  lang: UILanguage;
  loading?: boolean;
  onSubmit: (payload: { reason: string; coverVolunteer: string }) => Promise<void>;
  onCancel: () => void;
}

export const CancelShiftRequestModal: React.FC<CancelShiftRequestModalProps> = ({
  open,
  shift,
  lang,
  loading = false,
  onSubmit,
  onCancel,
}) => {
  const [reason, setReason] = useState('');
  const [coverVolunteer, setCoverVolunteer] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setCoverVolunteer('');
      setError(null);
    }
  }, [open, shift?.id]);

  if (!open || !shift) return null;

  const cap = getShiftCapacityState(shift);
  const leadNames =
    shift.leaders.join(', ') ||
    (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Coordinator');

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = reason.trim();
    const cleanCover = coverVolunteer.trim();
    if (cleanReason.length < 5) {
      setError(
        lang === 'lo'
          ? 'ກະລຸນາລະບຸເຫດຜົນທີ່ຊັດເຈນໃນການຂໍຍົກເລີກຮອບອາສາ (ຢ່າງໜ້ອຍ 5 ຕົວອັກສອນ).'
          : 'Please provide a clear reason for canceling (at least 5 characters).',
      );
      return;
    }
    if (cleanCover.length < 2) {
      setError(
        lang === 'lo'
          ? 'ກະລຸນາລະບຸຊື່ ຫຼື ແຜນຜູ້ທີ່ຈະມາປ່ຽນແທນຮອບອາສາຂອງທ່ານ.'
          : 'Please enter who will cover your shift (or your replacement plan).',
      );
      return;
    }
    setError(null);
    await onSubmit({ reason: cleanReason, coverVolunteer: cleanCover });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-request-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-neutral-200 shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FB5A0A]/12 text-[#FB5A0A]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="cancel-request-modal-title"
                className="text-lg font-bold text-[#111111]"
              >
                {lang === 'lo'
                  ? 'ຂໍອະນຸມັດຍົກເລີກຮອບອາສາ (ພາຍໃນ 1 ອາທິດ)'
                  : 'Request Shift Cancellation (< 1 Week Notice)'}
              </h2>
              <p className="mt-0.5 text-xs text-neutral-700">
                <span className="font-mono-tabular font-semibold text-[#111111]">
                  {formatDateWithYear(shift.date, lang)} ({shift.date}) · {shift.timeRange}
                </span>{' '}
                — {getShiftActivitiesText(shift, lang)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111]"
            aria-label={lang === 'lo' ? 'ປິດໜ້າຕ່າງ' : 'Close modal'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-[#FB5A0A]/30 bg-[#FCFCFA] p-3.5 text-xs text-[#111111] space-y-1.5 leading-relaxed">
          <p className="font-semibold text-[#111111]">
            {lang === 'lo'
              ? 'ຕ້ອງຜ່ານການກວດສອບ ແລະ ອະນຸມັດຈາກຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳອາສາ'
              : 'Admin or Volunteer Leader Verification Required'}
          </p>
          <p className="text-neutral-700">
            {lang === 'lo'
              ? `ການຍົກເລີກພາຍໃນ 1 ອາທິດກ່ອນວັນທີກຳນົດ ຕ້ອງໄດ້ຮັບການຢືນຢັນຈາກຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳຮອບອາສາ (${leadNames}) ເພື່ອກວດສອບວ່າມີເຫດຜົນສົມຄວນ ແລະ ມີອາສາຄົນອື່ນມາປ່ຽນແທນ ເພື່ອບໍ່ໃຫ້ກິດຈະກຳເດັກນ້ອຍຂາດຄົນ.`
              : `Canceling within 1 week before the date must be verified and approved by an Admin or your Volunteer Leader (${leadNames}) to ensure there is a valid reason and someone covering so the children’s activity can still run.`}
          </p>
          <p className="inline-flex items-center gap-1.5 font-medium text-[#111111] pt-0.5">
            <Users className="h-3.5 w-3.5 text-[#FB5A0A]" />
            {lang === 'lo'
              ? `ຈຳນວນອາສາປະຈຸບັນໃນຮອບນີ້: ${cap.regularCount}/${cap.standardLimit} ຄົນ`
              : `Current regular volunteers on this shift: ${cap.regularCount}/${cap.standardLimit}`}
          </p>
        </div>

        <form onSubmit={handleFormSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#111111] mb-1">
              {lang === 'lo'
                ? '1. ເຫດຜົນທີ່ບໍ່ສາມາດມາຮ່ວມຮອບອາສາໄດ້ *'
                : '1. Reason for Canceling This Shift *'}
            </label>
            <textarea
              required
              rows={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                lang === 'lo'
                  ? 'ອະທິບາຍເຫດຜົນທີ່ຈຳເປັນ ເຊັ່ນ: ເຈັບປ່ວຍກະທັນຫັນ, ຕິດສອບເສັງດ່ວນ...'
                  : 'Explain why you need to cancel (e.g. sudden illness, urgent family/exam conflict)...'
              }
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#111111] mb-1">
              {lang === 'lo'
                ? '2. ໃຜຈະມາປ່ຽນແທນຮອບອາສາຂອງທ່ານ? (ຊື່ ແລະ ເບີໂທອາສາ) *'
                : '2. Who Will Cover Your Shift? (Volunteer Name & Phone) *'}
            </label>
            <input
              type="text"
              required
              maxLength={160}
              value={coverVolunteer}
              onChange={(e) => setCoverVolunteer(e.target.value)}
              placeholder={
                lang === 'lo'
                  ? 'ເຊັ່ນ: ນ້ອຍ (020 xxxx xxxx) ຕົກລົງມາແທນແລ້ວ'
                  : 'e.g. Noy (020 xxxx xxxx) confirmed to cover my shift'
              }
              className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-neutral-600">
              {lang === 'lo'
                ? 'ກະລຸນາຖາມອາສາຄົນອື່ນ ຫຼື ປະກາດໃນກຸ່ມ WhatsApp ກ່ອນສົ່ງຄຳຂໍ.'
                : 'Ask another volunteer or post in the volunteer WhatsApp group so your shift is covered.'}
            </p>
          </div>

          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-neutral-200">
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="min-h-[42px] rounded-lg border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
            >
              {lang === 'lo' ? 'ກັບຄືນ' : 'Keep Shift'}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="min-h-[42px] rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              {loading
                ? lang === 'lo'
                  ? 'ກຳລັງສົ່ງຄຳຂໍ...'
                  : 'Submitting...'
                : lang === 'lo'
                  ? 'ສົ່ງຄຳຂໍຍົກເລີກໃຫ້ຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳກວດສອບ'
                  : 'Submit Cancel Request for Approval'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
