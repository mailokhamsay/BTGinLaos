import React, { useEffect, useMemo, useState } from 'react';
import {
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
  formatWhatsAppNumber,
  isLeadOrAdminRole,
  resolveLeaderDisplayName,
} from '../utils/shiftHelpers.ts';
import { type SupportDirectoryState } from '../services/apiService.ts';
import { SupportChatbot } from './SupportChatbot.tsx';

interface SupportTabProps {
  lang: UILanguage;
  shifts: ShiftSlot[];
  currentUser: VolunteerUser | null;
  directory?: SupportDirectoryState;
  onSaveDirectory: (next: Partial<SupportDirectoryState>) => Promise<void>;
}

export const SupportTab: React.FC<SupportTabProps> = ({
  lang,
  shifts,
  currentUser,
  directory,
  onSaveDirectory,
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

    const sorted = [...shifts].sort((a, b) =>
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
      setSaveMsg('Contacts & WhatsApp link updated.');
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
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-950">
          {saveMsg}
        </div>
      )}

      {/* 1. Join WhatsApp Group & Official Facebook Page Card */}
      <section
        className={`rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 grid gap-6 items-center ${
          currentUser ? 'md:grid-cols-[1fr_auto]' : ''
        }`}
      >
        <div>
          <p className="text-xs font-semibold text-orange-700">
            Bridge the Gap (BtG) Laos · Volunteer Communication
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#0F2942]">
            {copy.support.whatsappTitle}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 max-w-xl">
            {copy.support.whatsappDesc}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {currentUser && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-orange-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-800 transition-colors whitespace-nowrap shrink-0"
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
              Facebook: Bridge the Gap in Laos
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            {isAdminOrLead && (
              <button
                type="button"
                onClick={openEditor}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100 whitespace-nowrap shrink-0"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Admin: Edit Contacts & Link
              </button>
            )}
          </div>

          <a
            href="https://www.facebook.com/bridgethegapinlaos"
            target="_blank"
            rel="noreferrer"
            className="mt-5 flex flex-col sm:flex-row items-start sm:items-center gap-3.5 rounded-xl border border-slate-200 bg-[#FAF9F6] p-3 hover:border-blue-300 hover:bg-blue-50/40 transition-colors max-w-xl"
          >
            <img
              src="./assets/aistudio/image_27c63ab0.png"
              alt="Bridge the Gap in Laos Official Facebook Page"
              className="h-20 w-full sm:w-36 rounded-lg object-cover border border-slate-200 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-[#0F2942]">
                  Bridge the Gap in Laos
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-[#1877F2] shrink-0" />
              </div>
              <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">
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
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-[#FAF9F6] p-4">
            <QRCodeSVG
              value={whatsappUrl}
              size={132}
              bgColor="#FAF9F6"
              fgColor="#0F2942"
            />
            <span className="mt-2 text-[11px] font-medium text-slate-500">
              Scan to Join WhatsApp
            </span>
          </div>
        )}
      </section>

      {/* Admin Directory Editor */}
      {editContactsOpen && isAdminOrLead && (
        <form
          onSubmit={handleSaveDirectory}
          className="rounded-2xl bg-white border border-orange-200 p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-[#0F2942]">
              Admin: Manually Update Contacts & WhatsApp Link
            </h2>
            <button
              type="button"
              onClick={() => setEditContactsOpen(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                WhatsApp Group Invite URL
              </label>
              <input
                type="url"
                required
                value={draftWaUrl}
                onChange={(e) => setDraftWaUrl(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                Hospital Desk Phone
              </label>
              <input
                type="text"
                required
                value={draftHospitalPhone}
                onChange={(e) => setDraftHospitalPhone(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono-tabular"
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#0F2942]">
              Volunteer Leaders Directory
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {draftLeaders.map((lead, idx) => (
                <div
                  key={`${lead.name}-${idx}`}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-[#FAF9F6] p-2"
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
                    placeholder="Full Name"
                    className="w-28 min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs font-semibold"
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
                    placeholder="Nickname"
                    className="w-24 min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs"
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
                    className="flex-1 min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs font-mono-tabular"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraftLeaders((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded text-rose-700 hover:bg-rose-50"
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
                placeholder="New Leader Full Name"
                className="min-h-[36px] rounded-lg border border-slate-300 px-3 py-1 text-xs"
              />
              <input
                type="text"
                value={newLeaderNickname}
                onChange={(e) => setNewLeaderNickname(e.target.value)}
                placeholder="Nickname (optional)"
                className="min-h-[36px] rounded-lg border border-slate-300 px-3 py-1 text-xs"
              />
              <input
                type="text"
                value={newLeaderPhone}
                onChange={(e) => setNewLeaderPhone(e.target.value)}
                placeholder="020 xxxx xxxx"
                className="min-h-[36px] rounded-lg border border-slate-300 px-3 py-1 text-xs font-mono-tabular"
              />
              <select
                value={newLeaderLang}
                onChange={(e) => setNewLeaderLang(e.target.value as SpokenLanguages)}
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value="LA+EN">LA+EN</option>
                <option value="LA">LA</option>
              </select>
              <button
                type="button"
                onClick={handleAddDraftLeader}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-[#0F2942] hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Lead
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditContactsOpen(false)}
              className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800"
            >
              {busy ? 'Saving...' : 'Save Directory Updates'}
            </button>
          </div>
        </form>
      )}

      {/* 2. Direct Contact to Volunteer Leaders */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#0F2942]">
            {copy.support.leadersTitle}
          </h2>
          <button
            type="button"
            onClick={() => setShowAllLeaders((v) => !v)}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Users className="h-3.5 w-3.5 text-orange-600" />
            {showAllLeaders
              ? 'Hide Full Lead Roster'
              : `View All ${leaders.length} Shift Leads`}
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {/* Mailo Coordinator */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-orange-700">
                Volunteer Coordinator & Admin
              </p>
              <h3 className="mt-1 text-lg font-bold text-[#0F2942]">
                {mailoContact.nickname?.trim() || mailoContact.name}
              </h3>
              <p className="text-xs text-slate-600">
                ຜູ້ປະສານງານອາສາສະໝັກ ({mailoContact.languages})
              </p>
              <p className="mt-2 font-mono-tabular text-base font-bold text-[#0F2942]">
                {mailoContact.phone}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`tel:${mailoContact.phone.replace(/\s+/g, '')}`}
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50"
              >
                <Phone className="h-3.5 w-3.5" />
                {copy.support.callNow}
              </a>
              <a
                href={`https://wa.me/${formatWhatsAppNumber(mailoContact.phone)}`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-700 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-800"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {copy.support.whatsappChat}
              </a>
            </div>
          </div>

          {/* Hospital Contact */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-orange-700">
                Hospital Desk Contact
              </p>
              <h3 className="mt-1 text-lg font-bold text-[#0F2942]">
                {lang === 'lo' ? hospitalContact.nameLo : hospitalContact.nameEn}
              </h3>
              <p className="mt-2 font-mono-tabular text-base font-bold text-[#0F2942]">
                {hospitalContact.phone}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`tel:${hospitalContact.phone.replace(/\s+/g, '')}`}
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50"
              >
                <Phone className="h-3.5 w-3.5" />
                {copy.support.callNow}
              </a>
            </div>
          </div>

          {/* Assigned Lead for Daily / Next Shift (5:00 PM Today – 4:59 PM Tomorrow) */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-semibold text-orange-700">
                  {copy.support.todaysLead}
                </p>
                <span className="font-mono-tabular text-[11px] font-medium text-slate-500">
                  {lang === 'lo'
                    ? 'ອັບເດດ 17:00 – 16:59'
                    : 'Daily 5:00 PM – 4:59 PM'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] font-mono-tabular text-slate-500">
                {dailyLeaderWindow.matchesDailyWindow
                  ? `${dailyLeaderWindow.windowStartDate} 17:00 → ${dailyLeaderWindow.windowEndDate} 16:59`
                  : lang === 'lo'
                    ? `ຮອບຕໍ່ໄປ: ${dailyLeaderWindow.primaryShift?.date || dailyLeaderWindow.targetShiftDate} (ໜ້າຕ່າງ ${dailyLeaderWindow.windowStartDate} 17:00 → ${dailyLeaderWindow.windowEndDate} 16:59)`
                    : `Next shift: ${dailyLeaderWindow.primaryShift?.date || dailyLeaderWindow.targetShiftDate} (Window ${dailyLeaderWindow.windowStartDate} 17:00 → ${dailyLeaderWindow.windowEndDate} 16:59)`}
              </p>

              <h3 className="mt-1.5 text-lg font-bold text-[#0F2942]">
                {todaysLeads.map(resolveDirectoryLeaderName).join(' & ')}
              </h3>

              {dailyLeaderWindow.activeShifts.length > 0 && (
                <div className="mt-1.5 space-y-1">
                  {dailyLeaderWindow.activeShifts.slice(0, 3).map((shift) => (
                    <p key={shift.id} className="text-xs text-slate-600 leading-snug">
                      <span className="font-mono-tabular font-medium text-[#0F2942]">
                        {shift.date} ({shift.timeRange})
                      </span>{' '}
                      · {shift.activities.join(', ')}
                      {dailyLeaderWindow.activeShifts.length > 1 && shift.leaders.length > 0
                        ? ` · ${shift.leaders.map(resolveDirectoryLeaderName).join(', ')}`
                        : ''}
                    </p>
                  ))}
                  {dailyLeaderWindow.activeShifts.length > 3 && (
                    <p className="text-[11px] text-slate-500">
                      +{dailyLeaderWindow.activeShifts.length - 3} more shift(s) on{' '}
                      {dailyLeaderWindow.primaryShift?.date}
                    </p>
                  )}
                </div>
              )}

              {todaysLeads.length > 1 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {todaysLeads.map((leadName) => {
                    const selected = leadName === activeLeadName;
                    return (
                      <button
                        key={leadName}
                        type="button"
                        onClick={() => setSelectedLeadName(leadName)}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          selected
                            ? 'border-orange-600 bg-orange-50 text-orange-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {resolveDirectoryLeaderName(leadName)}
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="mt-2 font-mono-tabular text-base font-bold text-[#0F2942]">
                {todaysLeads.length > 1
                  ? `${resolveDirectoryLeaderName(activeLeadName)}: `
                  : ''}
                {activeLeadPhone}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`tel:${activeLeadPhone.replace(/\s+/g, '')}`}
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50"
              >
                <Phone className="h-3.5 w-3.5" />
                {copy.support.callNow}
              </a>
              <a
                href={`https://wa.me/${formatWhatsAppNumber(activeLeadPhone)}`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-700 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-800"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {copy.support.whatsappChat}
              </a>
            </div>
          </div>
        </div>

        {showAllLeaders && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 rounded-2xl bg-white border border-slate-200 p-5">
            {leaders.map((lead) => (
              <div
                key={lead.name}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#FAF9F6] border border-slate-200 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-bold text-[#0F2942]">
                    {lead.nickname?.trim() || lead.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {lead.languages} · <span className="font-mono-tabular">{lead.phone}</span>
                  </p>
                </div>
                <a
                  href={`https://wa.me/${formatWhatsAppNumber(lead.phone)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-white border border-slate-300 px-2.5 py-1 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 shrink-0"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-orange-600" />
                  Chat
                </a>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Volunteer Help & Support Chatbot */}
      <SupportChatbot lang={lang} />
    </div>
  );
};
