import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Download,
  Edit3,
  ExternalLink,
  MapPin,
  MessageCircle,
  Phone,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  PeerProfileTarget,
  ShiftSlot,
  SpokenLanguages,
  UILanguage,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  getLeaderPhone,
  HOSPITAL_CONTACT,
  WHATSAPP_GROUP_INVITE_URL,
} from '../data/initialSchedule.ts';
import { UI_COPY } from '../data/translations.ts';
import {
  dedupeLeaderContactsByPhone,
  formatDateWithYear,
  formatWhatsAppNumber,
  getPlannedScheduleShifts,
  getShiftActivitiesText,
  getShiftPlanTimingMeta,
  getSpokenLangLabel,
  isLeadOrAdminRole,
  resolveLeaderDisplayName,
} from '../utils/shiftHelpers.ts';
import { type SupportDirectoryState } from '../services/apiService.ts';
import { HospitalMapModal } from './HospitalMapModal.tsx';
import {
  downloadHospitalMapAsset,
  getMahosotMapImageUrl,
  MAHOSOT_MAP_DOWNLOAD_FILENAME,
} from '../utils/hospitalMap.ts';

interface SupportTabProps {
  lang: UILanguage;
  shifts: ShiftSlot[];
  currentUser: VolunteerUser | null;
  directory?: SupportDirectoryState;
  onSaveDirectory: (next: Partial<SupportDirectoryState>) => Promise<void>;
  onOpenShiftInSchedule?: (shift: ShiftSlot) => void;
  onOpenPeerProfile?: (target: PeerProfileTarget) => void;
}

