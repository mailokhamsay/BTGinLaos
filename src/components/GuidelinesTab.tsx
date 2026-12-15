import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  FileText,
  FolderOpen,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { DriveFileItem, UILanguage, VolunteerUser } from '../types/volunteer.ts';
import {
  GUIDELINE_SECTIONS,
  REGISTRATION_TASK_BRIEFS,
  type GuidelineSection,
} from '../data/guidelinesData.ts';
import { UI_COPY } from '../data/translations.ts';
import { listDriveFiles } from '../services/workspaceService.ts';
import { isLeadOrAdminRole } from '../utils/shiftHelpers.ts';
import { type SupportDirectoryState } from '../services/apiService.ts';

const DEFAULT_GOOGLE_MAPS_URL =
  'https://www.google.com/maps/search/?api=1&query=Mahosot+Hospital+Vientiane+Laos';

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}

interface GuidelinesTabProps {
  lang: UILanguage;
  currentUser: VolunteerUser | null;
  guidelines: GuidelineSection[];
  directory?: SupportDirectoryState;
  workspaceToken: string | null;
  onSaveGuidelines: (next: GuidelineSection[]) => Promise<void>;
  onSaveDirectory: (next: Partial<SupportDirectoryState>) => Promise<void>;
  onOpenSettings: () => void;
}

