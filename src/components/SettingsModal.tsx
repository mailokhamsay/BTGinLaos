import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  KeyRound,
  LogOut,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AppsScriptConfig,
  DriveFileItem,
  ParticipationMode,
  ShiftSlot,
  SpokenLanguages,
  UILanguage,
  VolunteerRole,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  apiService,
  APPS_SCRIPT_TEMPLATE,
  type SupportDirectoryState,
} from '../services/apiService.ts';
import {
  fetchSpreadsheetMetadata,
  googleWorkspaceSignIn,
  googleWorkspaceSignOut,
  isWorkspaceAuthEnabled,
  listDriveFiles,
  syncScheduleToGoogleSheet,
} from '../services/workspaceService.ts';
import { formatFirebaseAuthError } from '../firebase.ts';
import { UI_COPY } from '../data/translations.ts';
import {
  getDisplayName,
  getModeLabel,
  getRoleLabel,
  getSpokenLangLabel,
  isLeadOrAdminRole,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { AvatarPicker, ProfileAvatar } from './ProfileAvatar.tsx';

interface SettingsModalProps {
  open: boolean;
  initialEditProfile?: boolean;
  lang: UILanguage;
  currentUser: VolunteerUser | null;
  config: AppsScriptConfig;
  shifts: ShiftSlot[];
  workspaceUser: User | null;
  workspaceToken: string | null;
  onAdminSessionLinked: (
    user: VolunteerUser,
    directory?: SupportDirectoryState,
  ) => void;
  onSaveConfig: (next: AppsScriptConfig) => void;
  onFetchAppsScript: () => Promise<void>;
  onSignOut: () => Promise<void> | void;
  onClose: () => void;
  isRolePreview?: boolean;
  onExitRolePreview?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialEditProfile = false,
  lang,
  currentUser,
  config,
  shifts,
  workspaceUser,
  workspaceToken,
  onAdminSessionLinked,
  onSaveConfig,
  onFetchAppsScript,
  onSignOut,
  onClose,
  isRolePreview = false,
  onExitRolePreview,
}) => {
  const copy = UI_COPY[lang];
  const isLo = lang === 'lo';
  const isAdmin = currentUser?.preferredRole === 'Admin';
  const isLead = isLeadOrAdminRole(currentUser?.preferredRole);
  const [webAppUrl, setWebAppUrl] = useState(config.webAppUrl);
  const [spreadsheetId, setSpreadsheetId] = useState(config.spreadsheetId);
  const [copiedCode, setCopiedCode] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveQuery, setDriveQuery] = useState('');
  const [confirmPushOpen, setConfirmPushOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editAvatarId, setEditAvatarId] = useState('');
  const [editName, setEditName] = useState('');
  const [editNickname, setEditNickname] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editLang, setEditLang] = useState<SpokenLanguages>('LA+EN');
  const [editRole, setEditRole] = useState<VolunteerRole>('Volunteer');
  const [editMode, setEditMode] = useState<ParticipationMode>('onsite');
  const [editLeadCode, setEditLeadCode] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (open && currentUser) {
      setEditAvatarId(currentUser.avatarId || '');
      setEditName(currentUser.fullName);
      setEditNickname(currentUser.nickname || '');
      setEditPhone(currentUser.phone);
      setEditEmail(currentUser.email || '');
      setEditLang(currentUser.languages);
      setEditRole(currentUser.preferredRole);
      setEditMode(currentUser.participationMode || 'onsite');
      setEditLeadCode('');
      setEditingProfile(Boolean(initialEditProfile));
      if (initialEditProfile) {
        setChangingPassword(false);
      }
      setErrorMsg(null);
      setStatusMsg(null);
    }
  }, [open, currentUser, initialEditProfile]);

  if (!open) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRolePreview) {
      setErrorMsg(
        isLo
          ? 'ທ່ານກຳລັງເບິ່ງໃນໂໝດຈຳລອງບົດບາດ. ກະລຸນາກັບໄປທີ່ມຸມມອງ Admin ກ່ອນແກ້ໄຂໂປຣໄຟລ໌ຈິງ.'
          : 'You are currently in Role Preview mode. Switch back to Admin View before editing your real Admin profile.',
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiService.updateProfile({
        fullName: editName,
        nickname: editNickname.trim(),
        phone: editPhone,
        email: editEmail,
        avatarId: editAvatarId,
        languages: editLang,
        preferredRole: editRole,
        participationMode: editMode,
        leadAccessCode:
          editRole === 'Volunteer Lead' || editRole === 'Admin'
            ? editLeadCode
            : undefined,
      });
      onAdminSessionLinked(res.user, res.directory);
      setEditingProfile(false);
      setEditLeadCode('');
      setStatusMsg(isLo ? 'ອັບເດດຂໍ້ມູນສ່ວນຕົວແລ້ວ.' : 'Profile updated.');
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ອັບເດດຂໍ້ມູນສ່ວນຕົວບໍ່ສຳເລັດ.'
            : 'Profile update failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPasswordInput !== confirmNewPasswordInput) {
      setErrorMsg(
        isLo
          ? 'ລະຫັດຜ່ານໃໝ່ທັງສອງຊ່ອງບໍ່ກົງກັນ.'
          : 'New passwords do not match.',
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiService.changePassword({
        currentPassword: currentPasswordInput || undefined,
        newPassword: newPasswordInput,
      });
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setChangingPassword(false);
      setStatusMsg(
        isLo ? 'ປ່ຽນລະຫັດຜ່ານສຳເລັດແລ້ວ.' : 'Password updated successfully.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດປ່ຽນລະຫັດຜ່ານໄດ້.'
            : 'Could not change password.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignOutClick = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleSave = () => {
    const next: AppsScriptConfig = {
      webAppUrl: webAppUrl.trim(),
      spreadsheetId: spreadsheetId.trim(),
      sheetMode: workspaceToken
        ? 'google_oauth'
        : webAppUrl.trim()
          ? 'apps_script'
          : 'preview',
    };
    onSaveConfig(next);
    setStatusMsg(
      lang === 'lo' ? 'ບັນທຶກການຕັ້ງຄ່າແລ້ວ.' : 'Connection settings saved.',
    );
    setErrorMsg(null);
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setErrorMsg(
        lang === 'lo'
          ? 'ບໍ່ສາມາດສຳເນົາໄປຍັງຄລິບບອດໄດ້.'
          : 'Could not copy to clipboard.',
      );
    }
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await googleWorkspaceSignIn();
      if (res) {
        const session = await apiService.exchangeGoogleSession(res.accessToken);
        onAdminSessionLinked(session.user, session.directory);
        setStatusMsg(
          lang === 'lo'
            ? `ເຊື່ອມຕໍ່ບັນຊີ Google ແລ້ວ: ${res.user.email || res.user.displayName} (${getRoleLabel(session.user.preferredRole, lang)})`
            : `Connected Google account: ${res.user.email || res.user.displayName} (${getRoleLabel(session.user.preferredRole, lang)})`,
        );
      }
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err, lang).message);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await googleWorkspaceSignOut();
    setDriveFiles([]);
    setStatusMsg(
      lang === 'lo'
        ? 'ຕັດການເຊື່ອມຕໍ່ບັນຊີ Google ແລ້ວ.'
        : 'Disconnected Google Workspace session.',
    );
  };

  const handleBrowseDrive = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const files = await listDriveFiles(driveQuery);
      setDriveFiles(files);
      if (files.length === 0) {
        setStatusMsg(
          lang === 'lo'
            ? 'ບໍ່ພົບໄຟລ໌ທີ່ຕົງກັນໃນ Google Drive.'
            : 'No matching Google Drive files found.',
        );
      } else {
        setStatusMsg(
          lang === 'lo'
            ? `ໂຫຼດໄຟລ໌ລ່າສຸດ ${files.length} ລາຍການຈາກ Google Drive ແລ້ວ.`
            : `Loaded ${files.length} recent file(s) from Google Drive.`,
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດໂຫຼດລາຍຊື່ໄຟລ໌ໃນ Google Drive ໄດ້.'
            : 'Failed to list Drive files.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleInspectSheet = async () => {
    if (!spreadsheetId.trim()) {
      setErrorMsg(
        lang === 'lo'
          ? 'ກະລຸນາປ້ອນ ຫຼື ເລືອກລະຫັດ Google Sheets ກ່ອນ.'
          : 'Enter or pick a Google Spreadsheet ID first.',
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const meta = await fetchSpreadsheetMetadata(spreadsheetId.trim());
      setStatusMsg(
        lang === 'lo'
          ? `ເຊື່ອມຕໍ່ "${meta.title}" ແລ້ວ · ແທັບທີ່ພົບ: ${meta.sheetNames.join(', ')}`
          : `Connected "${meta.title}" · Tabs found: ${meta.sheetNames.join(', ')}`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດກວດສອບຕາຕະລາງ Google Sheets ໄດ້.'
            : 'Could not inspect spreadsheet.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmedSyncToSheets = async () => {
    if (!spreadsheetId.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const result = await syncScheduleToGoogleSheet(spreadsheetId.trim(), shifts);
      setStatusMsg(
        lang === 'lo'
          ? `ສົ່ງຂໍ້ມູນ ${result.updatedRows} ແຖວໄປຍັງ "${result.spreadsheetTitle}" (ແທັບ: ${result.tabUsed}) ແລ້ວ.`
          : `Synced ${result.updatedRows} shift rows to "${result.spreadsheetTitle}" (tab: ${result.tabUsed}).`,
      );
      setConfirmPushOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດສົ່ງຂໍ້ມູນໄປຍັງ Google Sheets ໄດ້.'
            : 'Failed to sync to Google Sheets.',
      );
      setConfirmPushOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleFetchAppsScriptClick = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      onSaveConfig({
        webAppUrl: webAppUrl.trim(),
        spreadsheetId: spreadsheetId.trim(),
        sheetMode: webAppUrl.trim() ? 'apps_script' : 'preview',
      });
      await onFetchAppsScript();
      setStatusMsg(
        lang === 'lo'
          ? 'ໂຫຼດຂໍ້ມູນຕາຕະລາງລ່າສຸດແລ້ວ.'
          : 'Fetched latest schedule data.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດດຶງຂໍ້ມູນຈາກ Apps Script ໄດ້.'
            : 'Apps Script fetch failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
      >
        <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-neutral-200 shadow-2xl p-6">
          <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
            <div>
              <h2
                id="settings-modal-title"
                className="text-xl font-bold text-[#111111]"
              >
                {isAdmin
                  ? isLo
                    ? 'ການຕັ້ງຄ່າບັນຊີ ແລະ ລະບົບ'
                    : 'Account & System Settings'
                  : isLo
                    ? 'ການຕັ້ງຄ່າບັນຊີ'
                    : 'Account Settings'}
              </h2>
              <p className="mt-1 text-sm text-neutral-700">
                {isAdmin
                  ? isLo
                    ? 'ແກ້ໄຂໂປຣໄຟລ໌, ປ່ຽນຮູບ Avatar, ລະຫັດຜ່ານ, ອອກຈາກລະບົບ, ແລະ ການເຊື່ອມຕໍ່ Google Sheets / Drive.'
                    : 'Edit your profile & avatar, update password, sign out, and configure Google Sheets & Drive sync.'
                  : isLo
                    ? 'ແກ້ໄຂໂປຣໄຟລ໌, ປ່ຽນຮູບ Avatar, ລະຫັດຜ່ານ ຫຼື ອອກຈາກລະບົບບັນຊີຂອງທ່ານ.'
                    : 'Edit your profile & avatar, update your password, or log out of your account.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111]"
              aria-label={copy.common.close}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {isRolePreview && currentUser && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FB5A0A]/30 bg-[#111111] px-4 py-3 text-xs text-white">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 shrink-0 text-[#FB5A0A]" />
                <span>
                  {isLo
                    ? `ໂໝດຈຳລອງມຸມມອງ: ${getRoleLabel(currentUser.preferredRole, lang)}`
                    : `Previewing Settings as ${getRoleLabel(currentUser.preferredRole, lang)}`}
                </span>
              </div>
              {onExitRolePreview && (
                <button
                  type="button"
                  onClick={onExitRolePreview}
                  className="rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                >
                  {isLo ? 'ກັບໄປມຸມມອງ Admin' : 'Back to Admin View'}
                </button>
              )}
            </div>
          )}

          {statusMsg && (
            <div className="mt-4 rounded-xl bg-[#FB5A0A]/10 border border-[#FB5A0A]/30 px-4 py-3 text-sm text-[#111111]">
              {statusMsg}
            </div>
          )}
          {errorMsg && (
            <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
              {errorMsg}
            </div>
          )}

          {/* Account & Security (All Logged-In Users) */}
          {currentUser && (
            <div className="mt-5 rounded-xl border border-neutral-200 bg-[#FCFCFA] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ProfileAvatar
                    avatarId={editingProfile ? editAvatarId || undefined : currentUser.avatarId}
                    fullName={currentUser.fullName}
                    nickname={currentUser.nickname}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#111111] truncate">
                      {getDisplayName(currentUser)}
                    </p>
                    <p className="text-xs text-neutral-600 truncate">
                      {getRoleLabel(currentUser.preferredRole, lang)}
                      {currentUser.phone ? ` · ${currentUser.phone}` : ''}
                      {currentUser.email ? ` · ${currentUser.email}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProfile((v) => {
                        const next = !v;
                        if (next) setChangingPassword(false);
                        return next;
                      });
                      setErrorMsg(null);
                      setStatusMsg(null);
                    }}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      editingProfile
                        ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                        : 'border-neutral-300 bg-white text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A]'
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {copy.account.editProfile}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChangingPassword((v) => {
                        const next = !v;
                        if (next) setEditingProfile(false);
                        return next;
                      });
                      setErrorMsg(null);
                      setStatusMsg(null);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-neutral-50 whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {copy.account.changePassword}
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOutClick}
                    disabled={signingOut}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {signingOut
                      ? isLo
                        ? 'ກຳລັງອອກ...'
                        : 'Logging out...'
                      : copy.account.signOut}
                  </button>
                </div>
              </div>

              {editingProfile && (
                <form
                  onSubmit={handleSaveProfile}
                  className="pt-4 border-t border-neutral-200 grid gap-4 sm:grid-cols-2"
                >
                  <div className="sm:col-span-2">
                    <AvatarPicker
                      value={editAvatarId}
                      onChange={setEditAvatarId}
                      fullName={editName || currentUser.fullName}
                      nickname={editNickname || currentUser.nickname}
                      lang={lang}
                      compact
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {copy.account.fullNameLabel}
                    </label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {copy.account.nicknameLabel}
                    </label>
                    <input
                      type="text"
                      value={editNickname}
                      onChange={(e) => setEditNickname(e.target.value)}
                      placeholder={isLo ? 'ຕົວຢ່າງ: Som' : 'e.g. Som'}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {copy.account.phoneLabel}
                    </label>
                    <input
                      type="tel"
                      required
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-mono-tabular text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {copy.account.emailLabel}
                    </label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {copy.account.languagesLabel}
                    </label>
                    <select
                      value={editLang}
                      onChange={(e) =>
                        setEditLang(e.target.value as SpokenLanguages)
                      }
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111]"
                    >
                      <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
                      <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
                      <option value="LA+EN">
                        {getSpokenLangLabel('LA+EN', lang)}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {copy.account.roleLabel}
                    </label>
                    <select
                      value={editRole}
                      onChange={(e) =>
                        setEditRole(e.target.value as VolunteerRole)
                      }
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111]"
                    >
                      <option value="Volunteer">
                        {getRoleLabel('Volunteer', lang)}
                      </option>
                      <option value="Registration/Translation">
                        {getRoleLabel('Registration/Translation', lang)}
                      </option>
                      <option value="Donation">
                        {getRoleLabel('Donation', lang)}
                      </option>
                      <option value="Fundraising">
                        {getRoleLabel('Fundraising', lang)}
                      </option>
                      <option value="Volunteer Lead">
                        {getRoleLabel('Volunteer Lead', lang)}
                      </option>
                      <option value="Admin">
                        {getRoleLabel('Admin', lang)}
                      </option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {copy.account.modeLabel}
                    </label>
                    <select
                      value={editMode}
                      onChange={(e) =>
                        setEditMode(e.target.value as ParticipationMode)
                      }
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111]"
                    >
                      <option value="onsite">{copy.account.modeOnsite}</option>
                      <option value="online">{copy.account.modeOnline}</option>
                      <option value="core_team">
                        {getModeLabel('core_team', lang)}
                      </option>
                    </select>
                  </div>

                  {(editRole === 'Volunteer Lead' || editRole === 'Admin') &&
                    !isLead && (
                      <div className="sm:col-span-2 rounded-xl bg-orange-50/70 border border-orange-200 p-4 space-y-2">
                        <div>
                          <label className="block text-xs font-semibold text-[#111111] mb-1">
                            {isLo
                              ? 'ລະຫັດຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບ'
                              : 'Coordinator / Admin Access Code'}
                          </label>
                          {editRole === 'Admin' && (
                            <p className="text-xs text-slate-700 leading-relaxed mb-2">
                              {isLo
                                ? 'ການປ່ຽນເປັນຜູ້ດູແລລະບົບຕ້ອງໃຫ້ຂໍ້ມູນທັງ 3 ຢ່າງກົງກັນ: ໜ້າທີ່ (ຜູ້ດູແລລະບົບ), ຮູບແບບການເຂົ້າຮ່ວມ (ທີມຫຼັກ BtG), ແລະ ລະຫັດຜູ້ປະສານງານ.'
                                : 'Upgrading to Admin requires all 3 to match: Preferred Role (Admin), Participation Mode (BTG Core Team), and the Coordinator / Admin Access Code.'}
                            </p>
                          )}
                          {editRole === 'Volunteer Lead' && (
                            <p className="text-xs text-slate-700 leading-relaxed mb-2">
                              {isLo
                                ? 'ການປ່ຽນເປັນຜູ້ນຳອາສາຕ້ອງໃຫ້ຜູ້ດູແລລະບົບສ້າງລະຫັດສ່ວນບຸກຄົນໃຫ້ທ່ານກ່ອນ ໂດຍຂໍ້ມູນທັງ 4 ຢ່າງຕ້ອງກົງກັນ.'
                                : 'Upgrading to Volunteer Leader requires an Admin-issued individual code matching all 4: Full Name, Phone Number, Preferred Role (Volunteer Lead), and your Access Code.'}
                            </p>
                          )}
                          <input
                            type="password"
                            required
                            value={editLeadCode}
                            onChange={(e) => setEditLeadCode(e.target.value)}
                            placeholder={
                              isLo
                                ? 'ປ້ອນລະຫັດຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບ'
                                : 'Enter Coordinator / Admin Access Code'
                            }
                            className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#111111]"
                          />
                        </div>
                      </div>
                    )}

                  <div className="sm:col-span-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingProfile(false)}
                      className="min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                    >
                      {copy.common.cancel}
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[38px] rounded-lg bg-[#FB5A0A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-50"
                    >
                      {busy
                        ? isLo
                          ? 'ກຳລັງບັນທຶກ...'
                          : 'Saving...'
                        : copy.account.saveProfile}
                    </button>
                  </div>
                </form>
              )}

              {changingPassword && (
                <form
                  onSubmit={handleChangePasswordSubmit}
                  className="pt-4 border-t border-neutral-200 grid gap-3 sm:grid-cols-3"
                >
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {isLo
                        ? 'ລະຫັດຜ່ານປັດຈຸບັນ (ຖ້າມີ)'
                        : 'Current Password (if set)'}
                    </label>
                    <input
                      type="password"
                      value={currentPasswordInput}
                      onChange={(e) => setCurrentPasswordInput(e.target.value)}
                      placeholder={
                        isLo ? 'ປ້ອນລະຫັດຜ່ານປັດຈຸບັນ' : 'Enter current password'
                      }
                      className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {isLo
                        ? 'ລະຫັດຜ່ານໃໝ່ (ຢ່າງໜ້ອຍ 4 ຕົວ)'
                        : 'New Password (min 4 chars)'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {isLo ? 'ຢືນຢັນລະຫັດຜ່ານໃໝ່' : 'Confirm New Password'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={confirmNewPasswordInput}
                      onChange={(e) =>
                        setConfirmNewPasswordInput(e.target.value)
                      }
                      className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setChangingPassword(false)}
                      className="min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                    >
                      {copy.common.cancel}
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[38px] rounded-lg bg-[#FB5A0A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-50"
                    >
                      {busy
                        ? isLo
                          ? 'ກຳລັງບັນທຶກ...'
                          : 'Saving...'
                        : isLo
                          ? 'ອັບເດດລະຫັດຜ່ານ'
                          : 'Update Password'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Admin Backend Settings: Google Sheets & Google Drive */}
          {isAdmin && (
            <>
              {/* Section 1: Google Sheets & Google Drive */}
              <div className="mt-6 pt-5 border-t border-neutral-200 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#111111]">
                      {lang === 'lo'
                        ? '1. ການເຊື່ອມຕໍ່ໂດຍກົງກັບ Google Sheets ແລະ Google Drive'
                        : '1. Google Sheets & Google Drive Direct Sync'}
                    </h3>
                <p className="text-xs text-neutral-600">
                  {lang === 'lo'
                    ? 'ເຂົ້າສູ່ລະບົບດ້ວຍບັນຊີ Google ເພື່ອຄົ້ນຫາໄຟລ໌ໃນ Google Drive ແລະ ອັບເດດຂໍ້ມູນໄປຍັງ Google Sheets.'
                    : 'Sign in with Google (mailokhamsay@gmail.com automatically unlocks Admin editing) to browse Drive and sync Sheets.'}
                </p>
              </div>
              {workspaceUser && workspaceToken ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[#FB5A0A]">
                    {workspaceUser.email}
                  </span>
                  <button
                    type="button"
                    onClick={handleGoogleSignOut}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {lang === 'lo' ? 'ອອກຈາກລະບົບ' : 'Sign out'}
                  </button>
                </div>
              ) : isWorkspaceAuthEnabled() ? (
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={busy}
                  className="gsi-material-button shrink-0"
                >
                  <div className="gsi-material-button-state" />
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        className="block"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {lang === 'lo'
                        ? 'ເຂົ້າສູ່ລະບົບດ້ວຍ Google'
                        : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
              ) : (
                <span className="rounded-lg bg-[#FCFCFA] border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600">
                  {lang === 'lo'
                    ? 'ໃຊ້ລິ້ງ Google Apps Script ດ້ານລຸ່ມໃນໂໝດນີ້'
                    : 'Google OAuth disabled on static host (use Apps Script URL below)'}
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <div>
                <label
                  htmlFor="spreadsheet-id-input"
                  className="block text-xs font-medium text-[#111111] mb-1"
                >
                  {copy.settings.spreadsheetIdLabel}
                </label>
                <input
                  id="spreadsheet-id-input"
                  type="text"
                  value={spreadsheetId}
                  onChange={(e) => setSpreadsheetId(e.target.value)}
                  placeholder={
                    lang === 'lo'
                      ? 'ເຊັ່ນ: 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
                      : 'e.g. 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
                  }
                  className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={handleInspectSheet}
                  disabled={busy || !workspaceToken}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-4 w-4 text-[#FB5A0A]" />
                  {lang === 'lo' ? 'ກວດສອບຕາຕະລາງ' : 'Verify Sheet'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!spreadsheetId.trim()) {
                      setErrorMsg(
                        lang === 'lo'
                          ? 'ກະລຸນາປ້ອນ ຫຼື ເລືອກລະຫັດ Google Sheets ກ່ອນ.'
                          : 'Please enter or select a Spreadsheet ID first.',
                      );
                      return;
                    }
                    setConfirmPushOpen(true);
                  }}
                  disabled={busy || !workspaceToken}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <UploadCloud className="h-4 w-4" />
                  {copy.settings.pushSync}
                </button>
              </div>
            </div>

            {workspaceToken && (
              <div className="rounded-xl bg-[#FCFCFA] border border-neutral-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={driveQuery}
                    onChange={(e) => setDriveQuery(e.target.value)}
                    placeholder={
                      lang === 'lo'
                        ? 'ຄົ້ນຫາໃນ Google Drive (ເຊັ່ນ: ມະໂຫສົດ, ຕາຕະລາງ, ແຜນທີ່)...'
                        : 'Search Google Drive (e.g. Mahosot, Schedule, Map)...'
                    }
                    className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
                  />
                  <button
                    type="button"
                    onClick={handleBrowseDrive}
                    disabled={busy}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {lang === 'lo' ? 'ຄົ້ນຫາໃນ Google Drive' : 'Browse Google Drive'}
                  </button>
                </div>

                {driveFiles.length > 0 && (
                  <div className="max-h-44 overflow-y-auto divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
                    {driveFiles.map((file) => {
                      const isSheet =
                        file.mimeType === 'application/vnd.google-apps.spreadsheet';
                      return (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#111111] truncate">
                              {file.name}
                            </p>
                            <p className="text-neutral-600 truncate">
                              {isSheet
                                ? 'Google Sheets'
                                : lang === 'lo'
                                  ? 'ເອກະສານ Google Drive'
                                  : 'Google Drive Document'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isSheet && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSpreadsheetId(file.id);
                                  setStatusMsg(
                                    lang === 'lo'
                                      ? `ເລືອກຕາຕະລາງແລ້ວ: ${file.name}`
                                      : `Selected Spreadsheet: ${file.name}`,
                                  );
                                }}
                                className="rounded-md bg-[#FB5A0A]/10 px-2.5 py-1 font-medium text-[#FB5A0A] hover:bg-[#FB5A0A]/20 whitespace-nowrap"
                              >
                                {lang === 'lo' ? 'ໃຊ້ຕາຕະລາງນີ້' : 'Use Sheet'}
                              </button>
                            )}
                            {file.webViewLink && file.webViewLink.startsWith('https://') && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-neutral-700 hover:text-[#111111]"
                              >
                                {lang === 'lo' ? 'ເປີດ' : 'Open'}{' '}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Section 2: Google Apps Script Web App URL */}
          <div className="mt-6 pt-5 border-t border-neutral-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#111111]">
                  {lang === 'lo'
                    ? '2. ລິ້ງ Google Apps Script Web App'
                    : '2. Google Apps Script Web App URL'}
                </h3>
                <p className="text-xs text-neutral-600">
                  {lang === 'lo'
                    ? 'ທາງເລືອກເສີມສຳລັບການເຊື່ອມຕໍ່ອັດຕະໂນມັດກັບແທັບ Volunteers, Schedule ແລະ Registration_Day.'
                    : 'Optional endpoint for automatic Volunteers, Schedule, and Registration_Day tab sync.'}
                </p>
              </div>
              <Database className="h-4 w-4 text-neutral-500 shrink-0" />
            </div>

            <input
              type="url"
              value={webAppUrl}
              onChange={(e) => setWebAppUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec"
              className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSave}
                  className="min-h-[40px] rounded-lg bg-[#111111] px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 whitespace-nowrap shrink-0"
                >
                  {lang === 'lo' ? 'ບັນທຶກການຕັ້ງຄ່າ' : 'Save Settings'}
                </button>
                <button
                  type="button"
                  onClick={handleFetchAppsScriptClick}
                  disabled={busy}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  {copy.settings.testSync}
                </button>
              </div>
              <button
                type="button"
                onClick={handleCopyScript}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-[#FCFCFA] px-3 py-1.5 text-xs font-medium text-[#111111] hover:bg-neutral-100 whitespace-nowrap shrink-0"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {lang === 'lo' ? 'ສຳເນົາໂຄດ Apps Script ແລ້ວ' : 'Copied Apps Script'}
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    {lang === 'lo' ? 'ສຳເນົາໂຄດ Apps Script' : 'Copy Apps Script Code'}
                  </>
                )}
              </button>
            </div>

            <div className="rounded-xl bg-[#FCFCFA] border border-neutral-200 p-3 text-xs text-neutral-700">
              {lang === 'lo' ? (
                <>
                  ຊື່ແທັບ Google Sheets ທີ່ແນະນຳ:{' '}
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    Volunteers
                  </span>
                  ,{' '}
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    Schedule
                  </span>
                  ,{' '}
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    Registration_Day
                  </span>
                  . ຂໍ້ມູນໃນແອັບສາມາດໃຊ້ງານໄດ້ທັນທີເຖິງແມ່ນບໍ່ໄດ້ຕັ້ງຄ່າລິ້ງ.
                </>
              ) : (
                <>
                  Expected Google Sheet tab names:{' '}
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    Volunteers
                  </span>
                  ,{' '}
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    Schedule
                  </span>
                  ,{' '}
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    Registration_Day
                  </span>
                  . Built-in schedule data works immediately even without configuring a URL.
                </>
              )}
            </div>
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmPushOpen}
        lang={lang}
        title={
          lang === 'lo'
            ? 'ອັບເດດຕາຕະລາງໄປຍັງ Google Sheets ຫຼື ບໍ່?'
            : 'Update Google Sheet Schedule?'
        }
        description={
          lang === 'lo'
            ? `ລະບົບຈະຂຽນຂໍ້ມູນຮອບອາສາ ${shifts.length} ແຖວລົງໃນ Google Sheets ທີ່ເລືອກ (${spreadsheetId}). ຂໍ້ມູນເດີມໃນຊ່ວງ A1:I${shifts.length + 1} ຂອງແທັບ Schedule ຈະຖືກຂຽນທັບ.`
            : `This will write ${shifts.length} volunteer shift rows into your selected Google Spreadsheet (${spreadsheetId}). Existing cells in range A1:I${shifts.length + 1} of the Schedule tab will be overwritten.`
        }
        details={
          lang === 'lo'
            ? [
                `ລະຫັດຕາຕະລາງ: ${spreadsheetId}`,
                `ຈຳນວນລາຍການທີ່ຈະບັນທຶກ: ${shifts.length}`,
                'ຄໍລຳປາຍທາງ: ShiftID, Date, Time, Activity(ies), Languages, Role, Volunteer Info, Status, Capacity',
              ]
            : [
                `Spreadsheet ID: ${spreadsheetId}`,
                `Total shift records to write: ${shifts.length}`,
                'Target columns: ShiftID, Date, Time, Activity(ies), Languages, Role, Volunteer Info, Status, Capacity',
              ]
        }
        confirmLabel={
          lang === 'lo'
            ? 'ຢືນຢັນ ແລະ ສົ່ງຂໍ້ມູນໄປ Google Sheets'
            : 'Confirm & Sync to Sheets'
        }
        loading={busy}
        onConfirm={handleConfirmedSyncToSheets}
        onCancel={() => setConfirmPushOpen(false)}
      />
    </>
  );
};
