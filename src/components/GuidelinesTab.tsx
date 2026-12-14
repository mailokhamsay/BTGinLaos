import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  FileText,
  FolderOpen,
  MapPin,
  Plus,
  RotateCcw,
  Square,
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

interface GuidelinesTabProps {
  lang: UILanguage;
  currentUser: VolunteerUser | null;
  guidelines: GuidelineSection[];
  workspaceToken: string | null;
  onSaveGuidelines: (next: GuidelineSection[]) => Promise<void>;
  onOpenSettings: () => void;
}

export const GuidelinesTab: React.FC<GuidelinesTabProps> = ({
  lang,
  currentUser,
  guidelines,
  workspaceToken,
  onSaveGuidelines,
  onOpenSettings,
}) => {
  const copy = UI_COPY[lang];
  const isAdminOrLead = isLeadOrAdminRole(currentUser?.preferredRole);
  const activeSections = guidelines.length ? guidelines : GUIDELINE_SECTIONS;

  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [guideLangMode, setGuideLangMode] = useState<'both' | 'en' | 'lo'>('both');
  const [openBriefId, setOpenBriefId] = useState<string | null>('reg-desk');
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveDocs, setDriveDocs] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Admin inline edit state
  const [editMode, setEditMode] = useState(false);
  const [newItemSectionId, setNewItemSectionId] = useState<string | null>(null);
  const [newItemEn, setNewItemEn] = useState('');
  const [newItemLo, setNewItemLo] = useState('');
  const [busy, setBusy] = useState(false);

  const totalItems = useMemo(
    () => activeSections.reduce((acc, sec) => acc + sec.items.length, 0),
    [activeSections],
  );

  const completedCount = useMemo(
    () => Object.values(checkedIds).filter(Boolean).length,
    [checkedIds],
  );

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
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
      setDriveError(err instanceof Error ? err.message : 'Unable to load Drive files.');
    } finally {
      setDriveLoading(false);
    }
  };

  const handleAddChecklistItem = async (sectionId: string) => {
    if (!newItemEn.trim()) return;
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
                  en: newItemEn.trim(),
                  lo: newItemLo.trim() || newItemEn.trim(),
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

  return (
    <div className="space-y-6">
      {/* Top Quick Action Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-orange-700">
              Mahosot Hospital · New Building · 4F · Zone A
            </p>
            <h2 className="mt-1 text-lg font-bold text-[#0F2942]">
              {copy.guidelines.seeMap}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {lang === 'lo'
                ? 'ເບິ່ງແຜນຜັງຊັ້ນ 4 ໂຊນ A (ພະແນກສັນຍະກຳ), ຫ້ອງ 9/10 ແລະ ຈຸດຕ້ອນຮັບ.'
                : 'View the 4th Floor Zone A Surgery Wing floor plan, Room 9/10 toy storage, and nurse reception.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMapModalOpen(true)}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-orange-700 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-800 whitespace-nowrap shrink-0"
            >
              <MapPin className="h-4 w-4" />
              {copy.guidelines.seeMap}
            </button>
            <a
              href="https://www.google.com/maps/search/?api=1&query=Mahosot+Hospital+Vientiane+Laos"
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-[#0F2942] hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Google Maps
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-orange-700">
              Bilingual Field Reference & Google Drive Docs
            </p>
            <h2 className="mt-1 text-lg font-bold text-[#0F2942]">
              {copy.guidelines.todoBtn}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {lang === 'lo'
                ? 'ສະຫຼັບພາສາຄູ່ມືອາສາ ຫຼື ເປີດເອກະສານຄູ່ມືຈາກ Google Drive.'
                : 'Toggle English/Lao view below or open team manuals stored in Google Drive.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex items-center rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'both', label: 'EN + ລາວ' },
                  { id: 'en', label: 'EN' },
                  { id: 'lo', label: 'ລາວ' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setGuideLangMode(m.id)}
                  className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                    guideLangMode === m.id
                      ? 'bg-white text-[#0F2942] shadow-xs'
                      : 'text-slate-600 hover:text-[#0F2942]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleOpenDriveDocs}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-4 w-4 text-orange-600" />
              Drive Documents
            </button>
          </div>
        </div>
      </div>

      {/* Checklist Progress Bar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#0F2942]">
              {copy.guidelines.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">{copy.guidelines.subtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            {isAdminOrLead && (
              <button
                type="button"
                onClick={() => setEditMode((v) => !v)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  editMode
                    ? 'border-orange-600 bg-orange-50 text-orange-800'
                    : 'border-slate-300 bg-white text-[#0F2942]'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                {editMode ? 'Done Editing' : 'Admin: Edit Checklist'}
              </button>
            )}
            <div className="text-right">
              <p className="text-xs text-slate-500">{copy.guidelines.progressLabel}</p>
              <p className="font-mono-tabular text-base font-bold text-orange-700">
                {completedCount}/{totalItems}
              </p>
            </div>
            {completedCount > 0 && (
              <button
                type="button"
                onClick={() => setCheckedIds({})}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-orange-600 transition-all duration-200"
            style={{
              width: `${totalItems ? Math.round((completedCount / totalItems) * 100) : 0}%`,
            }}
          />
        </div>
      </div>

      {/* Structured Sections */}
      <div className="grid gap-6 lg:grid-cols-2">
        {activeSections.map((section) => (
          <section
            key={section.id}
            className="rounded-2xl bg-white border border-slate-200 p-6"
          >
            <h2 className="text-lg font-bold text-[#0F2942]">
              {guideLangMode === 'lo' ? section.titleLo : section.titleEn}
            </h2>
            {guideLangMode === 'both' && (
              <p className="text-sm font-medium text-orange-700">{section.titleLo}</p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              {guideLangMode === 'lo' ? section.subtitleLo : section.subtitleEn}
            </p>

            <div className="mt-4 divide-y divide-slate-100">
              {section.items.map((item) => {
                const checked = Boolean(checkedIds[item.id]);
                return (
                  <div
                    key={item.id}
                    className="py-3.5 flex items-start justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(item.id)}
                      className="flex-1 flex items-start gap-3 text-left hover:bg-slate-50/70 rounded-lg px-2 -mx-2 py-1 transition-colors min-h-[44px]"
                    >
                      {checked ? (
                        <CheckSquare className="h-5 w-5 text-orange-600 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="h-5 w-5 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-1">
                        {(guideLangMode === 'both' || guideLangMode === 'en') && (
                          <p
                            className={`text-sm leading-relaxed ${
                              checked ? 'line-through text-slate-400' : 'text-[#0F2942]'
                            }`}
                          >
                            {item.en}
                          </p>
                        )}
                        {(guideLangMode === 'both' || guideLangMode === 'lo') && (
                          <p
                            className={`text-xs leading-relaxed ${
                              checked ? 'line-through text-slate-400' : 'text-slate-600'
                            }`}
                          >
                            {item.lo}
                          </p>
                        )}
                      </div>
                    </button>

                    {editMode && isAdminOrLead && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteChecklistItem(section.id, item.id)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50 shrink-0"
                        title="Remove checklist item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {editMode && isAdminOrLead && (
              <div className="mt-3 pt-3 border-t border-slate-100">
                {newItemSectionId === section.id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={newItemEn}
                      onChange={(e) => setNewItemEn(e.target.value)}
                      placeholder="New guideline rule (English)"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={newItemLo}
                      onChange={(e) => setNewItemLo(e.target.value)}
                      placeholder="ຄຳແນະນຳໃໝ່ (ພາສາລາວ)"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || !newItemEn.trim()}
                        onClick={() => handleAddChecklistItem(section.id)}
                        className="min-h-[36px] rounded-lg bg-orange-700 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Save Rule
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewItemSectionId(null)}
                        className="min-h-[36px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setNewItemSectionId(section.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700 hover:text-orange-900"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Checklist Item
                  </button>
                )}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Registration Day Task Briefs */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <h2 className="text-lg font-bold text-[#0F2942]">
          {copy.support.briefsTitle}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {lang === 'lo'
            ? 'ກົດເບິ່ງລາຍລະອຽດໜ້າວຽກແຕ່ລະໂຕະສຳລັບມື້ລົງທະບຽນ.'
            : 'Expand each role below to review responsibilities before Registration Day.'}
        </p>

        <div className="mt-4 divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
          {REGISTRATION_TASK_BRIEFS.map((brief) => {
            const isOpen = openBriefId === brief.id;
            return (
              <div key={brief.id} className="bg-white">
                <button
                  type="button"
                  onClick={() => setOpenBriefId(isOpen ? null : brief.id)}
                  className="w-full min-h-[54px] flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-50 transition-colors"
                  aria-expanded={isOpen}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(guideLangMode === 'both' || guideLangMode === 'en') && (
                        <span className="text-sm font-bold text-[#0F2942]">
                          {brief.roleEn}
                        </span>
                      )}
                      {guideLangMode === 'both' && (
                        <span aria-hidden="true" className="text-slate-300">·</span>
                      )}
                      {(guideLangMode === 'both' || guideLangMode === 'lo') && (
                        <span className="text-sm font-medium text-orange-700">
                          {brief.roleLo}
                        </span>
                      )}
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-xs text-slate-500">{brief.languageNeed}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {guideLangMode === 'lo' || (guideLangMode === 'both' && lang === 'lo')
                        ? brief.summaryLo
                        : brief.summaryEn}
                    </p>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-5 w-5 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-slate-500 shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="border-t border-slate-100 bg-[#FAF9F6] px-5 py-4 grid gap-4 sm:grid-cols-2 text-xs text-slate-700">
                    {(guideLangMode === 'both' || guideLangMode === 'en') && (
                      <div>
                        <p className="font-semibold text-[#0F2942] mb-2">
                          Key Responsibilities (EN)
                        </p>
                        <ul className="space-y-1.5 leading-relaxed">
                          {brief.responsibilitiesEn.map((r, i) => (
                            <li key={i}>• {r}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(guideLangMode === 'both' || guideLangMode === 'lo') && (
                      <div>
                        <p className="font-semibold text-[#0F2942] mb-2">
                          ໜ້າທີ່ຫຼັກ (ລາວ)
                        </p>
                        <ul className="space-y-1.5 leading-relaxed">
                          {brief.responsibilitiesLo.map((r, i) => (
                            <li key={i}>• {r}</li>
                          ))}
                        </ul>
                      </div>
                    )}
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="map-modal-title"
        >
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="map-modal-title" className="text-lg font-bold text-[#0F2942]">
                  Mahosot Hospital — 4th Floor, Zone A (Department of Surgery)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  ໂຮງໝໍມະໂຫສົດ ຕຶກໃໝ່, ຊັ້ນ 4, ໂຊນ A — ພະແນກສັນຍະກຳ (ຫ້ອງ 9/10)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMapModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
                aria-label="Close map modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-[#FAF9F6]">
              <img
                src="./src/assets/images/mahosot_floorplan_diagram_1796637980722.jpg"
                alt="Mahosot Hospital 4th Floor Zone A Floor Plan"
                referrerPolicy="no-referrer"
                className="w-full object-contain max-h-[460px]"
              />
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs text-slate-700">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="font-semibold text-[#0F2942]">Reception & Nurse Desk</p>
                <p className="mt-1">Sign attendance sheet, collect Room 10 key & badges.</p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="font-semibold text-[#0F2942]">Room 9 / Room 10 Storage</p>
                <p className="mt-1">Black toy box, clean volunteer play mats, art supplies.</p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="font-semibold text-[#0F2942]">Children Play Zone</p>
                <p className="mt-1">Keep toys inside Zone A mat area; sanitize after shift.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Google Drive Documents Modal */}
      {driveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#0F2942]">
                  Google Drive Volunteer Documents
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Access hospital maps, orientation PDFs, and volunteer checklists in Drive.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDriveModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
                aria-label="Close Drive documents"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!workspaceToken ? (
              <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 p-5 text-center">
                <p className="text-sm text-slate-700">
                  {currentUser
                    ? 'Sign in with Google inside Settings to browse your Google Drive maps and volunteer docs.'
                    : 'Please sign in first to access Google Workspace Settings and Drive documents.'}
                </p>
                {currentUser && (
                  <button
                    type="button"
                    onClick={() => {
                      setDriveModalOpen(false);
                      onOpenSettings();
                    }}
                    className="mt-3 min-h-[40px] rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800"
                  >
                    Open Google Workspace Settings
                  </button>
                )}
              </div>
            ) : driveLoading ? (
              <p className="mt-6 text-center text-sm text-slate-500">
                Loading Google Drive files...
              </p>
            ) : driveError ? (
              <p className="mt-4 rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                {driveError}
              </p>
            ) : (
              <div className="mt-4 max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                {driveDocs.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">
                    No files found in Google Drive.
                  </p>
                ) : (
                  driveDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="h-4 w-4 text-orange-600 shrink-0" />
                        <span className="font-medium text-[#0F2942] truncate">
                          {doc.name}
                        </span>
                      </div>
                      {doc.webViewLink && doc.webViewLink.startsWith('https://') && (
                        <a
                          href={doc.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:text-orange-900 shrink-0"
                        >
                          Open <ExternalLink className="h-3.5 w-3.5" />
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