export const GuidelinesTab: React.FC<GuidelinesTabProps> = ({
  lang,
  currentUser,
  guidelines,
  directory,
  workspaceToken,
  onSaveGuidelines,
  onSaveDirectory,
  onOpenSettings,
}) => {
  const copy = UI_COPY[lang];
  const isAdminOrLead = isLeadOrAdminRole(currentUser?.preferredRole);
  const activeSections = guidelines.length ? guidelines : GUIDELINE_SECTIONS;

  const customMapUrl = isSafeHttpUrl(directory?.hospitalMapUrl)
    ? directory!.hospitalMapUrl!.trim()
    : '';
  const googleMapsUrl = isSafeHttpUrl(directory?.googleMapsUrl)
    ? directory!.googleMapsUrl!.trim()
    : DEFAULT_GOOGLE_MAPS_URL;
  const customDriveDocsUrl = isSafeHttpUrl(directory?.driveDocsUrl)
    ? directory!.driveDocsUrl!.trim()
    : '';

  const [openBriefId, setOpenBriefId] = useState<string | null>('reg-desk');
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveDocs, setDriveDocs] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Admin inline link editor state
  const [editLinksOpen, setEditLinksOpen] = useState(false);
  const [draftMapUrl, setDraftMapUrl] = useState(customMapUrl);
  const [draftGoogleMapsUrl, setDraftGoogleMapsUrl] = useState(googleMapsUrl);
  const [draftDriveDocsUrl, setDraftDriveDocsUrl] = useState(customDriveDocsUrl);
  const [linksBusy, setLinksBusy] = useState(false);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [linksSavedMsg, setLinksSavedMsg] = useState<string | null>(null);

  // Admin inline edit state
  const [editMode, setEditMode] = useState(false);
  const [newItemSectionId, setNewItemSectionId] = useState<string | null>(null);
  const [newItemEn, setNewItemEn] = useState('');
  const [newItemLo, setNewItemLo] = useState('');
  const [busy, setBusy] = useState(false);

  const openLinksEditor = () => {
    setDraftMapUrl(customMapUrl);
    setDraftGoogleMapsUrl(googleMapsUrl);
    setDraftDriveDocsUrl(customDriveDocsUrl);
    setLinksError(null);
    setLinksSavedMsg(null);
    setEditLinksOpen(true);
  };

  const handleSaveLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedMap = draftMapUrl.trim();
    const trimmedGoogle = draftGoogleMapsUrl.trim();
    const trimmedDrive = draftDriveDocsUrl.trim();

    if (trimmedMap && !isSafeHttpUrl(trimmedMap)) {
      setLinksError(
        lang === 'lo'
          ? 'ລິ້ງແຜນທີ່ຕ້ອງຂຶ້ນຕົ້ນດ້ວຍ https:// ຫຼື http://'
          : 'Map link must start with https:// or http://',
      );
      return;
    }
    if (trimmedGoogle && !isSafeHttpUrl(trimmedGoogle)) {
      setLinksError(
        lang === 'lo'
          ? 'ລິ້ງ Google Maps ຕ້ອງຂຶ້ນຕົ້ນດ້ວຍ https:// ຫຼື http://'
          : 'Google Maps link must start with https:// or http://',
      );
      return;
    }
    if (trimmedDrive && !isSafeHttpUrl(trimmedDrive)) {
      setLinksError(
        lang === 'lo'
          ? 'ລິ້ງ Google Drive ຕ້ອງຂຶ້ນຕົ້ນດ້ວຍ https:// ຫຼື http://'
          : 'Google Drive link must start with https:// or http://',
      );
      return;
    }

    setLinksBusy(true);
    setLinksError(null);
    try {
      await onSaveDirectory({
        hospitalMapUrl: trimmedMap,
        googleMapsUrl: trimmedGoogle || DEFAULT_GOOGLE_MAPS_URL,
        driveDocsUrl: trimmedDrive,
      });
      setLinksSavedMsg(
        lang === 'lo'
          ? 'ບັນທຶກການອັບເດດລິ້ງແຜນທີ່ ແລະ ເອກະສານແລ້ວ.'
          : 'Map & Google Drive links updated.',
      );
      setEditLinksOpen(false);
    } catch (err) {
      setLinksError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດບັນທຶກລິ້ງໄດ້.'
            : 'Failed to save links.',
      );
    } finally {
      setLinksBusy(false);
    }
  };

  const handleOpenDriveDocs = async () => {
    setDriveModalOpen(true);
    if (!workspaceToken) return;
    setDriveLoading(true);
    setDriveError(null);
    try {
      const files = await listDriveFiles();
      setDriveDocs(files);
    } catch (err) {
      setDriveError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດໂຫຼດໄຟລ໌ຈາກ Google Drive ໄດ້.'
            : 'Unable to load Drive files.',
      );
    } finally {
      setDriveLoading(false);
    }
  };

  const handleAddChecklistItem = async (sectionId: string) => {
    const cleanEn = newItemEn.trim();
    const cleanLo = newItemLo.trim();
    if (!cleanEn && !cleanLo) return;
    setBusy(true);
    try {
      const next = activeSections.map((sec) =>
        sec.id === sectionId
          ? {
              ...sec,
              items: [
                ...sec.items,
                {
                  id: `custom-${Date.now()}`,
                  en: cleanEn || cleanLo,
                  lo: cleanLo || cleanEn,
                },
              ],
            }
          : sec,
      );
      await onSaveGuidelines(next);
      setNewItemEn('');
      setNewItemLo('');
      setNewItemSectionId(null);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteChecklistItem = async (sectionId: string, itemId: string) => {
    setBusy(true);
    try {
      const next = activeSections.map((sec) =>
        sec.id === sectionId
          ? { ...sec, items: sec.items.filter((it) => it.id !== itemId) }
          : sec,
      );
      await onSaveGuidelines(next);
    } finally {
      setBusy(false);
    }
  };

  const formatBriefLanguageNeed = (raw: string) => {
    if (lang === 'en') return raw;
    if (raw.includes('LA+EN')) return 'ລາວ + ອັງກິດ';
    if (raw.includes('LA')) return 'ພາສາລາວ';
    return raw;
  };

  return (
    <div className="space-y-6">
      {linksSavedMsg && (
        <div className="rounded-xl border border-[#FB5A0A]/30 bg-[#FB5A0A]/10 px-4 py-2.5 text-xs sm:text-sm font-medium text-[#111111]">
          {linksSavedMsg}
        </div>
      )}

      {/* Top Quick Action Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl bg-white border border-neutral-200 p-6 flex flex-col justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#FB5A0A]">
              {copy.locationBadge}
            </p>
            <h2 className="mt-1 text-lg font-bold text-[#111111]">
              {copy.guidelines.seeMap}
            </h2>
            <p className="mt-1 text-sm text-neutral-700">
              {lang === 'lo'
                ? 'ເບິ່ງແຜນຜັງຊັ້ນ 4 ໂຊນ A (ພະແນກສັນຍະກຳ), ຫ້ອງ 9/10 ແລະ ຈຸດຕ້ອນຮັບ.'
                : 'View the 4th Floor Zone A Surgery Wing floor plan, Room 9/10 toy storage, and nurse reception.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {customMapUrl ? (
              <a
                href={customMapUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#FB5A0A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#E04D05] whitespace-nowrap shrink-0"
              >
                <MapPin className="h-4 w-4" />
                {copy.guidelines.seeMap}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setMapModalOpen(true)}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#FB5A0A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#E04D05] whitespace-nowrap shrink-0"
              >
                <MapPin className="h-4 w-4" />
                {copy.guidelines.seeMap}
              </button>
            )}
            {customMapUrl && (
              <button
                type="button"
                onClick={() => setMapModalOpen(true)}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                {lang === 'lo' ? 'ແຜນຜັງຊັ້ນ 4' : '4F Floor Plan'}
              </button>
            )}
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-medium text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
            >
              Google Maps
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {isAdminOrLead && (
              <button
                type="button"
                onClick={openLinksEditor}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FB5A0A]/20 whitespace-nowrap shrink-0"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                {lang === 'lo' ? 'ແກ້ໄຂລິ້ງ' : 'Edit Link'}
              </button>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-neutral-200 p-6 flex flex-col justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#FB5A0A]">
              {lang === 'lo'
                ? 'ຄູ່ມືພາກສະໜາມ ແລະ ເອກະສານ Google Drive'
                : 'Field Reference & Google Drive Docs'}
            </p>
            <h2 className="mt-1 text-lg font-bold text-[#111111]">
              {copy.guidelines.todoBtn}
            </h2>
            <p className="mt-1 text-sm text-neutral-700">
              {lang === 'lo'
                ? 'ອ່ານຄຳແນະນຳສຳລັບອາສາສະໝັກດ້ານລຸ່ມ ຫຼື ເປີດເອກະສານຄູ່ມືທີມໃນ Google Drive.'
                : 'Review volunteer instructions below or open shared team manuals stored in Google Drive.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {customDriveDocsUrl ? (
              <a
                href={customDriveDocsUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:border-[#FB5A0A] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-4 w-4 text-[#FB5A0A]" />
                {lang === 'lo' ? 'ເອກະສານ Google Drive' : 'Drive Documents'}
                <ExternalLink className="h-3.5 w-3.5 text-neutral-500" />
              </a>
            ) : (
              <button
                type="button"
                onClick={handleOpenDriveDocs}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-4 w-4 text-[#FB5A0A]" />
                {lang === 'lo' ? 'ເອກະສານ Google Drive' : 'Drive Documents'}
              </button>
            )}
            {customDriveDocsUrl && workspaceToken && (
              <button
                type="button"
                onClick={handleOpenDriveDocs}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                {lang === 'lo' ? 'ເປີດລາຍການໄຟລ໌' : 'Browse Files'}
              </button>
            )}
            {isAdminOrLead && (
              <button
                type="button"
                onClick={openLinksEditor}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FB5A0A]/20 whitespace-nowrap shrink-0"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                {lang === 'lo' ? 'ແກ້ໄຂລິ້ງ' : 'Edit Link'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Admin Inline Editor for Map & Google Drive Links */}
      {editLinksOpen && isAdminOrLead && (
        <form
          onSubmit={handleSaveLinks}
          className="rounded-2xl bg-white border border-[#FB5A0A]/40 p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-4 border-b border-neutral-200 pb-3">
            <h2 className="text-sm sm:text-base font-bold text-[#111111]">
              {lang === 'lo'
                ? 'ແກ້ໄຂ ແລະ ອັບເດດລິ້ງແຜນທີ່ ແລະ Google Drive'
                : 'Edit & Update Hospital Map & Google Drive Links'}
            </h2>
            <button
              type="button"
              onClick={() => setEditLinksOpen(false)}
              className="text-xs font-medium text-neutral-600 hover:text-[#111111]"
            >
              {copy.common.cancel}
            </button>
          </div>

          {linksError && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {linksError}
            </p>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-[#111111] mb-1">
                {lang === 'lo'
                  ? 'ລິ້ງປຸ່ມ "ເບິ່ງແຜນທີ່" (ທາງເລືອກ)'
                  : 'See Map Button Link (optional)'}
              </label>
              <input
                type="url"
                value={draftMapUrl}
                onChange={(e) => setDraftMapUrl(e.target.value)}
                placeholder="https://..."
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-neutral-500">
                {lang === 'lo'
                  ? 'ປະວ່າງໄວ້ເພື່ອໃຊ້ແຜນຜັງຊັ້ນ 4 ໃນແອັບ.'
                  : 'Leave blank to open the built-in 4F floor plan modal.'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#111111] mb-1">
                {lang === 'lo' ? 'ລິ້ງ Google Maps' : 'Google Maps Link'}
              </label>
              <input
                type="url"
                value={draftGoogleMapsUrl}
                onChange={(e) => setDraftGoogleMapsUrl(e.target.value)}
                placeholder="https://maps.google.com/..."
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#111111] mb-1">
                {lang === 'lo'
                  ? 'ລິ້ງເອກະສານ Google Drive'
                  : 'Google Drive Documents Link'}
              </label>
              <input
                type="url"
                value={draftDriveDocsUrl}
                onChange={(e) => setDraftDriveDocsUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-neutral-500">
                {lang === 'lo'
                  ? 'ເປີດລິ້ງໂຟນເດີ ຫຼື ເອກະສານໂດຍກົງເມື່ອກົດ.'
                  : 'Opens this shared folder or document directly when clicked.'}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditLinksOpen(false)}
              className="min-h-[38px] rounded-lg border border-neutral-300 px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
            >
              {copy.common.cancel}
            </button>
            <button
              type="submit"
              disabled={linksBusy}
              className="min-h-[38px] rounded-lg bg-[#FB5A0A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-60"
            >
              {linksBusy
                ? lang === 'lo'
                  ? 'ກຳລັງບັນທຶກ...'
                  : 'Saving...'
                : lang === 'lo'
                  ? 'ບັນທຶກລິ້ງ'
                  : 'Save Links'}
            </button>
          </div>
        </form>
      )}

      {/* Volunteer Guidelines Header */}
      <div className="rounded-2xl bg-white border border-neutral-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#111111]">
              {copy.guidelines.title}
            </h1>
            <p className="mt-1 text-sm text-neutral-700">{copy.guidelines.subtitle}</p>
          </div>
          {isAdminOrLead && (
            <button
              type="button"
              onClick={() => setEditMode((v) => !v)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                editMode
                  ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                  : 'border-neutral-300 bg-white text-[#111111] hover:bg-[#FCFCFA]'
              }`}
            >
              <Edit3 className="h-3.5 w-3.5" />
              {editMode
                ? lang === 'lo'
                  ? 'ສຳເລັດການແກ້ໄຂ'
                  : 'Done Editing'
                : lang === 'lo'
                  ? 'ແກ້ໄຂຄູ່ມືອາສາ'
                  : 'Edit Guidelines'}
            </button>
          )}
        </div>
      </div>

      {/* Structured Sections — strictly follows active UI language */}
      <div className="grid gap-6 lg:grid-cols-2">
        {activeSections.map((section) => (
          <section
            key={section.id}
            className="rounded-2xl bg-white border border-neutral-200 p-6"
          >
            <h2 className="text-lg font-bold text-[#111111]">
              {lang === 'lo' ? section.titleLo : section.titleEn}
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              {lang === 'lo' ? section.subtitleLo : section.subtitleEn}
            </p>

            <div className="mt-4 divide-y divide-neutral-100">
              {section.items.map((item) => (
                <div
                  key={item.id}
                  className="py-3.5 flex items-start justify-between gap-2"
                >
                  <p className="flex-1 text-sm leading-relaxed text-[#111111]">
                    {lang === 'lo' ? item.lo : item.en}
                  </p>

                  {editMode && isAdminOrLead && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteChecklistItem(section.id, item.id)}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50 shrink-0"
                      title={lang === 'lo' ? 'ລຶບລາຍການນີ້' : 'Remove guideline item'}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {editMode && isAdminOrLead && (
              <div className="mt-3 pt-3 border-t border-neutral-200">
                {newItemSectionId === section.id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={newItemEn}
                      onChange={(e) => setNewItemEn(e.target.value)}
                      placeholder={
                        lang === 'lo'
                          ? 'ຄຳແນະນຳໃໝ່ (ສະບັບພາສາອັງກິດ)'
                          : 'New guideline rule (English version)'
                      }
                      className="w-full min-h-[38px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newItemLo}
                      onChange={(e) => setNewItemLo(e.target.value)}
                      placeholder={
                        lang === 'lo'
                          ? 'ຄຳແນະນຳໃໝ່ (ສະບັບພາສາລາວ)'
                          : 'New guideline rule (Lao version)'
                      }
                      className="w-full min-h-[38px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || (!newItemEn.trim() && !newItemLo.trim())}
                        onClick={() => handleAddChecklistItem(section.id)}
                        className="min-h-[36px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {lang === 'lo' ? 'ບັນທຶກຄຳແນະນຳ' : 'Save Rule'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewItemSectionId(null)}
                        className="min-h-[36px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA]"
                      >
                        {copy.common.cancel}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setNewItemSectionId(section.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FB5A0A] hover:text-[#E04D05]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {lang === 'lo' ? 'ເພີ່ມລາຍການຄຳແນະນຳ' : 'Add Checklist Item'}
                  </button>
                )}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Registration Day Task Briefs */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-6">
        <h2 className="text-lg font-bold text-[#111111]">
          {copy.support.briefsTitle}
        </h2>
        <p className="mt-1 text-sm text-neutral-700">
          {lang === 'lo'
            ? 'ກົດເບິ່ງລາຍລະອຽດໜ້າວຽກແຕ່ລະໂຕະສຳລັບມື້ລົງທະບຽນ.'
            : 'Expand each role below to review responsibilities before Registration Day.'}
        </p>

        <div className="mt-4 divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
          {REGISTRATION_TASK_BRIEFS.map((brief) => {
            const isOpen = openBriefId === brief.id;
            return (
              <div key={brief.id} className="bg-white">
                <button
                  type="button"
                  onClick={() => setOpenBriefId(isOpen ? null : brief.id)}
                  className="w-full min-h-[54px] flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[#FCFCFA] transition-colors"
                  aria-expanded={isOpen}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#111111]">
                        {lang === 'lo' ? brief.roleLo : brief.roleEn}
                      </span>
                      <span aria-hidden="true" className="text-neutral-300">
                        ·
                      </span>
                      <span className="text-xs font-medium text-[#FB5A0A]">
                        {formatBriefLanguageNeed(brief.languageNeed)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-700">
                      {lang === 'lo' ? brief.summaryLo : brief.summaryEn}
                    </p>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-5 w-5 text-neutral-600 shrink-0" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-neutral-600 shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="border-t border-neutral-200 bg-[#FCFCFA] px-5 py-4 text-xs text-[#111111]">
                    <p className="font-semibold text-[#111111] mb-2">
                      {lang === 'lo' ? 'ໜ້າທີ່ຮັບຜິດຊອບຫຼັກ' : 'Key Responsibilities'}
                    </p>
                    <ul className="space-y-1.5 leading-relaxed text-neutral-800">
                      {(lang === 'lo'
                        ? brief.responsibilitiesLo
                        : brief.responsibilitiesEn
                      ).map((r, i) => (
                        <li key={i}>• {r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Embedded Map Modal */}
      {mapModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="map-modal-title"
        >
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-neutral-200 shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="map-modal-title" className="text-lg font-bold text-[#111111]">
                  {lang === 'lo'
                    ? 'ໂຮງໝໍມະໂຫສົດ — ຕຶກໃໝ່, ຊັ້ນ 4, ໂຊນ A (ພະແນກສັນຍະກຳ)'
                    : 'Mahosot Hospital — 4th Floor, Zone A (Department of Surgery)'}
                </h3>
                <p className="mt-0.5 text-xs text-neutral-600">
                  {lang === 'lo'
                    ? 'ຈຸດຕ້ອນຮັບພະຍາບານ, ຫ້ອງເກັບເຄື່ອງຫຼິ້ນ 9/10 ແລະ ເຂດຫຼິ້ນເດັກນ້ອຍ'
                    : 'Nurse reception desk, Room 9/10 toy storage, and children play zone'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMapModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111]"
                aria-label={copy.common.close}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-neutral-200 bg-[#FCFCFA]">
              <img
                src="./src/assets/images/mahosot_floorplan_diagram_1796637980722.jpg"
                alt={
                  lang === 'lo'
                    ? 'ແຜນຜັງໂຮງໝໍມະໂຫສົດ ຊັ້ນ 4 ໂຊນ A'
                    : 'Mahosot Hospital 4th Floor Zone A Floor Plan'
                }
                referrerPolicy="no-referrer"
                className="w-full object-contain max-h-[460px]"
              />
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs text-neutral-800">
              <div className="rounded-xl bg-[#FCFCFA] border border-neutral-200 p-3">
                <p className="font-semibold text-[#111111]">
                  {lang === 'lo' ? 'ຈຸດຕ້ອນຮັບ ແລະ ໂຕະພະຍາບານ' : 'Reception & Nurse Desk'}
                </p>
                <p className="mt-1">
                  {lang === 'lo'
                    ? 'ເຊັນໃບລົງຊື່ເຂົ້າຮ່ວມ, ຮັບກະແຈຫ້ອງ 10 ແລະ ປ້າຍອາສາ.'
                    : 'Sign attendance sheet, collect Room 10 key & badges.'}
                </p>
              </div>
              <div className="rounded-xl bg-[#FCFCFA] border border-neutral-200 p-3">
                <p className="font-semibold text-[#111111]">
                  {lang === 'lo' ? 'ຫ້ອງເກັບເຄື່ອງ 9 / 10' : 'Room 9 / Room 10 Storage'}
                </p>
                <p className="mt-1">
                  {lang === 'lo'
                    ? 'ກ່ອງເຄື່ອງຫຼິ້ນສີດຳ, ເສື່ອປູຫຼິ້ນທີ່ສະອາດ ແລະ ອຸປະກອນສິລະປະ.'
                    : 'Black toy box, clean volunteer play mats, art supplies.'}
                </p>
              </div>
              <div className="rounded-xl bg-[#FCFCFA] border border-neutral-200 p-3">
                <p className="font-semibold text-[#111111]">
                  {lang === 'lo' ? 'ເຂດຫຼິ້ນເດັກນ້ອຍ' : 'Children Play Zone'}
                </p>
                <p className="mt-1">
                  {lang === 'lo'
                    ? 'ຮັກສາເຄື່ອງຫຼິ້ນໃນເຂດເສື່ອໂຊນ A ແລະ ທຳຄວາມສະອາດຫຼັງຈົບຮອບ.'
                    : 'Keep toys inside Zone A mat area; sanitize after shift.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Google Drive Documents Modal */}
      {driveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl bg-white border border-neutral-200 shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#111111]">
                  {lang === 'lo'
                    ? 'ເອກະສານອາສາສະໝັກໃນ Google Drive'
                    : 'Google Drive Volunteer Documents'}
                </h3>
                <p className="mt-0.5 text-xs text-neutral-600">
                  {lang === 'lo'
                    ? 'ເຂົ້າເຖິງແຜນຜັງໂຮງໝໍ, ໄຟລ໌ PDF ຄູ່ມື ແລະ ລາຍການກວດສອບອາສາ.'
                    : 'Access hospital maps, orientation PDFs, and volunteer checklists in Drive.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDriveModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111]"
                aria-label={copy.common.close}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!workspaceToken ? (
              <div className="mt-4 rounded-xl bg-[#FCFCFA] border border-neutral-200 p-5 text-center">
                <p className="text-sm text-neutral-700">
                  {currentUser
                    ? lang === 'lo'
                      ? 'ກະລຸນາເຂົ້າສູ່ລະບົບດ້ວຍ Google ໃນໜ້າການຕັ້ງຄ່າ ເພື່ອເປີດແຜນຜັງ ແລະ ເອກະສານໃນ Google Drive.'
                      : 'Sign in with Google inside Settings to browse your Google Drive maps and volunteer docs.'
                    : lang === 'lo'
                      ? 'ກະລຸນາເຂົ້າສູ່ລະບົບກ່ອນ ເພື່ອເຂົ້າເຖິງການຕັ້ງຄ່າ ແລະ ເອກະສານ Google Drive.'
                      : 'Please sign in first to access Google Workspace Settings and Drive documents.'}
                </p>
                {currentUser && (
                  <button
                    type="button"
                    onClick={() => {
                      setDriveModalOpen(false);
                      onOpenSettings();
                    }}
                    className="mt-3 min-h-[40px] rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
                  >
                    {lang === 'lo'
                      ? 'ເປີດການຕັ້ງຄ່າ Google Sheets & Drive'
                      : 'Open Google Workspace Settings'}
                  </button>
                )}
              </div>
            ) : driveLoading ? (
              <p className="mt-6 text-center text-sm text-neutral-600">
                {lang === 'lo'
                  ? 'ກຳລັງໂຫຼດໄຟລ໌ຈາກ Google Drive...'
                  : 'Loading Google Drive files...'}
              </p>
            ) : driveError ? (
              <p className="mt-4 rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                {driveError}
              </p>
            ) : (
              <div className="mt-4 max-h-72 overflow-y-auto divide-y divide-neutral-100 rounded-xl border border-neutral-200">
                {driveDocs.length === 0 ? (
                  <p className="p-6 text-center text-xs text-neutral-600">
                    {lang === 'lo'
                      ? 'ບໍ່ພົບໄຟລ໌ໃນ Google Drive.'
                      : 'No files found in Google Drive.'}
                  </p>
                ) : (
                  driveDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="h-4 w-4 text-[#FB5A0A] shrink-0" />
                        <span className="font-medium text-[#111111] truncate">
                          {doc.name}
                        </span>
                      </div>
                      {doc.webViewLink && doc.webViewLink.startsWith('https://') && (
                        <a
                          href={doc.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#FB5A0A] hover:text-[#E04D05] shrink-0"
                        >
                          {lang === 'lo' ? 'ເປີດ' : 'Open'}{' '}
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
