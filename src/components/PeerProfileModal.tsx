import React, { useEffect } from 'react';
import {
  CheckCircle2,
  Globe,
  Lock,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  PublicPeerProfile,
  UILanguage,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  formatWhatsAppNumber,
  getDisplayName,
  getModeLabel,
  getRoleLabel,
  getSpokenLangLabel,
} from '../utils/shiftHelpers.ts';
import { ProfileAvatar } from './ProfileAvatar.tsx';

interface PeerProfileModalProps {
  open: boolean;
  loading: boolean;
  profile: PublicPeerProfile | null;
  error?: string | null;
  lang: UILanguage;
  effectiveUser: VolunteerUser | null;
  onClose: () => void;
  onEditOwnProfile?: () => void;
  onManageInAccount?: () => void;
}

export const PeerProfileModal: React.FC<PeerProfileModalProps> = ({
  open,
  loading,
  profile,
  error,
  lang,
  effectiveUser,
  onClose,
  onEditOwnProfile,
  onManageInAccount,
}) => {
  const isLo = lang === 'lo';

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isViewerAdmin = effectiveUser?.preferredRole === 'Admin';
  const displayName = profile ? getDisplayName(profile) : '';
  const showFullNameSub = Boolean(
    profile?.nickname?.trim() &&
      profile.fullName.trim().toLowerCase() !==
        profile.nickname.trim().toLowerCase(),
  );

  // Only allow WhatsApp deep link when contact is explicitly unmasked (Admin or same-shift Leader viewing another user)
  const waDigits =
    profile && profile.contactUnmasked && !profile.isSelf && profile.phoneDisplay
      ? formatWhatsAppNumber(profile.phoneDisplay)
      : '';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isLo ? 'ຂໍ້ມູນໂປຣໄຟລ໌' : 'User Profile'}
    >
      <div
        className="fixed inset-0 bg-neutral-950/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-[#FCFCFA] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <UserIcon className="h-4 w-4 text-[#FB5A0A] shrink-0" />
            <h2 className="text-sm font-bold text-[#111111] truncate">
              {profile?.isSelf
                ? isLo
                  ? 'ໂປຣໄຟລ໌ຂອງຂ້ອຍ'
                  : 'My Profile'
                : isLo
                  ? 'ໂປຣໄຟລ໌ສະມາຊິກ'
                  : 'Member Profile'}
            </h2>
            {profile?.isSelf && (
              <span className="inline-flex items-center rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-[#FB5A0A]">
                {isLo ? 'ຂ້ອຍ' : 'You'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111] transition-colors"
            aria-label={isLo ? 'ປິດ' : 'Close'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {loading ? (
            <div className="py-10 text-center space-y-2">
              <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-neutral-200 border-t-[#FB5A0A]" />
              <p className="text-xs text-neutral-500">
                {isLo ? 'ກຳລັງໂຫຼດໂປຣໄຟລ໌...' : 'Loading profile...'}
              </p>
            </div>
          ) : error || !profile ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[#111111]">
                {error ||
                  (isLo
                    ? 'ບໍ່ພົບຂໍ້ມູນໂປຣໄຟລ໌ນີ້.'
                    : 'Unable to load this profile.')}
              </p>
            </div>
          ) : (
            <>
              {/* Identity Header */}
              <div className="flex items-start gap-3.5">
                <ProfileAvatar
                  avatarId={profile.avatarId}
                  fullName={profile.fullName}
                  nickname={profile.nickname}
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-lg font-extrabold text-[#111111] leading-tight truncate">
                      {displayName}
                    </h3>
                  </div>
                  {showFullNameSub && (
                    <p className="mt-0.5 text-xs font-medium text-neutral-500 truncate">
                      {profile.fullName}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#FB5A0A]/25 bg-orange-50 px-2 py-0.5 font-semibold text-[#FB5A0A]">
                      <ShieldCheck className="h-3 w-3 shrink-0" />
                      {getRoleLabel(profile.preferredRole, lang)}
                    </span>
                    <span className="inline-flex items-center rounded-md border border-neutral-200 bg-[#FCFCFA] px-2 py-0.5 font-medium text-neutral-700">
                      {getModeLabel(profile.participationMode, lang)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-[#FCFCFA] px-2 py-0.5 font-medium text-neutral-700">
                      <Globe className="h-3 w-3 text-neutral-500 shrink-0" />
                      {getSpokenLangLabel(profile.languages, lang)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Contact Details (Strict Masking Applied) */}
              <div className="rounded-xl border border-neutral-200 bg-[#FCFCFA] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                    {isLo ? 'ຂໍ້ມູນຕິດຕໍ່' : 'Contact Info'}
                  </span>
                  {!profile.contactUnmasked ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500">
                      <Lock className="h-3 w-3 shrink-0" />
                      {isLo ? 'ເຊື່ອງໄວ້ເພື່ອຄວາມເປັນສ່ວນຕົວ' : 'Masked for privacy'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      {profile.isSelf
                        ? isLo
                          ? 'ຂໍ້ມູນຂອງທ່ານ'
                          : 'Your contact'
                        : isLo
                          ? 'ເປີດເຜີຍສຳລັບຜູ້ມີສິດ'
                          : 'Authorized view'}
                    </span>
                  )}
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 text-neutral-700">
                      <Phone className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                      <span className="font-mono-tabular font-semibold text-[#111111] truncate">
                        {profile.phoneDisplay ||
                          (isLo ? 'ບໍ່ມີເບີໂທ' : 'Not provided')}
                      </span>
                    </div>
                    {waDigits && (
                      <a
                        href={`https://wa.me/${waDigits}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-neutral-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors shrink-0"
                      >
                        <MessageCircle className="h-3 w-3 text-[#FB5A0A]" />
                        {isLo ? 'ສົນທະນາ' : 'Chat'}
                      </a>
                    )}
                  </div>

                  {profile.emailDisplay && (
                    <div className="flex items-center gap-2 text-neutral-700">
                      <Mail className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                      <span className="font-mono-tabular truncate">
                        {profile.emailDisplay}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Attendance Summary */}
              <div className="rounded-xl border border-neutral-200 bg-white p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                    {isLo ? 'ສະຫຼຸບການເຂົ້າຮ່ວມຮອບອາສາ' : 'Attendance Summary'}
                  </span>
                  <span className="text-xs font-extrabold font-mono-tabular text-[#FB5A0A]">
                    {profile.attendance.completionRate}%{' '}
                    <span className="font-semibold text-neutral-500">
                      {isLo ? 'ອັດຕາສຳເລັດ' : 'completion'}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-neutral-200 bg-[#FCFCFA] px-2.5 py-2 text-center">
                    <div className="text-base font-extrabold font-mono-tabular text-[#111111]">
                      {profile.attendance.totalShifts}
                    </div>
                    <div className="text-[10px] font-semibold text-neutral-500 leading-tight mt-0.5">
                      {isLo ? 'ຮອບທັງໝົດ' : 'Total Shift'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-2.5 py-2 text-center">
                    <div className="text-base font-extrabold font-mono-tabular text-emerald-700">
                      {profile.attendance.completed}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-800/80 leading-tight mt-0.5">
                      {isLo ? 'ສຳເລັດ' : 'Completed'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-rose-200/80 bg-rose-50/50 px-2.5 py-2 text-center">
                    <div className="text-base font-extrabold font-mono-tabular text-rose-700">
                      {profile.attendance.cancelOrNoShow}
                    </div>
                    <div className="text-[10px] font-semibold text-rose-800/80 leading-tight mt-0.5">
                      {isLo ? 'ຍົກເລີກ / ບໍ່ມາ' : 'Cancel / No-show'}
                    </div>
                  </div>
                </div>

                {/* Completion Progress Bar */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
                  <div
                    className="h-full rounded-full bg-[#FB5A0A] transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, profile.attendance.completionRate))}%`,
                    }}
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer with Strict Edit Guard */}
        <div className="flex items-center justify-between gap-2 border-t border-neutral-200 bg-[#FCFCFA] px-5 py-3">
          {profile?.isSelf && onEditOwnProfile ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditOwnProfile();
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" />
              {isLo ? 'ແກ້ໄຂໂປຣໄຟລ໌ຂອງຂ້ອຍ' : 'Edit My Profile'}
            </button>
          ) : profile && !profile.isSelf && isViewerAdmin && onManageInAccount ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onManageInAccount();
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#FB5A0A]" />
              {isLo ? 'ຈັດການບົດບາດ (Admin)' : 'Manage Role (Admin)'}
            </button>
          ) : (
            <span className="text-[11px] text-neutral-500">
              {isLo ? 'ໂໝດເບິ່ງຂໍ້ມູນຢ່າງດຽວ' : 'Read-only profile view'}
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-neutral-50 transition-colors"
          >
            {isLo ? 'ປິດ' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