export const SupportTab: React.FC<SupportTabProps> = ({
  lang,
  shifts,
  currentUser,
  directory,
  onSaveDirectory,
  onOpenShiftInSchedule,
  onOpenPeerProfile,
}) => {
  const copy = UI_COPY[lang];
  const isAdminOrLead = isLeadOrAdminRole(currentUser?.preferredRole);

  const leaders = useMemo(
    () => dedupeLeaderContactsByPhone(directory?.leaders ?? []),
    [directory?.leaders],
  );
  const hospitalContact = directory?.hospitalContact || HOSPITAL_CONTACT;
  const whatsappUrl = directory?.whatsappInviteUrl || WHATSAPP_GROUP_INVITE_URL;

  const [showAllLeaders, setShowAllLeaders] = useState(true);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [downloadingMapPng, setDownloadingMapPng] = useState(false);
  const mahosotMapUrl = getMahosotMapImageUrl();
  const googleMapsUrl =
    directory?.googleMapsUrl?.trim() ||
    'https://www.google.com/maps/search/?api=1&query=Mahosot+Hospital+Vientiane+Laos';

  const handleDownloadMapPng = async (
    e: React.MouseEvent<HTMLAnchorElement>,
  ) => {
    e.preventDefault();
    if (downloadingMapPng) return;
    setDownloadingMapPng(true);
    try {
      await downloadHospitalMapAsset({ format: 'png' });
    } finally {
      setDownloadingMapPng(false);
    }
  };

  // Admin directory editing state
  const [editContactsOpen, setEditContactsOpen] = useState(false);
  const [draftWaUrl, setDraftWaUrl] = useState(whatsappUrl);
  const [draftHospitalPhone, setDraftHospitalPhone] = useState(hospitalContact.phone);
  const [draftHospitalNameEn, setDraftHospitalNameEn] = useState(hospitalContact.nameEn);
  const [busy, setBusy] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedLeadName, setSelectedLeadName] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const dailyLeaderWindow = useMemo(() => {
    const LAOS_OFFSET_MS = 7 * 60 * 60 * 1000;
    const DAY_MS = 24 * 60 * 60 * 1000;
    const laosNow = new Date(nowMs + LAOS_OFFSET_MS);
    const laosHour = laosNow.getUTCHours();
    const todayLaos = laosNow.toISOString().slice(0, 10);
    const tomorrowLaos = new Date(nowMs + LAOS_OFFSET_MS + DAY_MS)
      .toISOString()
      .slice(0, 10);
    const yesterdayLaos = new Date(nowMs + LAOS_OFFSET_MS - DAY_MS)
      .toISOString()
      .slice(0, 10);

    // Daily window flips at 5:00 PM (17:00) today -> 4:59 PM (16:59) tomorrow (Laos UTC+7)
    const targetShiftDate = laosHour >= 17 ? tomorrowLaos : todayLaos;
    const windowStartDate = laosHour >= 17 ? todayLaos : yesterdayLaos;
    const windowEndDate = targetShiftDate;

    const plannedShifts = getPlannedScheduleShifts(shifts);
    const pool = plannedShifts.length > 0 ? plannedShifts : shifts;
    const sorted = [...pool].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    const exactDayShifts = sorted.filter((s) => s.date === targetShiftDate);
    let activeShifts = exactDayShifts;
    let matchesDailyWindow = exactDayShifts.length > 0;

    if (activeShifts.length === 0 && sorted.length > 0) {
      const nextUpcoming = sorted.find((s) => s.date >= targetShiftDate);
      const fallbackDate = nextUpcoming?.date || sorted[sorted.length - 1].date;
      activeShifts = sorted.filter((s) => s.date === fallbackDate);
      matchesDailyWindow = false;
    }

    const leadSet = new Set<string>();
    for (const s of activeShifts) {
      for (const lead of s.leaders) {
        const clean = lead.trim();
        if (clean) leadSet.add(clean);
      }
    }
    const leadNames = Array.from(leadSet);

    return {
      targetShiftDate,
      windowStartDate,
      windowEndDate,
      activeShifts,
      matchesDailyWindow,
      leadNames,
      primaryShift: activeShifts[0],
    };
  }, [shifts, nowMs]);

  const todaysLeads = dailyLeaderWindow.leadNames;
  const activeLeadName =
    selectedLeadName && todaysLeads.includes(selectedLeadName)
      ? selectedLeadName
      : todaysLeads[0] || '';

  const resolveDirectoryLeaderName = (leadName: string): string =>
    resolveLeaderDisplayName(leadName, leaders);

  const resolveLeaderPhone = (name: string): string => {
    if (!name.trim()) return '';
    return getLeaderPhone(name, leaders);
  };
  const activeLeadPhone = resolveLeaderPhone(activeLeadName);

  const adminCoordinatorContact = useMemo(
    () => ({
      name: lang === 'lo' ? 'ຜູ້ດູແລລະບົບ BTG' : 'BTG Main Admin',
      roleTitleEn: 'Volunteer Coordinator & Main Admin',
      roleTitleLo: 'ຜູ້ປະສານງານອາສາສະໝັກ ແລະ ຜູ້ດູແລລະບົບຫຼັກ',
      phone: '02098007890',
      languages: 'LA+EN' as SpokenLanguages,
    }),
    [lang],
  );

  const openEditor = () => {
    setDraftWaUrl(whatsappUrl);
    setDraftHospitalPhone(hospitalContact.phone);
    setDraftHospitalNameEn(hospitalContact.nameEn);
    setSaveMsg(null);
    setEditContactsOpen(true);
  };

  const handleSaveDirectory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaveMsg(null);
    try {
      await onSaveDirectory({
        hospitalContact: {
          ...hospitalContact,
          nameEn: draftHospitalNameEn,
          phone: draftHospitalPhone,
        },
        whatsappInviteUrl: draftWaUrl,
      });
      setSaveMsg(
        lang === 'lo'
          ? 'ອັບເດດລາຍຊື່ຕິດຕໍ່ ແລະ ລິ້ງ WhatsApp ແລ້ວ.'
          : 'Contacts & WhatsApp link updated.',
      );
      setEditContactsOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      {saveMsg && (
        <div className="rounded-xl border border-[#FB5A0A]/30 bg-[#FB5A0A]/10 px-4 py-3 text-sm text-[#111111]">
          {saveMsg}
        </div>
      )}

      {/* 1. Join WhatsApp Group & Official Facebook Page Card */}
      <section
        className={`rounded-2xl bg-white border border-neutral-200 p-6 sm:p-8 grid gap-6 items-center ${
          currentUser ? 'md:grid-cols-[1fr_auto]' : ''
        }`}
      >
        <div>
          <p className="text-xs font-semibold text-[#FB5A0A]">
            {lang === 'lo'
              ? 'ອາສາສະໝັກ Bridge the Gap ໃນລາວ'
              : 'Bridge the Gap in Laos Volunteer'}
          </p>
          {currentUser && (
            <h1 className="mt-1 text-2xl font-bold text-[#FB5A0A]">
              {copy.support.whatsappTitle}
            </h1>
          )}
          {currentUser && (
            <p className="mt-2 text-sm leading-relaxed text-neutral-700 max-w-xl">
              {copy.support.whatsappDesc}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {currentUser && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#FB5A0A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#E04D05] transition-colors whitespace-nowrap shrink-0"
              >
                <MessageCircle className="h-4 w-4" />
                {copy.support.whatsappBtn}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}

            <a
              href="https://www.facebook.com/bridgethegapinlaos"
              target="_blank"
              rel="noreferrer"
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#1877F2] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#166FE5] transition-colors whitespace-nowrap shrink-0"
            >
              <svg
                className="h-4 w-4 fill-current"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z" />
              </svg>
              {lang === 'lo'
                ? 'ເພຈ Facebook: Bridge the Gap in Laos'
                : 'Facebook: Bridge the Gap in Laos'}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            {isAdminOrLead && (
              <button
                type="button"
                onClick={openEditor}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-4 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FB5A0A]/20 whitespace-nowrap shrink-0"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                {lang === 'lo'
                  ? 'ແກ້ໄຂຂໍ້ມູນຕິດຕໍ່ ແລະ ລິ້ງ'
                  : 'Edit Contacts & Link'}
              </button>
            )}
          </div>

          <a
            href="https://www.facebook.com/bridgethegapinlaos"
            target="_blank"
            rel="noreferrer"
            className="mt-5 flex flex-col sm:flex-row items-start sm:items-center gap-3.5 rounded-xl border border-neutral-200 bg-[#FCFCFA] p-3 hover:border-blue-300 hover:bg-blue-50/40 transition-colors max-w-xl"
          >
            <img
              src="./assets/aistudio/image_27c63ab0.png"
              alt="Bridge the Gap in Laos"
              className="h-20 w-full sm:w-36 rounded-lg object-cover border border-neutral-200 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-[#111111]">
                  Bridge the Gap in Laos
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-[#1877F2] shrink-0" />
              </div>
              <p className="mt-0.5 text-xs text-neutral-700 line-clamp-2">
                {lang === 'lo'
                  ? 'ພວກເຮົາຊ່ວຍເຫຼືອຄົນເຈັບໃນລາວ ທີ່ມີຄວາມຈຳເປັນຕ້ອງໄດ້ຮັບການຜ່າຕັດປາກແວ່ງ ແລະ ເພດານໂຫວ່ ຢູ່ໂຮງໝໍມະໂຫສົດ.'
                  : 'Local support for Dutch doctors coming yearly to help Lao children suffering from cleft lips/palate at Mahosot Hospital.'}
              </p>
              <p className="mt-1 text-[11px] font-medium text-[#1877F2] truncate">
                facebook.com/bridgethegapinlaos
              </p>
            </div>
          </a>
        </div>

        {currentUser && (
          <div className="flex flex-col items-center rounded-2xl border border-neutral-200 bg-[#FCFCFA] p-4">
            <QRCodeSVG
              value={whatsappUrl}
              size={132}
              bgColor="#FCFCFA"
              fgColor="#111111"
            />
            <span className="mt-2 text-[11px] font-medium text-neutral-600">
              {lang === 'lo'
                ? 'ສະແກນເພື່ອເຂົ້າກຸ່ມ WhatsApp'
                : 'Scan to Join WhatsApp'}
            </span>
          </div>
        )}
      </section>

      {/* Admin Directory Editor */}
      {editContactsOpen && isAdminOrLead && (
        <form
          onSubmit={handleSaveDirectory}
          className="rounded-2xl bg-white border border-[#FB5A0A]/40 p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-4 border-b border-neutral-200 pb-3">
            <h2 className="text-base font-bold text-[#111111]">
              {lang === 'lo'
                ? 'ອັບເດດຂໍ້ມູນຕິດຕໍ່ ແລະ ລິ້ງກຸ່ມ WhatsApp'
                : 'Manually Update Contacts & WhatsApp Link'}
            </h2>
            <button
              type="button"
              onClick={() => setEditContactsOpen(false)}
              className="text-xs font-medium text-neutral-600 hover:text-[#111111]"
            >
              {copy.common.cancel}
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-[#111111] mb-1">
                {lang === 'lo' ? 'ລິ້ງເຊີນເຂົ້າກຸ່ມ WhatsApp' : 'WhatsApp Group Invite URL'}
              </label>
              <input
                type="url"
                required
                value={draftWaUrl}
                onChange={(e) => setDraftWaUrl(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-neutral-300 px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#111111] mb-1">
                {lang === 'lo' ? 'ເບີໂທໂຕະໂຮງໝໍ' : 'Hospital Desk Phone'}
              </label>
              <input
                type="text"
                required
                value={draftHospitalPhone}
                onChange={(e) => setDraftHospitalPhone(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-mono-tabular text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl border border-orange-200 bg-orange-50/50 px-3.5 py-2.5 text-xs text-neutral-700">
            <p className="font-semibold text-[#111111]">
              {lang === 'lo'
                ? 'ລາຍຊື່ຜູ້ນຳອາສາສະໝັກ (ຊິ້ງອັດຕະໂນມັດ)'
                : 'Volunteer Leaders Roster (Auto-Synced)'}
            </p>
            <p className="mt-0.5 text-[11px] text-neutral-600">
              {lang === 'lo'
                ? 'ລາຍຊື່ຕິດຕໍ່ຜູ້ນຳອາສາສະໝັກຊິ້ງໂດຍອັດຕະໂນມັດຈາກບັນຊີທີ່ລົງທະບຽນແລ້ວ ເຊິ່ງມີບົດບາດເປັນ ຜູ້ນຳອາສາສະໝັກ.'
                : 'Volunteer Leader cards stay automatically synced with registered user accounts whose Preferred Role is Volunteer Leader.'}
            </p>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditContactsOpen(false)}
              className="min-h-[40px] rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold text-[#111111]"
            >
              {copy.common.cancel}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
            >
              {busy
                ? lang === 'lo'
                  ? 'ກຳລັງບັນທຶກ...'
                  : 'Saving...'
                : lang === 'lo'
                  ? 'ບັນທຶກຂໍ້ມູນຕິດຕໍ່'
                  : 'Save Directory Updates'}
            </button>
          </div>
        </form>
      )}

      {/* 2. Direct Contact to Volunteer Leaders */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#FB5A0A]">
            {copy.support.leadersTitle}
          </h2>
          <button
            type="button"
            onClick={() => setShowAllLeaders((v) => !v)}
            aria-expanded={showAllLeaders}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              showAllLeaders
                ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                : 'border-neutral-300 bg-white text-[#111111] hover:bg-[#FCFCFA]'
            }`}
          >
            <Users className="h-3.5 w-3.5 text-[#FB5A0A]" />
            {showAllLeaders
              ? lang === 'lo'
                ? 'ເຊື່ອງລາຍຊື່ຜູ້ນຳທັງໝົດ'
                : 'Hide Full Lead Roster'
              : lang === 'lo'
                ? `ເບິ່ງຜູ້ນຳທັງໝົດ (${leaders.length})`
                : `View All ${leaders.length} Shift Leads`}
          </button>
        </div>

        {showAllLeaders &&
          (leaders.length === 0 ? (
            <div className="rounded-2xl bg-white border border-neutral-200 px-6 py-8 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[#FB5A0A]/10 text-[#FB5A0A]">
                <Users className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-[#111111]">
                {lang === 'lo'
                  ? 'ຍັງບໍ່ມີຜູ້ນຳອາສາສະໝັກລົງທະບຽນເທື່ອ.'
                  : 'No Volunteer Leaders registered yet.'}
              </p>
              <p className="mt-1 text-xs text-neutral-600">
                {lang === 'lo'
                  ? 'ບັດຕິດຕໍ່ຜູ້ນຳອາສາສະໝັກຈະສະແດງທີ່ນີ້ໂດຍອັດຕະໂນມັດ ເມື່ອມີບັນຊີລົງທະບຽນດ້ວຍບົດບາດ ຜູ້ນຳອາສາສະໝັກ.'
                  : 'Volunteer Leader contact cards appear here automatically once accounts register with Preferred Role = Volunteer Leader.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 rounded-2xl bg-white border border-[#FB5A0A]/30 p-5">
              {leaders.map((lead) => {
                const waDigits = formatWhatsAppNumber(lead.phone);
                return (
                  <div
                    key={waDigits || `${lead.name}-${lead.phone}`}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#FCFCFA] border border-neutral-200 px-4 py-3"
                  >
                    <div className="min-w-0">
                      {currentUser && onOpenPeerProfile ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenPeerProfile({
                              fullName: lead.name,
                              nickname: lead.nickname,
                              phone: lead.phone,
                              role: 'Volunteer Lead',
                              languages: lead.languages || 'LA+EN',
                            })
                          }
                          title={
                            lang === 'lo'
                              ? 'ກົດເພື່ອເບິ່ງໂປຣໄຟລ໌'
                              : 'Click to view profile'
                          }
                          className="block max-w-full text-left text-sm font-bold text-[#111111] hover:text-[#FB5A0A] hover:underline focus-visible:outline-none focus-visible:underline truncate cursor-pointer"
                        >
                          {lead.nickname?.trim()
                            ? `${lead.name} (${lead.nickname.trim()})`
                            : lead.name}
                        </button>
                      ) : (
                        <p className="text-sm font-bold text-[#111111] truncate">
                          {lead.nickname?.trim()
                            ? `${lead.name} (${lead.nickname.trim()})`
                            : lead.name}
                        </p>
                      )}
                      <p className="text-xs text-neutral-600">
                        {getSpokenLangLabel(lead.languages || 'LA+EN', lang)} ·{' '}
                        <span className="font-mono-tabular">{lead.phone}</span>
                      </p>
                    </div>
                    {waDigits ? (
                      <a
                        href={`https://wa.me/${waDigits}`}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-white border border-neutral-300 px-2.5 py-1 text-xs font-semibold text-[#111111] hover:bg-neutral-50 shrink-0"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-[#FB5A0A]" />
                        {lang === 'lo' ? 'ສົນທະນາ' : 'Chat'}
                      </a>
                    ) : (
                      <span
                        title={
                          lang === 'lo'
                            ? 'ບໍ່ມີເບີໂທ WhatsApp ທີ່ຖືກຕ້ອງ'
                            : 'Valid WhatsApp phone number unavailable'
                        }
                        className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-neutral-100 border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-neutral-400 cursor-not-allowed shrink-0"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        {lang === 'lo' ? 'ສົນທະນາ' : 'Chat'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

        <div className="grid gap-4 md:grid-cols-3">
          {/* Assigned Volunteer Lead(s) Card */}
          <div className="rounded-2xl bg-white border border-neutral-200 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3.5">
              {/* Header: Label + Live Timing Badge + Date */}
              <div className="border-b border-neutral-100 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#FB5A0A]">
                    {copy.support.todaysLead}
                  </p>
                  {dailyLeaderWindow.primaryShift &&
                    (() => {
                      const timing = getShiftPlanTimingMeta(
                        dailyLeaderWindow.primaryShift,
                        lang,
                        nowMs,
                      );
                      return timing.isTomorrowOnPlan ? (
                        <span className="inline-flex items-center rounded bg-[#FB5A0A] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white shrink-0">
                          {timing.badgeLabel}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-[#FB5A0A] bg-[#FB5A0A]/5 px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold text-[#FB5A0A] shrink-0">
                          <Clock className="h-3 w-3" />
                          {timing.badgeLabel}
                        </span>
                      );
                    })()}
                </div>

                <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-1.5">
                  <h3 className="text-base font-bold text-[#111111]">
                    {dailyLeaderWindow.primaryShift
                      ? formatDateWithYear(
                          dailyLeaderWindow.primaryShift.date,
                          lang,
                        )
                      : todaysLeads.map(resolveDirectoryLeaderName).join(' & ')}
                  </h3>
                  <span className="font-mono-tabular text-[11px] text-neutral-500">
                    {lang === 'lo'
                      ? 'ອັບເດດ 17:00 – 16:59'
                      : 'Daily 5:00 PM – 4:59 PM'}
                  </span>
                </div>
              </div>

              {/* Shifts List Box */}
              {dailyLeaderWindow.activeShifts.length > 0 && (
                <div className="rounded-xl border border-neutral-200 bg-[#FCFCFA] divide-y divide-neutral-200/70 overflow-hidden">
                  {dailyLeaderWindow.activeShifts.slice(0, 3).map((shift) => (
                    <button
                      key={shift.id}
                      type="button"
                      onClick={() => onOpenShiftInSchedule?.(shift)}
                      className="w-full px-3 py-2 text-left hover:bg-[#FB5A0A]/5 transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#111111] truncate">
                          {getShiftActivitiesText(shift, lang)}
                        </p>
                        <p className="font-mono-tabular text-[11px] text-neutral-600">
                          {shift.timeRange}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-[#FB5A0A] text-right shrink-0">
                        {shift.leaders
                          .map(resolveDirectoryLeaderName)
                          .join(', ') || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin')}
                      </span>
                    </button>
                  ))}
                  {dailyLeaderWindow.activeShifts.length > 3 && (
                    <p className="px-3 py-1.5 text-[11px] text-neutral-600 bg-white">
                      {lang === 'lo'
                        ? `+ອີກ ${dailyLeaderWindow.activeShifts.length - 3} ຮອບໃນວັນທີ ${dailyLeaderWindow.primaryShift ? formatDateWithYear(dailyLeaderWindow.primaryShift.date, lang) : ''}`
                        : `+${dailyLeaderWindow.activeShifts.length - 3} more shift(s) on ${dailyLeaderWindow.primaryShift ? formatDateWithYear(dailyLeaderWindow.primaryShift.date, lang) : ''}`}
                    </p>
                  )}
                </div>
              )}

              {/* Direct Contact Picker + Active Lead Phone */}
              {todaysLeads.length > 0 && activeLeadName ? (
                <div className="space-y-2">
                  {todaysLeads.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {todaysLeads.map((leadName) => {
                        const selected = leadName === activeLeadName;
                        return (
                          <button
                            key={leadName}
                            type="button"
                            onClick={() => setSelectedLeadName(leadName)}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                              selected
                                ? 'border-[#FB5A0A] bg-[#FB5A0A] text-white'
                                : 'border-neutral-200 bg-[#FCFCFA] text-[#111111] hover:border-[#FB5A0A]/50'
                            }`}
                          >
                            {resolveDirectoryLeaderName(leadName)}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[#FCFCFA] border border-neutral-200 px-3 py-2">
                    {currentUser && onOpenPeerProfile ? (
                      <button
                        type="button"
                        onClick={() => {
                          const matched = leaders.find(
                            (l) =>
                              l.name.trim().toLowerCase() ===
                                activeLeadName.trim().toLowerCase() ||
                              resolveDirectoryLeaderName(activeLeadName)
                                .trim()
                                .toLowerCase() === l.name.trim().toLowerCase(),
                          );
                          onOpenPeerProfile({
                            fullName: matched?.name || activeLeadName,
                            nickname: matched?.nickname,
                            phone: matched?.phone || activeLeadPhone || undefined,
                            role: 'Volunteer Lead',
                            languages: matched?.languages || 'LA+EN',
                            shiftId: dailyLeaderWindow.primaryShift?.id,
                          });
                        }}
                        className="text-left text-xs font-semibold text-neutral-700 hover:text-[#FB5A0A] hover:underline focus-visible:outline-none focus-visible:underline truncate cursor-pointer"
                      >
                        {resolveDirectoryLeaderName(activeLeadName)}
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-neutral-700 truncate">
                        {resolveDirectoryLeaderName(activeLeadName)}
                      </span>
                    )}
                    <span className="font-mono-tabular text-sm font-bold text-[#111111] shrink-0">
                      {activeLeadPhone || '—'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-neutral-200 bg-[#FCFCFA] px-3 py-2.5 text-xs text-neutral-600">
                  {lang === 'lo'
                    ? 'ຍັງບໍ່ມີຜູ້ນຳອາສາສະໝັກມອບໝາຍໃນຮອບນີ້ເທື່ອ. ກະລຸນາຕິດຕໍ່ຜູ້ດູແລລະບົບຫາກຕ້ອງການຄວາມຊ່ວຍເຫຼືອ.'
                    : 'No Volunteer Leader assigned to these shifts yet. Please contact the Admin if you need assistance.'}
                </div>
              )}
            </div>

            {activeLeadPhone ? (
              <div className="flex items-center gap-2 pt-1">
                <a
                  href={`tel:${activeLeadPhone.replace(/\s+/g, '')}`}
                  className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  {copy.support.callNow}
                </a>
                <a
                  href={`https://wa.me/${formatWhatsAppNumber(activeLeadPhone)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  {copy.support.whatsappChat}
                </a>
              </div>
            ) : null}
          </div>

          {/* Hospital Contact */}
          <div className="rounded-2xl bg-white border border-neutral-200 p-5 flex flex-col justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#FB5A0A]">
                {lang === 'lo' ? 'ຕິດຕໍ່ໂຕະປະຊາສຳພັນໂຮງໝໍ' : 'Hospital Desk Contact'}
              </p>
              <h3 className="mt-1 text-lg font-bold text-[#111111]">
                {lang === 'lo' ? hospitalContact.nameLo : hospitalContact.nameEn}
              </h3>
              <p className="mt-2 font-mono-tabular text-base font-bold text-[#111111]">
                {hospitalContact.phone}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`tel:${hospitalContact.phone.replace(/\s+/g, '')}`}
                className="min-h-[40px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap"
              >
                <Phone className="h-3.5 w-3.5 shrink-0" />
                {copy.support.callNow}
              </a>
              <button
                type="button"
                onClick={() => setMapModalOpen(true)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                <MapPin className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                {lang === 'lo' ? 'ແຜນທີ່' : 'View Map'}
              </button>
              <a
                href={mahosotMapUrl}
                download={MAHOSOT_MAP_DOWNLOAD_FILENAME}
                onClick={handleDownloadMapPng}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#FB5A0A] bg-orange-50 px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-orange-100 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                {downloadingMapPng
                  ? lang === 'lo'
                    ? 'ກຳລັງໂຫຼດ...'
                    : 'Downloading...'
                  : lang === 'lo'
                    ? 'ດາວໂຫຼດແຜນທີ່'
                    : 'Download Map'}
              </a>
            </div>
          </div>

          {/* Coordinator Card */}
          <div className="rounded-2xl bg-white border border-neutral-200 p-5 flex flex-col justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#FB5A0A]">
                {lang === 'lo'
                  ? 'ຜູ້ປະສານງານອາສາສະໝັກ ແລະ ຜູ້ດູແລລະບົບ'
                  : 'Volunteer Coordinator & Admin'}
              </p>
              <h3 className="mt-1 text-lg font-bold text-[#111111]">
                {adminCoordinatorContact.name}
              </h3>
              <p className="text-xs text-neutral-700">
                {lang === 'lo'
                  ? adminCoordinatorContact.roleTitleLo
                  : adminCoordinatorContact.roleTitleEn}{' '}
                ({getSpokenLangLabel(adminCoordinatorContact.languages, lang)})
              </p>
              <p className="mt-2 font-mono-tabular text-base font-bold text-[#111111]">
                {adminCoordinatorContact.phone}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`tel:${adminCoordinatorContact.phone.replace(/\s+/g, '')}`}
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
              >
                <Phone className="h-3.5 w-3.5" />
                {copy.support.callNow}
              </a>
              <a
                href={`https://wa.me/${formatWhatsAppNumber(adminCoordinatorContact.phone)}`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {copy.support.whatsappChat}
              </a>
            </div>
          </div>
        </div>
      </section>

      <HospitalMapModal
        open={mapModalOpen}
        lang={lang}
        googleMapsUrl={googleMapsUrl}
        onClose={() => setMapModalOpen(false)}
      />
    </div>
  );
};
