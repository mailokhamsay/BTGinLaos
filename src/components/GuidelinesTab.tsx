import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  FolderOpen,
  MapPin,
  Plus,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { DriveFileItem, UILanguage, VolunteerUser } from '../types/volunteer.ts';
import {
  GUIDELINE_SECTIONS,
  REGISTRATION_TASK_BRIEFS,
  type GuidelineSection,
  type TaskBrief,
} from '../data/guidelinesData.ts';
import { UI_COPY } from '../data/translations.ts';
import { listDriveFiles } from '../services/workspaceService.ts';
import { isLeadOrAdminRole } from '../utils/shiftHelpers.ts';
import { type SupportDirectoryState } from '../services/apiService.ts';
import { HospitalMapModal } from './HospitalMapModal.tsx';
import {
  checkHospitalMapPdfAvailable,
  downloadHospitalMapAsset,
  getMahosotMapImageUrl,
  getMahosotMapPdfUrl,
  MAHOSOT_MAP_DOWNLOAD_FILENAME,
  MAHOSOT_MAP_PDF_DOWNLOAD_FILENAME,
} from '../utils/hospitalMap.ts';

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
  const activeBriefs: TaskBrief[] =
    directory?.registrationBriefs && directory.registrationBriefs.length > 0
      ? directory.registrationBriefs
      : REGISTRATION_TASK_BRIEFS;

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
  const [downloadingMapPng, setDownloadingMapPng] = useState(false);
  const [downloadingMapPdf, setDownloadingMapPdf] = useState(false);
  const [mapPdfAvailable, setMapPdfAvailable] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveDocs, setDriveDocs] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const mahosotMapUrl = getMahosotMapImageUrl();
  const mahosotMapPdfUrl = getMahosotMapPdfUrl();

  useEffect(() => {
    let active = true;
    void checkHospitalMapPdfAvailable().then((available) => {
      if (active) setMapPdfAvailable(available);
    });
    return () => {
      active = false;
    };
  }, []);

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

  const handleDownloadMapPdf = async (
    e: React.MouseEvent<HTMLAnchorElement>,
  ) => {
    e.preventDefault();
    if (downloadingMapPdf) return;
    setDownloadingMapPdf(true);
    try {
      await downloadHospitalMapAsset({ format: 'pdf' });
    } finally {
      setDownloadingMapPdf(false);
    }
  };

  // Admin inline link editor state
  const [editLinksOpen, setEditLinksOpen] = useState(false);
  const [draftMapUrl, setDraftMapUrl] = useState(customMapUrl);
  const [draftGoogleMapsUrl, setDraftGoogleMapsUrl] = useState(googleMapsUrl);
  const [draftDriveDocsUrl, setDraftDriveDocsUrl] = useState(customDriveDocsUrl);
  const [linksBusy, setLinksBusy] = useState(false);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [linksSavedMsg, setLinksSavedMsg] = useState<string | null>(null);

  // Admin / Lead inline edit state for Guideline Sections
  const [editMode, setEditMode] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [draftSecTitleEn, setDraftSecTitleEn] = useState('');
  const [draftSecTitleLo, setDraftSecTitleLo] = useState('');
  const [draftSecSubEn, setDraftSecSubEn] = useState('');
  const [draftSecSubLo, setDraftSecSubLo] = useState('');
  const [editingItemKey, setEditingItemKey] = useState<{
    sectionId: string;
    itemId: string;
  } | null>(null);
  const [draftItemEn, setDraftItemEn] = useState('');
  const [draftItemLo, setDraftItemLo] = useState('');
  const [newItemSectionId, setNewItemSectionId] = useState<string | null>(null);
  const [newItemEn, setNewItemEn] = useState('');
  const [newItemLo, setNewItemLo] = useState('');
  const [busy, setBusy] = useState(false);
  const [guidelinesError, setGuidelinesError] = useState<string | null>(null);

  // Admin / Lead inline edit state for Registration Day Task Briefs
  const [editBriefsMode, setEditBriefsMode] = useState(false);
  const [editingBriefId, setEditingBriefId] = useState<string | null>(null);
  const [addingBrief, setAddingBrief] = useState(false);
  const [draftBriefRoleEn, setDraftBriefRoleEn] = useState('');
  const [draftBriefRoleLo, setDraftBriefRoleLo] = useState('');
  const [draftBriefLangNeed, setDraftBriefLangNeed] = useState('LA / LA+EN');
  const [draftBriefSummaryEn, setDraftBriefSummaryEn] = useState('');
  const [draftBriefSummaryLo, setDraftBriefSummaryLo] = useState('');
  const [draftBriefRespEn, setDraftBriefRespEn] = useState('');
  const [draftBriefRespLo, setDraftBriefRespLo] = useState('');
  const [briefsBusy, setBriefsBusy] = useState(false);
  const [briefsError, setBriefsError] = useState<string | null>(null);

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

  const startEditSection = (section: GuidelineSection) => {
    setEditingSectionId(section.id);
    setDraftSecTitleEn(section.titleEn);
    setDraftSecTitleLo(section.titleLo);
    setDraftSecSubEn(section.subtitleEn);
    setDraftSecSubLo(section.subtitleLo);
    setGuidelinesError(null);
  };

  const handleSaveSectionMeta = async (sectionId: string) => {
    const cleanTitleEn = draftSecTitleEn.trim();
    const cleanTitleLo = draftSecTitleLo.trim();
    if (!cleanTitleEn && !cleanTitleLo) return;
    setBusy(true);
    setGuidelinesError(null);
    try {
      const next = activeSections.map((sec) =>
        sec.id === sectionId
          ? {
              ...sec,
              titleEn: cleanTitleEn || cleanTitleLo,
              titleLo: cleanTitleLo || cleanTitleEn,
              subtitleEn: draftSecSubEn.trim() || draftSecSubLo.trim(),
              subtitleLo: draftSecSubLo.trim() || draftSecSubEn.trim(),
            }
          : sec,
      );
      await onSaveGuidelines(next);
      setEditingSectionId(null);
      setLinksSavedMsg(
        lang === 'lo'
          ? 'ອັບເດດຫົວຂໍ້ຄູ່ມືອາສາແລ້ວ.'
          : 'Guideline section updated.',
      );
    } catch (err) {
      setGuidelinesError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດອັບເດດຄູ່ມືໄດ້.'
            : 'Failed to update guideline section.',
      );
    } finally {
      setBusy(false);
    }
  };

  const startEditItem = (sectionId: string, item: { id: string; en: string; lo: string }) => {
    setEditingItemKey({ sectionId, itemId: item.id });
    setDraftItemEn(item.en);
    setDraftItemLo(item.lo);
    setGuidelinesError(null);
  };

  const handleSaveEditedItem = async () => {
    if (!editingItemKey) return;
    const cleanEn = draftItemEn.trim();
    const cleanLo = draftItemLo.trim();
    if (!cleanEn && !cleanLo) return;
    setBusy(true);
    setGuidelinesError(null);
    try {
      const next = activeSections.map((sec) =>
        sec.id === editingItemKey.sectionId
          ? {
              ...sec,
              items: sec.items.map((it) =>
                it.id === editingItemKey.itemId
                  ? {
                      ...it,
                      en: cleanEn || cleanLo,
                      lo: cleanLo || cleanEn,
                    }
                  : it,
              ),
            }
          : sec,
      );
      await onSaveGuidelines(next);
      setEditingItemKey(null);
      setLinksSavedMsg(
        lang === 'lo'
          ? 'ອັບເດດລາຍການຄູ່ມືອາສາແລ້ວ.'
          : 'Guideline rule updated.',
      );
    } catch (err) {
      setGuidelinesError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດອັບເດດລາຍການໄດ້.'
            : 'Failed to update guideline item.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddChecklistItem = async (sectionId: string) => {
    const cleanEn = newItemEn.trim();
    const cleanLo = newItemLo.trim();
    if (!cleanEn && !cleanLo) return;
    setBusy(true);
    setGuidelinesError(null);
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
      setLinksSavedMsg(
        lang === 'lo' ? 'ເພີ່ມລາຍການຄູ່ມືແລ້ວ.' : 'Guideline rule added.',
      );
    } catch (err) {
      setGuidelinesError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດບັນທຶກລາຍການໄດ້.'
            : 'Failed to add guideline item.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteChecklistItem = async (sectionId: string, itemId: string) => {
    setBusy(true);
    setGuidelinesError(null);
    try {
      const next = activeSections.map((sec) =>
        sec.id === sectionId
          ? { ...sec, items: sec.items.filter((it) => it.id !== itemId) }
          : sec,
      );
      await onSaveGuidelines(next);
      if (
        editingItemKey?.sectionId === sectionId &&
        editingItemKey?.itemId === itemId
      ) {
        setEditingItemKey(null);
      }
    } catch (err) {
      setGuidelinesError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດລຶບລາຍການໄດ້.'
            : 'Failed to remove guideline item.',
      );
    } finally {
      setBusy(false);
    }
  };

  const startEditBrief = (brief: TaskBrief) => {
    setAddingBrief(false);
    setEditingBriefId(brief.id);
    setOpenBriefId(brief.id);
    setDraftBriefRoleEn(brief.roleEn);
    setDraftBriefRoleLo(brief.roleLo);
    setDraftBriefLangNeed(brief.languageNeed);
    setDraftBriefSummaryEn(brief.summaryEn);
    setDraftBriefSummaryLo(brief.summaryLo);
    setDraftBriefRespEn(brief.responsibilitiesEn.join('\n'));
    setDraftBriefRespLo(brief.responsibilitiesLo.join('\n'));
    setBriefsError(null);
  };

  const startAddBrief = () => {
    setEditingBriefId(null);
    setAddingBrief(true);
    setDraftBriefRoleEn('');
    setDraftBriefRoleLo('');
    setDraftBriefLangNeed('LA / LA+EN');
    setDraftBriefSummaryEn('');
    setDraftBriefSummaryLo('');
    setDraftBriefRespEn('');
    setDraftBriefRespLo('');
    setBriefsError(null);
  };

  const handleSaveBrief = async (e: React.FormEvent) => {
    e.preventDefault();
    const roleEn = draftBriefRoleEn.trim();
    const roleLo = draftBriefRoleLo.trim();
    if (!roleEn && !roleLo) return;

    const respEn = draftBriefRespEn
      .split('\n')
      .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
      .filter(Boolean);
    const respLo = draftBriefRespLo
      .split('\n')
      .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
      .filter(Boolean);

    const updatedBrief: TaskBrief = {
      id: editingBriefId || `brief-${Date.now()}`,
      roleEn: roleEn || roleLo,
      roleLo: roleLo || roleEn,
      languageNeed: draftBriefLangNeed.trim() || 'LA / LA+EN',
      summaryEn: draftBriefSummaryEn.trim() || draftBriefSummaryLo.trim(),
      summaryLo: draftBriefSummaryLo.trim() || draftBriefSummaryEn.trim(),
      responsibilitiesEn: respEn.length > 0 ? respEn : respLo,
      responsibilitiesLo: respLo.length > 0 ? respLo : respEn,
    };

    setBriefsBusy(true);
    setBriefsError(null);
    try {
      const nextBriefs = editingBriefId
        ? activeBriefs.map((b) => (b.id === editingBriefId ? updatedBrief : b))
        : [...activeBriefs, updatedBrief];
      await onSaveDirectory({ registrationBriefs: nextBriefs });
      setEditingBriefId(null);
      setAddingBrief(false);
      setOpenBriefId(updatedBrief.id);
      setLinksSavedMsg(
        lang === 'lo'
          ? 'ອັບເດດລາຍລະອຽດໜ້າວຽກມື້ລົງທະບຽນແລ້ວ.'
          : 'Registration Day task brief updated.',
      );
    } catch (err) {
      setBriefsError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດບັນທຶກໜ້າວຽກໄດ້.'
            : 'Failed to save task brief.',
      );
    } finally {
      setBriefsBusy(false);
    }
  };

  const handleDeleteBrief = async (briefId: string) => {
    if (activeBriefs.length <= 1) return;
    setBriefsBusy(true);
    setBriefsError(null);
    try {
      const nextBriefs = activeBriefs.filter((b) => b.id !== briefId);
      await onSaveDirectory({ registrationBriefs: nextBriefs });
      if (editingBriefId === briefId) setEditingBriefId(null);
      if (openBriefId === briefId) setOpenBriefId(nextBriefs[0]?.id || null);
      setLinksSavedMsg(
        lang === 'lo'
          ? 'ລຶບລາຍການໜ້າວຽກມື້ລົງທະບຽນແລ້ວ.'
          : 'Task brief removed.',
      );
    } catch (err) {
      setBriefsError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດລຶບລາຍການໄດ້.'
            : 'Failed to delete task brief.',
      );
    } finally {
      setBriefsBusy(false);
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
          <div className="space-y-3">
            <div>
              <p className="text-xs font-semibold text-[#FB5A0A]">
                {copy.locationBadge}
              </p>
              <h2 className="mt-1 text-lg font-bold text-[#111111]">
                {lang === 'lo'
                  ? 'ແຜນທີ່ ໂຮງໝໍ ມະໂຫສົດ'
                  : 'Map of Mahosot Hospital'}
              </h2>
              <p className="mt-1 text-sm text-neutral-700">
                {lang === 'lo'
                  ? 'ເບິ່ງແຜນທີ່ໂຮງໝໍມະໂຫສົດສະບັບອັບເດດ: ໂຊນ A/B/C/D, ບ່ອນຈອດລົດ (P), ທາງເຂົ້າ-ອອກ ແລະ ລະຫັດ QR ແຜນທີ່ອອນລາຍ.'
                  : 'Updated Mahosot Hospital visual map with Zones A–D, Car/Bike Parking (P), entrances, and Online Map QR code.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setMapModalOpen(true)}
              className="group relative block w-full overflow-hidden rounded-xl border border-neutral-200 bg-white text-left focus:outline-none focus:ring-2 focus:ring-[#FB5A0A]"
              aria-label={
                lang === 'lo'
                  ? 'ຄລິກເພື່ອຂະຫຍາຍແຜນທີ່ ໂຮງໝໍ ມະໂຫສົດ'
                  : 'Click to zoom and preview Map of Mahosot Hospital'
              }
            >
              <img
                src={mahosotMapUrl}
                alt={
                  lang === 'lo'
                    ? 'ແຜນທີ່ ໂຮງໝໍ ມະໂຫສົດ — Bridge the Gap in Laos'
                    : 'Map of Mahosot Hospital — Bridge the Gap in Laos'
                }
                loading="lazy"
                className="block w-full max-h-56 object-contain bg-white transition-transform duration-200 group-hover:scale-[1.01]"
              />
              <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-[#111111]/80 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm backdrop-blur-xs group-hover:bg-[#FB5A0A] transition-colors">
                <ZoomIn className="h-3.5 w-3.5" />
                {lang === 'lo' ? 'ຄລິກເພື່ອຂະຫຍາຍ' : 'Zoom / Preview'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMapModalOpen(true)}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#E04D05] whitespace-nowrap shrink-0"
            >
              <MapPin className="h-4 w-4 shrink-0" />
              {copy.guidelines.seeMap}
            </button>

            <a
              href={mahosotMapUrl}
              download={MAHOSOT_MAP_DOWNLOAD_FILENAME}
              onClick={handleDownloadMapPng}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A] bg-orange-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#111111] hover:bg-orange-100 whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="h-4 w-4 text-[#FB5A0A] shrink-0" />
              {downloadingMapPng
                ? lang === 'lo'
                  ? 'ກຳລັງດາວໂຫຼດ...'
                  : 'Downloading...'
                : lang === 'lo'
                  ? 'ດາວໂຫຼດແຜນທີ່'
                  : 'Download Map'}
            </a>

            {mapPdfAvailable && (
              <a
                href={mahosotMapPdfUrl}
                download={MAHOSOT_MAP_PDF_DOWNLOAD_FILENAME}
                onClick={handleDownloadMapPdf}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                {downloadingMapPdf
                  ? lang === 'lo'
                    ? 'ກຳລັງດາວໂຫຼດ...'
                    : 'Downloading...'
                  : 'PDF'}
              </a>
            )}

            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noreferrer"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
            >
              Google Maps
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>

            {customMapUrl && (
              <a
                href={customMapUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                {lang === 'lo' ? 'ລິ້ງແຜນທີ່ເພີ່ມເຕີມ' : 'Map Link'}
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            )}

            {isAdminOrLead && (
              <button
                type="button"
                onClick={openLinksEditor}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FB5A0A]/20 whitespace-nowrap shrink-0"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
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
        {activeSections.map((section) => {
          const isEditingThisSection = editingSectionId === section.id;
          const showItemControls = isAdminOrLead && (editMode || isEditingThisSection);
          return (
            <section
              key={section.id}
              className="rounded-2xl bg-white border border-neutral-200 p-6"
            >
              {isEditingThisSection && isAdminOrLead ? (
                <div className="space-y-2.5 rounded-xl border border-[#FB5A0A]/40 bg-[#FCFCFA] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#FB5A0A]">
                      {lang === 'lo'
                        ? 'ແກ້ໄຂຫົວຂໍ້ໝວດຄູ່ມື'
                        : 'Edit Section Title & Subtitle'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingSectionId(null)}
                      className="text-xs font-medium text-neutral-600 hover:text-[#111111]"
                    >
                      {copy.common.cancel}
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={draftSecTitleEn}
                      onChange={(e) => setDraftSecTitleEn(e.target.value)}
                      placeholder={lang === 'lo' ? 'ຫົວຂໍ້ (EN)' : 'Title (English)'}
                      className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={draftSecTitleLo}
                      onChange={(e) => setDraftSecTitleLo(e.target.value)}
                      placeholder={lang === 'lo' ? 'ຫົວຂໍ້ (ລາວ)' : 'Title (Lao)'}
                      className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={draftSecSubEn}
                      onChange={(e) => setDraftSecSubEn(e.target.value)}
                      placeholder={
                        lang === 'lo' ? 'ຄຳອະທິບາຍຍ່ອຍ (EN)' : 'Subtitle (English)'
                      }
                      className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={draftSecSubLo}
                      onChange={(e) => setDraftSecSubLo(e.target.value)}
                      placeholder={
                        lang === 'lo' ? 'ຄຳອະທິບາຍຍ່ອຍ (ລາວ)' : 'Subtitle (Lao)'
                      }
                      className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        busy || (!draftSecTitleEn.trim() && !draftSecTitleLo.trim())
                      }
                      onClick={() => void handleSaveSectionMeta(section.id)}
                      className="min-h-[34px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {busy
                        ? lang === 'lo'
                          ? 'ກຳລັງບັນທຶກ...'
                          : 'Saving...'
                        : lang === 'lo'
                          ? 'ອັບເດດຫົວຂໍ້'
                          : 'Save Update'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSectionId(null)}
                      className="min-h-[34px] rounded-lg border border-neutral-300 bg-white px-3 py-1 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA]"
                    >
                      {copy.common.cancel}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#111111]">
                      {lang === 'lo' ? section.titleLo : section.titleEn}
                    </h2>
                    <p className="mt-1 text-xs text-neutral-600">
                      {lang === 'lo' ? section.subtitleLo : section.subtitleEn}
                    </p>
                  </div>
                  {isAdminOrLead && (
                    <button
                      type="button"
                      onClick={() => startEditSection(section)}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] shrink-0"
                      title={lang === 'lo' ? 'ແກ້ໄຂ / ອັບເດດໝວດນີ້' : 'Edit / Update section'}
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                      {lang === 'lo' ? 'ແກ້ໄຂ' : 'Edit'}
                    </button>
                  )}
                </div>
              )}

              {guidelinesError && isEditingThisSection && (
                <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800">
                  {guidelinesError}
                </p>
              )}

              <div className="mt-4 divide-y divide-neutral-100">
                {section.items.map((item) => {
                  const isEditingThisItem =
                    editingItemKey?.sectionId === section.id &&
                    editingItemKey?.itemId === item.id;
                  return (
                    <div key={item.id} className="py-3.5">
                      {isEditingThisItem && isAdminOrLead ? (
                        <div className="space-y-2 rounded-xl border border-[#FB5A0A]/40 bg-[#FCFCFA] p-3">
                          <textarea
                            rows={2}
                            value={draftItemEn}
                            onChange={(e) => setDraftItemEn(e.target.value)}
                            placeholder={
                              lang === 'lo'
                                ? 'ຂໍ້ຄວາມພາສາອັງກິດ (EN)'
                                : 'Guideline rule (English)'
                            }
                            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                          />
                          <textarea
                            rows={2}
                            value={draftItemLo}
                            onChange={(e) => setDraftItemLo(e.target.value)}
                            placeholder={
                              lang === 'lo'
                                ? 'ຂໍ້ຄວາມພາສາລາວ (LO)'
                                : 'Guideline rule (Lao)'
                            }
                            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={
                                busy || (!draftItemEn.trim() && !draftItemLo.trim())
                              }
                              onClick={() => void handleSaveEditedItem()}
                              className="min-h-[34px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {busy
                                ? lang === 'lo'
                                  ? 'ກຳລັງອັບເດດ...'
                                  : 'Updating...'
                                : lang === 'lo'
                                  ? 'ບັນທຶກການອັບເດດ'
                                  : 'Update'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingItemKey(null)}
                              className="min-h-[34px] rounded-lg border border-neutral-300 bg-white px-3 py-1 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA]"
                            >
                              {copy.common.cancel}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <p className="flex-1 text-sm leading-relaxed text-[#111111]">
                            {lang === 'lo' ? item.lo : item.en}
                          </p>

                          {showItemControls && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => startEditItem(section.id, item)}
                                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#111111] hover:bg-orange-50 hover:text-[#FB5A0A]"
                                title={
                                  lang === 'lo'
                                    ? 'ແກ້ໄຂລາຍການນີ້'
                                    : 'Edit / update item'
                                }
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleDeleteChecklistItem(section.id, item.id)
                                }
                                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"
                                title={
                                  lang === 'lo'
                                    ? 'ລຶບລາຍການນີ້'
                                    : 'Remove guideline item'
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {showItemControls && (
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
          );
        })}
      </div>

      {/* Registration Day Task Briefs */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111111]">
              {copy.support.briefsTitle}
            </h2>
            <p className="mt-1 text-sm text-neutral-700">
              {lang === 'lo'
                ? 'ກົດເບິ່ງລາຍລະອຽດໜ້າວຽກແຕ່ລະໂຕະສຳລັບມື້ລົງທະບຽນ.'
                : 'Expand each role below to review responsibilities before Registration Day.'}
            </p>
          </div>
          {isAdminOrLead && (
            <div className="flex flex-wrap items-center gap-2">
              {editBriefsMode && (
                <button
                  type="button"
                  onClick={startAddBrief}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {lang === 'lo' ? 'ເພີ່ມໜ້າວຽກ' : 'Add Brief'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditBriefsMode((v) => !v);
                  setEditingBriefId(null);
                  setAddingBrief(false);
                  setBriefsError(null);
                }}
                className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  editBriefsMode
                    ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                    : 'border-neutral-300 bg-white text-[#111111] hover:bg-[#FCFCFA]'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                {editBriefsMode
                  ? lang === 'lo'
                    ? 'ສຳເລັດການແກ້ໄຂ'
                    : 'Done Editing'
                  : lang === 'lo'
                    ? 'ແກ້ໄຂ / ອັບເດດໜ້າວຽກ'
                    : 'Edit / Update'}
              </button>
            </div>
          )}
        </div>

        {briefsError && (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {briefsError}
          </p>
        )}

        {isAdminOrLead && addingBrief && (
          <form
            onSubmit={handleSaveBrief}
            className="mt-4 rounded-xl border border-[#FB5A0A]/40 bg-[#FCFCFA] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#FB5A0A]">
                {lang === 'lo'
                  ? 'ເພີ່ມລາຍລະອຽດໜ້າວຽກມື້ລົງທະບຽນໃໝ່'
                  : 'Add New Registration Day Task Brief'}
              </h3>
              <button
                type="button"
                onClick={() => setAddingBrief(false)}
                className="text-xs font-medium text-neutral-600 hover:text-[#111111]"
              >
                {copy.common.cancel}
              </button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                required
                value={draftBriefRoleEn}
                onChange={(e) => setDraftBriefRoleEn(e.target.value)}
                placeholder={lang === 'lo' ? 'ຊື່ໜ້າວຽກ (EN) *' : 'Role Name (English) *'}
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              <input
                type="text"
                value={draftBriefRoleLo}
                onChange={(e) => setDraftBriefRoleLo(e.target.value)}
                placeholder={lang === 'lo' ? 'ຊື່ໜ້າວຽກ (ລາວ)' : 'Role Name (Lao)'}
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              <input
                type="text"
                value={draftBriefLangNeed}
                onChange={(e) => setDraftBriefLangNeed(e.target.value)}
                placeholder={
                  lang === 'lo' ? 'ພາສາທີ່ຕ້ອງການ (ເຊັ່ນ LA+EN)' : 'Language Need (e.g. LA+EN)'
                }
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={draftBriefSummaryEn}
                onChange={(e) => setDraftBriefSummaryEn(e.target.value)}
                placeholder={lang === 'lo' ? 'ຄຳອະທິບາຍຫຍໍ້ (EN)' : 'Summary (English)'}
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              <input
                type="text"
                value={draftBriefSummaryLo}
                onChange={(e) => setDraftBriefSummaryLo(e.target.value)}
                placeholder={lang === 'lo' ? 'ຄຳອະທິບາຍຫຍໍ້ (ລາວ)' : 'Summary (Lao)'}
                className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <textarea
                rows={4}
                value={draftBriefRespEn}
                onChange={(e) => setDraftBriefRespEn(e.target.value)}
                placeholder={
                  lang === 'lo'
                    ? 'ໜ້າທີ່ຮັບຜິດຊອບ (EN — 1 ຂໍ້ຕໍ່ 1 ແຖວ)'
                    : 'Responsibilities (English — one item per line)'
                }
                className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              <textarea
                rows={4}
                value={draftBriefRespLo}
                onChange={(e) => setDraftBriefRespLo(e.target.value)}
                placeholder={
                  lang === 'lo'
                    ? 'ໜ້າທີ່ຮັບຜິດຊອບ (ລາວ — 1 ຂໍ້ຕໍ່ 1 ແຖວ)'
                    : 'Responsibilities (Lao — one item per line)'
                }
                className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={briefsBusy || (!draftBriefRoleEn.trim() && !draftBriefRoleLo.trim())}
                className="min-h-[36px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {briefsBusy
                  ? lang === 'lo'
                    ? 'ກຳລັງບັນທຶກ...'
                    : 'Saving...'
                  : lang === 'lo'
                    ? 'ບັນທຶກໜ້າວຽກ'
                    : 'Save Task Brief'}
              </button>
              <button
                type="button"
                onClick={() => setAddingBrief(false)}
                className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA]"
              >
                {copy.common.cancel}
              </button>
            </div>
          </form>
        )}

        <div className="mt-4 divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
          {activeBriefs.map((brief) => {
            const isOpen = openBriefId === brief.id;
            const isEditingThisBrief = editingBriefId === brief.id;
            return (
              <div key={brief.id} className="bg-white">
                <div className="flex items-center justify-between gap-2 px-5 py-4 hover:bg-[#FCFCFA] transition-colors">
                  <button
                    type="button"
                    onClick={() => setOpenBriefId(isOpen ? null : brief.id)}
                    className="flex-1 min-h-[42px] flex items-center justify-between gap-4 text-left"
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

                  {isAdminOrLead && editBriefsMode && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={briefsBusy}
                        onClick={() => startEditBrief(brief)}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A]"
                        title={lang === 'lo' ? 'ແກ້ໄຂ / ອັບເດດ' : 'Edit / Update'}
                      >
                        <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                        {lang === 'lo' ? 'ແກ້ໄຂ' : 'Edit'}
                      </button>
                      {activeBriefs.length > 1 && (
                        <button
                          type="button"
                          disabled={briefsBusy}
                          onClick={() => void handleDeleteBrief(brief.id)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"
                          title={lang === 'lo' ? 'ລຶບໜ້າວຽກນີ້' : 'Delete task brief'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {isEditingThisBrief && isAdminOrLead ? (
                  <form
                    onSubmit={handleSaveBrief}
                    className="border-t border-[#FB5A0A]/30 bg-[#FCFCFA] px-5 py-4 space-y-3"
                  >
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#111111] mb-1">
                          {lang === 'lo' ? 'ຊື່ໜ້າວຽກ (EN)' : 'Role Name (English)'}
                        </label>
                        <input
                          type="text"
                          required
                          value={draftBriefRoleEn}
                          onChange={(e) => setDraftBriefRoleEn(e.target.value)}
                          className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#111111] mb-1">
                          {lang === 'lo' ? 'ຊື່ໜ້າວຽກ (ລາວ)' : 'Role Name (Lao)'}
                        </label>
                        <input
                          type="text"
                          value={draftBriefRoleLo}
                          onChange={(e) => setDraftBriefRoleLo(e.target.value)}
                          className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#111111] mb-1">
                          {lang === 'lo' ? 'ພາສາທີ່ຕ້ອງການ' : 'Language Need'}
                        </label>
                        <input
                          type="text"
                          value={draftBriefLangNeed}
                          onChange={(e) => setDraftBriefLangNeed(e.target.value)}
                          className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#111111] mb-1">
                          {lang === 'lo' ? 'ຄຳອະທິບາຍຫຍໍ້ (EN)' : 'Summary (English)'}
                        </label>
                        <input
                          type="text"
                          value={draftBriefSummaryEn}
                          onChange={(e) => setDraftBriefSummaryEn(e.target.value)}
                          className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#111111] mb-1">
                          {lang === 'lo' ? 'ຄຳອະທິບາຍຫຍໍ້ (ລາວ)' : 'Summary (Lao)'}
                        </label>
                        <input
                          type="text"
                          value={draftBriefSummaryLo}
                          onChange={(e) => setDraftBriefSummaryLo(e.target.value)}
                          className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#111111] mb-1">
                          {lang === 'lo'
                            ? 'ໜ້າທີ່ຮັບຜິດຊອບ (EN — 1 ຂໍ້ຕໍ່ 1 ແຖວ)'
                            : 'Responsibilities (English — one per line)'}
                        </label>
                        <textarea
                          rows={4}
                          value={draftBriefRespEn}
                          onChange={(e) => setDraftBriefRespEn(e.target.value)}
                          className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#111111] mb-1">
                          {lang === 'lo'
                            ? 'ໜ້າທີ່ຮັບຜິດຊອບ (ລາວ — 1 ຂໍ້ຕໍ່ 1 ແຖວ)'
                            : 'Responsibilities (Lao — one per line)'}
                        </label>
                        <textarea
                          rows={4}
                          value={draftBriefRespLo}
                          onChange={(e) => setDraftBriefRespLo(e.target.value)}
                          className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={
                          briefsBusy ||
                          (!draftBriefRoleEn.trim() && !draftBriefRoleLo.trim())
                        }
                        className="min-h-[36px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {briefsBusy
                          ? lang === 'lo'
                            ? 'ກຳລັງອັບເດດ...'
                            : 'Updating...'
                          : lang === 'lo'
                            ? 'ບັນທຶກການອັບເດດ'
                            : 'Save Update'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBriefId(null)}
                        className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA]"
                      >
                        {copy.common.cancel}
                      </button>
                    </div>
                  </form>
                ) : (
                  isOpen && (
                    <div className="border-t border-neutral-200 bg-[#FCFCFA] px-5 py-4 text-xs text-[#111111]">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <p className="font-semibold text-[#111111]">
                          {lang === 'lo'
                            ? 'ໜ້າທີ່ຮັບຜິດຊອບຫຼັກ'
                            : 'Key Responsibilities'}
                        </p>
                        {isAdminOrLead && !editBriefsMode && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditBriefsMode(true);
                              startEditBrief(brief);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FB5A0A] hover:text-[#E04D05]"
                          >
                            <Edit3 className="h-3 w-3" />
                            {lang === 'lo' ? 'ແກ້ໄຂ / ອັບເດດ' : 'Edit / Update'}
                          </button>
                        )}
                      </div>
                      <ul className="space-y-1.5 leading-relaxed text-neutral-800">
                        {(lang === 'lo'
                          ? brief.responsibilitiesLo
                          : brief.responsibilitiesEn
                        ).map((r, i) => (
                          <li key={i}>• {r}</li>
                        ))}
                      </ul>
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Zoomable Mahosot Hospital Visual Map Lightbox */}
      <HospitalMapModal
        open={mapModalOpen}
        lang={lang}
        googleMapsUrl={googleMapsUrl}
        onClose={() => setMapModalOpen(false)}
      />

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
