import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Edit3,
  ExternalLink,
  MessageCircle,
  Phone,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  LeaderContact,
  ShiftSlot,
  SpokenLanguages,
  UILanguage,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  getLeaderPhone,
  HOSPITAL_CONTACT,
  LEADER_DIRECTORY,
  WHATSAPP_GROUP_INVITE_URL,
} from '../data/initialSchedule.ts';
import { UI_COPY } from '../data/translations.ts';
import {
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

interface SupportTabProps {
  lang: UILanguage;
  shifts: ShiftSlot[];
  currentUser: VolunteerUser | null;
  directory?: SupportDirectoryState;
  onSaveDirectory: (next: Partial<SupportDirectoryState>) => Promise<void>;
  onOpenShiftInSchedule?: (shift: ShiftSlot) => void;
}

export const SupportTab: React.FC<SupportTabProps> = ({
  lang,
  shifts,
  currentUser,
  directory,
  onSaveDirectory,
  onOpenShiftInSchedule,
}) => {
  const copy = UI_COPY[lang];
  const isAdminOrLead = isLeadOrAdminRole(currentUser?.preferredRole);

  const leaders = directory?.leaders || LEADER_DIRECTORY;
  const hospitalContact = directory?.hospitalContact || HOSPITAL_CONTACT;
  const whatsappUrl = directory?.whatsappInviteUrl || WHATSAPP_GROUP_INVITE_URL;

  const [showAllLeaders, setShowAllLeaders] = useState(false);

  // Admin directory editing state
  const [editContactsOpen, setEditContactsOpen] = useState(false);
  const [draftWaUrl, setDraftWaUrl] = useState(whatsappUrl);
  const [draftHospitalPhone, setDraftHospitalPhone] = useState(hospitalContact.phone);
  const [draftHospitalNameEn, setDraftHospitalNameEn] = useState(hospitalContact.nameEn);
  const [draftLeaders, setDraftLeaders] = useState<LeaderContact[]>(leaders);
  const [newLeaderName, setNewLeaderName] = useState('');
  const [newLeaderNickname, setNewLeaderNickname] = useState('');
  const [newLeaderPhone, setNewLeaderPhone] = useState('');
  const [newLeaderLang, setNewLeaderLang] = useState<SpokenLanguages>('LA+EN');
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
    const leadNames = leadSet.size > 0 ? Array.from(leadSet) : ['Mailo'];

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
      : todaysLeads[0];

  const resolveDirectoryLeaderName = (leadName: string): string =>
    resolveLeaderDisplayName(leadName, leaders);

  const resolveLeaderPhone = (name: string): string => {
    const clean = name.trim().toLowerCase();
    const cleanFirst = clean.split(/\s+/)[0] || '';
    const matched =
      leaders.find(
        (l) =>
          l.name.trim().toLowerCase() === clean ||
          (l.nickname?.trim().toLowerCase() || '') === clean,
      ) ||
      leaders.find((l) => {
        const lLower = l.name.trim().toLowerCase();
        const lFirst = lLower.split(/\s+/)[0] || '';
        return (
          (cleanFirst.length >= 2 && lFirst === cleanFirst) ||
          lLower === cleanFirst
        );
      });
    return matched?.phone || getLeaderPhone(name);
  };
  const activeLeadPhone = resolveLeaderPhone(activeLeadName);

  const mailoContact = useMemo(
    () =>
      leaders.find((l) => {
        const lower = l.name.trim().toLowerCase();
        return (
          lower === 'mailo' ||
          lower.startsWith('mailo ') ||
          l.roleTitleEn.toLowerCase().includes('coordinator')
        );
      }) || {
        name: 'Mailo',
        roleTitleEn: 'Volunteer Coordinator',
        roleTitleLo: 'ຜູ້ປະສານງານອາສາສະໝັກ',
        phone: '02098007890',
        languages: 'LA+EN' as SpokenLanguages,
      },
    [leaders],
  );

  const openEditor = () => {
    setDraftWaUrl(whatsappUrl);
    setDraftHospitalPhone(hospitalContact.phone);
    setDraftHospitalNameEn(hospitalContact.nameEn);
    setDraftLeaders(leaders);
    setSaveMsg(null);
    setEditContactsOpen(true);
  };

  const handleSaveDirectory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaveMsg(null);
    try {
      await onSaveDirectory({
        leaders: draftLeaders,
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

  const handleAddDraftLeader = () => {
    if (!newLeaderName.trim() || !newLeaderPhone.trim()) return;
    setDraftLeaders((prev) => [
      ...prev,
      {
        name: newLeaderName.trim(),
        nickname: newLeaderNickname.trim() || undefined,
        roleTitleEn: 'Volunteer Lead',
        roleTitleLo: 'ຜູ້ນຳອາສາສະໝັກ',
        phone: newLeaderPhone.trim(),
        languages: newLeaderLang,
      },
    ]);
    setNewLeaderName('');
    setNewLeaderNickname('');
    setNewLeaderPhone('');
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
            <h1 className="mt-1 text-2xl font-bold text-[#111111]">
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

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#111111]">
              {lang === 'lo' ? 'ລາຍຊື່ຜູ້ນຳອາສາສະໝັກ' : 'Volunteer Leaders Directory'}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {draftLeaders.map((lead, idx) => (
                <div
                  key={`${lead.name}-${idx}`}
                  className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-[#FCFCFA] p-2"
                >
                  <input
                    type="text"
                    value={lead.name}
                    onChange={(e) =>
                      setDraftLeaders((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={lang === 'lo' ? 'ຊື່ເຕັມ' : 'Full Name'}
                    className="w-28 min-h-[34px] rounded border border-neutral-300 bg-white px-2 text-xs font-semibold text-[#111111]"
                  />
                  <input
                    type="text"
                    value={lead.nickname || ''}
                    onChange={(e) =>
                      setDraftLeaders((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, nickname: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={lang === 'lo' ? 'ຊື່ຫຼິ້ນ' : 'Nickname'}
                    className="w-24 min-h-[34px] rounded border border-neutral-300 bg-white px-2 text-xs text-[#111111]"
                  />
                  <input
                    type="text"
                    value={lead.phone}
                    onChange={(e) =>
                      setDraftLeaders((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, phone: e.target.value } : item,
                        ),
                      )
                    }
                    className="flex-1 min-h-[34px] rounded border border-neutral-300 bg-white px-2 text-xs font-mono-tabular text-[#111111]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraftLeaders((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded text-rose-700 hover:bg-rose-50"
                    aria-label={copy.common.remove}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <input
                type="text"
                value={newLeaderName}
                onChange={(e) => setNewLeaderName(e.target.value)}
                placeholder={lang === 'lo' ? 'ຊື່ເຕັມຜູ້ນຳໃໝ່' : 'New Leader Full Name'}
                className="min-h-[36px] rounded-lg border border-neutral-300 px-3 py-1 text-xs text-[#111111]"
              />
              <input
                type="text"
                value={newLeaderNickname}
                onChange={(e) => setNewLeaderNickname(e.target.value)}
                placeholder={lang === 'lo' ? 'ຊື່ຫຼິ້ນ (ທາງເລືອກ)' : 'Nickname (optional)'}
                className="min-h-[36px] rounded-lg border border-neutral-300 px-3 py-1 text-xs text-[#111111]"
              />
              <input
                type="text"
                value={newLeaderPhone}
                onChange={(e) => setNewLeaderPhone(e.target.value)}
                placeholder="020 xxxx xxxx"
                className="min-h-[36px] rounded-lg border border-neutral-300 px-3 py-1 text-xs font-mono-tabular text-[#111111]"
              />
              <select
                value={newLeaderLang}
                onChange={(e) => setNewLeaderLang(e.target.value as SpokenLanguages)}
                className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs text-[#111111]"
              >
                <option value="LA+EN">{getSpokenLangLabel('LA+EN', lang)}</option>
                <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
                <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
              </select>
              <button
                type="button"
                onClick={handleAddDraftLeader}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-neutral-300 px-3 py-1 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'lo' ? 'ເພີ່ມຜູ້ນຳ' : 'Add Lead'}
              </button>
            </div>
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
          <h2 className="text-lg font-bold text-[#111111]">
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

        {showAllLeaders && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 rounded-2xl bg-white border border-[#FB5A0A]/30 p-5">
            {leaders.map((lead) => (
              <div
                key={lead.name}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#FCFCFA] border border-neutral-200 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-bold text-[#111111]">
                    {lead.nickname?.trim() || lead.name}
                  </p>
                  <p className="text-xs text-neutral-600">
                    {getSpokenLangLabel(lead.languages, lang)} ·{' '}
                    <span className="font-mono-tabular">{lead.phone}</span>
                  </p>
                </div>
                <a
                  href={`https://wa.me/${formatWhatsAppNumber(lead.phone)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-white border border-neutral-300 px-2.5 py-1 text-xs font-semibold text-[#111111] hover:bg-neutral-50 shrink-0"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#FB5A0A]" />
                  {lang === 'lo' ? 'ສົນທະນາ' : 'Chat'}
                </a>
              </div>
            ))}
          </div>
        )}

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
                  <span className="text-xs font-semibold text-neutral-700 truncate">
                    {resolveDirectoryLeaderName(activeLeadName)}
                  </span>
                  <span className="font-mono-tabular text-sm font-bold text-[#111111] shrink-0">
                    {activeLeadPhone}
                  </span>
                </div>
              </div>
            </div>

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
            <div className="flex items-center gap-2">
              <a
                href={`tel:${hospitalContact.phone.replace(/\s+/g, '')}`}
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
              >
                <Phone className="h-3.5 w-3.5" />
                {copy.support.callNow}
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
                {mailoContact.nickname?.trim() || mailoContact.name}
              </h3>
              <p className="text-xs text-neutral-700">
                {lang === 'lo' ? mailoContact.roleTitleLo : mailoContact.roleTitleEn} (
                {getSpokenLangLabel(mailoContact.languages, lang)})
              </p>
              <p className="mt-2 font-mono-tabular text-base font-bold text-[#111111]">
                {mailoContact.phone}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`tel:${mailoContact.phone.replace(/\s+/g, '')}`}
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
              >
                <Phone className="h-3.5 w-3.5" />
                {copy.support.callNow}
              </a>
              <a
                href={`https://wa.me/${formatWhatsAppNumber(mailoContact.phone)}`}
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
    </div>
  );
};
