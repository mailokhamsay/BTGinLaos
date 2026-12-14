import React, { useState } from 'react';
import {
  Check,
  Copy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AppsScriptConfig,
  DriveFileItem,
  ShiftSlot,
  UILanguage,
  VolunteerUser,
} from '../types/volunteer.ts';
import { apiService, APPS_SCRIPT_TEMPLATE } from '../services/apiService.ts';
import {
  fetchSpreadsheetMetadata,
  googleWorkspaceSignIn,
  googleWorkspaceSignOut,
  isWorkspaceAuthEnabled,
  listDriveFiles,
  syncScheduleToGoogleSheet,
} from '../services/workspaceService.ts';
import { UI_COPY } from '../data/translations.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface SettingsModalProps {
  open: boolean;
  lang: UILanguage;
  config: AppsScriptConfig;
  shifts: ShiftSlot[];
  workspaceUser: User | null;
  workspaceToken: string | null;
  onAdminSessionLinked: (user: VolunteerUser) => void;
  onSaveConfig: (next: AppsScriptConfig) => void;
  onFetchAppsScript: () => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  lang,
  config,
  shifts,
  workspaceUser,
  workspaceToken,
  onAdminSessionLinked,
  onSaveConfig,
  onFetchAppsScript,
  onClose,
}) => {
  const copy = UI_COPY[lang];
  const [webAppUrl, setWebAppUrl] = useState(config.webAppUrl);
  const [spreadsheetId, setSpreadsheetId] = useState(config.spreadsheetId);
  const [copiedCode, setCopiedCode] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveQuery, setDriveQuery] = useState('');
  const [confirmPushOpen, setConfirmPushOpen] = useState(false);

  if (!open) return null;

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
      lang === 'lo' ? 'ບັນທຶກການຕັ້ງຄ່າແລ້ວ' : 'Connection settings saved.',
    );
    setErrorMsg(null);
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setErrorMsg('Could not copy to clipboard.');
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
        onAdminSessionLinked(session.user);
        setStatusMsg(
          `Connected Google account: ${res.user.email || res.user.displayName} (${session.user.preferredRole})`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await googleWorkspaceSignOut();
    setDriveFiles([]);
    setStatusMsg('Disconnected Google Workspace session.');
  };

  const handleBrowseDrive = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const files = await listDriveFiles(driveQuery);
      setDriveFiles(files);
      if (files.length === 0) {
        setStatusMsg('No matching Google Drive files found.');
      } else {
        setStatusMsg(`Loaded ${files.length} recent file(s) from Google Drive.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to list Drive files.');
    } finally {
      setBusy(false);
    }
  };

  const handleInspectSheet = async () => {
    if (!spreadsheetId.trim()) {
      setErrorMsg('Enter or pick a Google Spreadsheet ID first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const meta = await fetchSpreadsheetMetadata(spreadsheetId.trim());
      setStatusMsg(
        `Connected "${meta.title}" · Tabs found: ${meta.sheetNames.join(', ')}`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not inspect spreadsheet.');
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
        `Synced ${result.updatedRows} shift rows to "${result.spreadsheetTitle}" (tab: ${result.tabUsed}).`,
      );
      setConfirmPushOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync to Google Sheets.');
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
      setStatusMsg('Fetched latest schedule data.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Apps Script fetch failed.');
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
        aria-labelledby="settings-modal-title"
      >
        <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2
                id="settings-modal-title"
                className="text-xl font-bold text-[#0F2942]"
              >
                {copy.settings.title}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {lang === 'lo'
                  ? 'ເຊື່ອມຕໍ່ຜ່ານ Google Sheets / Drive ຫຼື Google Apps Script Web App URL'
                  : 'Connect via Google Sheets & Drive or paste your Google Apps Script Web App URL.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close settings"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {statusMsg && (
            <div className="mt-4 rounded-xl bg-orange-50 border border-orange-200 px-4 py-3 text-sm text-orange-950">
              {statusMsg}
            </div>
          )}
          {errorMsg && (
            <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
              {errorMsg}
            </div>
          )}

          {/* Section 1: Google Workspace (Sheets + Drive) */}
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2942]">
                  1. Google Sheets & Google Drive Direct Sync
                </h3>
                <p className="text-xs text-slate-500">
                  Sign in with Google (`mailokhamsay@gmail.com` automatically unlocks Admin editing) to browse Drive and sync Sheets.
                </p>
              </div>
              {workspaceUser && workspaceToken ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-orange-800">
                    {workspaceUser.email}
                  </span>
                  <button
                    type="button"
                    onClick={handleGoogleSignOut}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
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
                        style={{ display: 'block' }}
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
                      Sign in with Google
                    </span>
                  </div>
                </button>
              ) : (
                <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600">
                  Google OAuth disabled on static host (use Apps Script URL below)
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <div>
                <label
                  htmlFor="spreadsheet-id-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {copy.settings.spreadsheetIdLabel}
                </label>
                <input
                  id="spreadsheet-id-input"
                  type="text"
                  value={spreadsheetId}
                  onChange={(e) => setSpreadsheetId(e.target.value)}
                  placeholder="e.g. 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                />
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={handleInspectSheet}
                  disabled={busy || !workspaceToken}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-4 w-4 text-orange-600" />
                  Verify Sheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!spreadsheetId.trim()) {
                      setErrorMsg('Please enter or select a Spreadsheet ID first.');
                      return;
                    }
                    setConfirmPushOpen(true);
                  }}
                  disabled={busy || !workspaceToken}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-orange-700 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <UploadCloud className="h-4 w-4" />
                  {copy.settings.pushSync}
                </button>
              </div>
            </div>

            {workspaceToken && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={driveQuery}
                    onChange={(e) => setDriveQuery(e.target.value)}
                    placeholder="Search Google Drive (e.g. Mahosot, Schedule, Map)..."
                    className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0F2942]"
                  />
                  <button
                    type="button"
                    onClick={handleBrowseDrive}
                    disabled={busy}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Browse Google Drive
                  </button>
                </div>

                {driveFiles.length > 0 && (
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                    {driveFiles.map((file) => {
                      const isSheet =
                        file.mimeType === 'application/vnd.google-apps.spreadsheet';
                      return (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#0F2942] truncate">
                              {file.name}
                            </p>
                            <p className="text-slate-500 truncate">
                              {isSheet ? 'Google Sheet' : 'Google Drive Document'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isSheet && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSpreadsheetId(file.id);
                                  setStatusMsg(`Selected Spreadsheet: ${file.name}`);
                                }}
                                className="rounded-md bg-orange-50 px-2.5 py-1 font-medium text-orange-800 hover:bg-orange-100 whitespace-nowrap"
                              >
                                Use Sheet
                              </button>
                            )}
                            {file.webViewLink && file.webViewLink.startsWith('https://') && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-slate-600 hover:text-[#0F2942]"
                              >
                                Open <ExternalLink className="h-3 w-3" />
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
          <div className="mt-6 pt-5 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2942]">
                  2. Google Apps Script Web App URL
                </h3>
                <p className="text-xs text-slate-500">
                  Optional endpoint for automatic `Volunteers`, `Schedule`, and `Registration_Day` tab sync.
                </p>
              </div>
              <Database className="h-4 w-4 text-slate-400 shrink-0" />
            </div>

            <input
              type="url"
              value={webAppUrl}
              onChange={(e) => setWebAppUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec"
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSave}
                  className="min-h-[40px] rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Save Settings
                </button>
                <button
                  type="button"
                  onClick={handleFetchAppsScriptClick}
                  disabled={busy}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  {copy.settings.testSync}
                </button>
              </div>
              <button
                type="button"
                onClick={handleCopyScript}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-orange-700" />
                    Copied Apps Script
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Apps Script Code
                  </>
                )}
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
              Expected Google Sheet tab names:{' '}
              <span className="font-mono-tabular font-semibold text-[#0F2942]">
                Volunteers
              </span>
              ,{' '}
              <span className="font-mono-tabular font-semibold text-[#0F2942]">
                Schedule
              </span>
              ,{' '}
              <span className="font-mono-tabular font-semibold text-[#0F2942]">
                Registration_Day
              </span>
              . Built-in sample data works immediately even without configuring a URL.
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmPushOpen}
        title="Update Google Sheet Schedule?"
        description={`This will write ${shifts.length} volunteer shift rows into your selected Google Spreadsheet (${spreadsheetId}). Existing cells in range A1:I${shifts.length + 1} of the Schedule tab will be overwritten.`}
        details={[
          `Spreadsheet ID: ${spreadsheetId}`,
          `Total shift records to write: ${shifts.length}`,
          'Target columns: ShiftID, Date, Time, Activity(ies), Languages, Role, Volunteer Info, Status, Capacity',
        ]}
        confirmLabel="Confirm & Sync to Sheets"
        loading={busy}
        onConfirm={handleConfirmedSyncToSheets}
        onCancel={() => setConfirmPushOpen(false)}
      />
    </>
  );
};
