/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarDays,
  CheckCheck,
  HelpCircle,
  LayoutDashboard,
  Settings,
  UserCircle2,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AppsScriptConfig,
  CertificateType,
  CertificateVerificationRecord,
  ShiftNotification,
  ShiftSlot,
  ShiftStatus,
  UILanguage,
  VolunteerUser,
} from './types/volunteer.ts';
import {
  getDisplayName,
  getNotificationBadgeMeta,
  resolveLeaderDisplayName,
} from './utils/shiftHelpers.ts';
import {
  apiService,
  loadAppsScriptConfig,
  saveAppsScriptConfig,
  type SupportDirectoryState,
} from './services/apiService.ts';
import { initWorkspaceAuth } from './services/workspaceService.ts';
import { GUIDELINE_SECTIONS, type GuidelineSection } from './data/guidelinesData.ts';
import { UI_COPY } from './data/translations.ts';
import { OverviewTab } from './components/OverviewTab.tsx';
import { ScheduleTab } from './components/ScheduleTab.tsx';
import { GuidelinesTab } from './components/GuidelinesTab.tsx';
import { SupportTab } from './components/SupportTab.tsx';
import { AccountTab } from './components/AccountTab.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { AdminShiftModal } from './components/AdminShiftModal.tsx';

type ActiveTab = 'overview' | 'schedule' | 'guidelines' | 'support' | 'account';

export default function App() {
  const [lang, setLang] = useState<UILanguage>('en');
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [shifts, setShifts] = useState<ShiftSlot[]>([]);
  const [directory, setDirectory] = useState<SupportDirectoryState | undefined>(
    undefined,
  );
  const [guidelines, setGuidelines] = useState<GuidelineSection[]>(GUIDELINE_SECTIONS);
  const [certificateRecords, setCertificateRecords] = useState<
    CertificateVerificationRecord[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentUser, setCurrentUser] = useState<VolunteerUser | null>(null);
  const [config, setConfig] = useState<AppsScriptConfig>(() =>
    loadAppsScriptConfig(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Admin shift modal state
  const [adminShiftModalOpen, setAdminShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftSlot | null>(null);
  const [defaultShiftDate, setDefaultShiftDate] = useState<string | undefined>(
    undefined,
  );
  const [defaultShiftPrep, setDefaultShiftPrep] = useState(false);

  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<ShiftNotification[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [followedShiftIds, setFollowedShiftIds] = useState<string[]>([]);
  const notifDesktopRef = useRef<HTMLDivElement | null>(null);
  const notifMobileRef = useRef<HTMLDivElement | null>(null);

  const copy = UI_COPY[lang];

  const fetchSchedule = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiService.getSchedule(config.webAppUrl || undefined);
      setShifts(res.shifts);
      if (res.directory) setDirectory(res.directory);
      if (res.guidelines) setGuidelines(res.guidelines);
      if (res.certificateRecords) setCertificateRecords(res.certificateRecords);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Could not load volunteer schedule.',
      );
    } finally {
      setLoading(false);
    }
  }, [config.webAppUrl]);

  useEffect(() => {
    fetchSchedule();
  }, [fetchSchedule]);

  useEffect(() => {
    let active = true;
    apiService.getCurrentSession().then((user) => {
      if (active && user) {
        setCurrentUser(user);
        fetchSchedule();
      }
    });
    return () => {
      active = false;
    };
  }, [fetchSchedule]);

  const refreshNotifications = useCallback(async () => {
    if (!currentUser) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      return;
    }
    try {
      const res = await apiService.getNotifications();
      setNotifications(res.notifications);
      setUnreadNotificationCount(res.unreadCount);
    } catch {
      // Ignore transient poll errors
    }
  }, [currentUser]);

  useEffect(() => {
    refreshNotifications();
    if (!currentUser) return;
    const timer = window.setInterval(() => {
      refreshNotifications();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [currentUser, refreshNotifications]);

  useEffect(() => {
    const storageKey = `btg_followed_shifts_${currentUser?.id || 'guest'}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setFollowedShiftIds(
        Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [],
      );
    } catch {
      setFollowedShiftIds([]);
    }
  }, [currentUser?.id]);

  const handleToggleFollowShift = (shiftId: string) => {
    const storageKey = `btg_followed_shifts_${currentUser?.id || 'guest'}`;
    setFollowedShiftIds((prev) => {
      const next = prev.includes(shiftId)
        ? prev.filter((id) => id !== shiftId)
        : [...prev, shiftId];
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!notifMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const inDesktop = notifDesktopRef.current?.contains(target);
      const inMobile = notifMobileRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setNotifMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNotifMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifMenuOpen]);

  const handleMarkNotificationsRead = async (notificationId?: string) => {
    if (!currentUser) return;
    try {
      const res = await apiService.markNotificationsRead(notificationId);
      setNotifications(res.notifications);
      setUnreadNotificationCount(res.unreadCount);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    const unsubscribe = initWorkspaceAuth(
      (user, token) => {
        setWorkspaceUser(user);
        setWorkspaceToken(token);
      },
      () => {
        setWorkspaceUser(null);
        setWorkspaceToken(null);
      },
    );
    return () => unsubscribe();
  }, []);

  const handleSaveConfig = (next: AppsScriptConfig) => {
    setConfig(next);
    saveAppsScriptConfig(next);
  };

  const replaceShiftInState = (updated: ShiftSlot) => {
    setShifts((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      if (exists) {
        return prev.map((s) => (s.id === updated.id ? updated : s));
      }
      return [...prev, updated].sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
      );
    });
  };

  const handleShiftDeleted = (deletedId: string) => {
    setShifts((prev) => prev.filter((s) => s.id !== deletedId));
  };

  const handleDeleteCalendarShift = async (shift: ShiftSlot) => {
    await apiService.adminDeleteShift(shift.id);
    handleShiftDeleted(shift.id);
    refreshNotifications();
  };

  const handleRemoveCalendarDate = async (
    date: string,
    scope: 'project' | 'prep',
  ) => {
    const res = await apiService.adminRemoveCalendarDate(date, scope);
    setShifts(res.shifts);
    refreshNotifications();
  };

  const handleJoinShift = async (shift: ShiftSlot): Promise<boolean> => {
    if (!currentUser) {
      setActiveTab('account');
      return false;
    }
    const res = await apiService.bookShift(
      shift,
      currentUser,
      undefined,
      config.webAppUrl || undefined,
    );
    replaceShiftInState(res.shift);
    refreshNotifications();
    return res.pendingAdminApproval;
  };

  const handleDecideShiftApproval = async (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
  ) => {
    const updated = await apiService.adminDecideShiftApproval(
      shift.id,
      participantId,
      decision,
    );
    replaceShiftInState(updated);
    refreshNotifications();
  };

  const handleLeaveShift = async (
    shift: ShiftSlot,
    options?: {
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    },
  ): Promise<{
    pendingCancelApproval?: boolean;
    withdrewCancelRequest?: boolean;
  }> => {
    const res = await apiService.cancelShift(shift, options);
    replaceShiftInState(res.shift);
    refreshNotifications();
    return {
      pendingCancelApproval: res.pendingCancelApproval,
      withdrewCancelRequest: res.withdrewCancelRequest,
    };
  };

  const handleDecideCancelRequest = async (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
    note?: string,
  ) => {
    const updated = await apiService.decideCancelRequest(
      shift.id,
      participantId,
      decision,
      note,
    );
    replaceShiftInState(updated);
    refreshNotifications();
  };

  const handleUpdateStatus = async (shift: ShiftSlot, status: ShiftStatus) => {
    const updated = await apiService.updateShiftStatus(
      shift,
      status,
      undefined,
      config.webAppUrl || undefined,
    );
    replaceShiftInState(updated);
    refreshNotifications();
  };

  const handleAddIdea = async (shift: ShiftSlot, ideaText: string) => {
    const updated = await apiService.addActivityIdea(
      shift,
      ideaText,
      getDisplayName(currentUser, currentUser?.fullName),
      config.webAppUrl || undefined,
    );
    replaceShiftInState(updated);
    refreshNotifications();
  };

  const handleSaveDirectory = async (next: Partial<SupportDirectoryState>) => {
    const updated = await apiService.adminUpdateDirectory(next);
    setDirectory(updated);
  };

  const handleSaveGuidelines = async (next: GuidelineSection[]) => {
    const updated = await apiService.adminUpdateGuidelines(next);
    setGuidelines(updated);
  };

  const handleVerifyCertificate = async (payload: {
    fullName: string;
    certificateType: CertificateType;
    periodLabel?: string;
    verified: boolean;
    note?: string;
    source?: 'shift' | 'manual';
  }) => {
    const res = await apiService.adminVerifyCertificate(payload);
    setCertificateRecords(res.certificateRecords);
    refreshNotifications();
  };

  const handleAuthSuccess = (user: VolunteerUser) => {
    setCurrentUser(user);
    fetchSchedule();
  };

  const handleSignOut = async () => {
    await apiService.logoutSession();
    setCurrentUser(null);
    setNotifMenuOpen(false);
    setNotifications([]);
    setUnreadNotificationCount(0);
    fetchSchedule();
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'overview',
      label: copy.tabs.overview,
      shortLabel: lang === 'lo' ? 'ພາບລວມ' : 'Overview',
      icon: LayoutDashboard,
    },
    {
      id: 'schedule',
      label: copy.tabs.schedule,
      shortLabel: lang === 'lo' ? 'ຕາຕະລາງ' : 'Schedule',
      icon: CalendarDays,
    },
    {
      id: 'guidelines',
      label: copy.tabs.guidelines,
      shortLabel: lang === 'lo' ? 'ຄູ່ມື' : 'Guide',
      icon: BookOpen,
    },
    {
      id: 'support',
      label: copy.tabs.support,
      shortLabel: lang === 'lo' ? 'ຊ່ວຍເຫຼືອ' : 'Support',
      icon: HelpCircle,
    },
    {
      id: 'account',
      label: currentUser
        ? currentUser.nickname?.trim() || currentUser.fullName.split(' ')[0]
        : copy.tabs.account,
      shortLabel: lang === 'lo' ? 'ບັນຊີ' : currentUser ? 'Profile' : 'Apply',
      icon: UserCircle2,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-[#0F2942] pb-20 md:pb-0">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex min-h-24 sm:min-h-28 py-2 max-w-7xl items-center justify-between gap-4 md:gap-8 px-4 sm:px-6">
          {/* Zone 1: Official Bridge the Gap Volunteer Team Logo */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left focus-visible:outline-2 focus-visible:outline-orange-600 rounded-lg"
            aria-label="Bridge the Gap Volunteer Team Home"
          >
            <img
              src="./assets/aistudio/WhatsApp_Image_2026-11-27_at_17.37.42_a76e6123.jpeg"
              alt="Bridge the Gap Volunteer Team"
              className="h-20 sm:h-24 w-auto object-contain"
            />
          </button>

          {/* Zone 2: 5 concise single-line nav links on desktop */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              if (item.id === 'account' && currentUser) {
                return (
                  <div
                    key={item.id}
                    ref={notifDesktopRef}
                    className="relative flex items-center gap-2 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                        isActive
                          ? 'border-orange-600 text-[#0F2942] font-semibold'
                          : 'border-transparent text-slate-600 hover:text-[#0F2942]'
                      }`}
                    >
                      {item.label}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNotifMenuOpen((v) => !v);
                        refreshNotifications();
                      }}
                      className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                        notifMenuOpen
                          ? 'border-orange-400 bg-orange-50 text-orange-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-orange-50 hover:border-orange-300'
                      }`}
                      aria-label="Notifications from Admin, Volunteer Leader & Your Updates"
                      title="Notifications from Admin, Volunteer Leader & Your Updates"
                    >
                      <Bell className="h-4 w-4" />
                      {unreadNotificationCount > 0 && (
                        <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-orange-600 px-1 text-[10px] font-bold text-white">
                          {unreadNotificationCount > 99
                            ? '99+'
                            : unreadNotificationCount}
                        </span>
                      )}
                    </button>

                    {notifMenuOpen && (
                      <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 bg-[#FAF9F6]">
                          <div>
                            <p className="text-xs font-bold text-[#0F2942]">
                              Notifications ({unreadNotificationCount} unread)
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {currentUser.preferredRole === 'Admin'
                                ? 'Admin updates, shift joins, cancellations & approvals'
                                : currentUser.preferredRole === 'Volunteer Lead'
                                  ? 'Shift lead alerts, Admin updates & your shift changes'
                                  : 'Updates from Admin, Volunteer Leader & your shifts'}
                            </p>
                          </div>
                          {unreadNotificationCount > 0 && (
                            <button
                              type="button"
                              onClick={() => handleMarkNotificationsRead()}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-50 shrink-0"
                            >
                              <CheckCheck className="h-3.5 w-3.5 text-orange-700" />
                              Mark all read
                            </button>
                          )}
                        </div>

                        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                          {notifications.length === 0 ? (
                            <p className="px-4 py-6 text-center text-xs text-slate-500">
                              No notifications from Admin, Volunteer Leader, or shift updates yet.
                            </p>
                          ) : (
                            notifications.slice(0, 25).map((n) => {
                              const isUnread = !n.readByUserIds.includes(currentUser.id);
                              const badge = getNotificationBadgeMeta(n);
                              return (
                                <button
                                  key={n.id}
                                  type="button"
                                  onClick={() => {
                                    handleMarkNotificationsRead(n.id);
                                    setNotifMenuOpen(false);
                                    setActiveTab(n.targetTab || 'schedule');
                                  }}
                                  className={`w-full text-left px-4 py-3 transition-colors hover:bg-orange-50/40 ${
                                    isUnread ? 'bg-orange-50/50' : 'bg-white'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.badgeClass}`}
                                    >
                                      {badge.label}
                                    </span>
                                    <span className="text-[10px] font-mono-tabular text-slate-400">
                                      {new Date(n.createdAt).toLocaleString()}
                                    </span>
                                  </div>
                                  {n.summary ? (
                                    <p className="mt-1 text-xs font-semibold text-[#0F2942]">
                                      {n.summary}
                                    </p>
                                  ) : (
                                    <p className="mt-1 text-xs font-semibold text-[#0F2942]">
                                      {n.volunteerName}{' '}
                                      <span className="font-normal text-slate-500">
                                        ({n.volunteerPhone})
                                      </span>
                                    </p>
                                  )}
                                  <p className="text-[11px] text-slate-600 truncate">
                                    {n.shiftDate} ({n.shiftTimeRange}) ·{' '}
                                    {n.shiftActivities.join(', ')}
                                  </p>
                                  <p className="text-[10px] text-slate-500">
                                    {n.actorName
                                      ? `From ${n.actorRole || 'Team'}: ${n.actorName} · `
                                      : ''}
                                    Lead(s):{' '}
                                    {n.shiftLeaders
                                      .map((l) =>
                                        resolveLeaderDisplayName(
                                          l,
                                          directory?.leaders,
                                        ),
                                      )
                                      .join(', ') || 'Admin'}
                                  </p>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'border-orange-600 text-[#0F2942] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#0F2942]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Language Switcher (EN | ລາວ) + Mobile Bell + Settings */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className="inline-flex items-center rounded-lg bg-slate-100 p-0.5"
              role="group"
              aria-label="Language toggle"
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  lang === 'en'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('lo')}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  lang === 'lo'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                ລາວ
              </button>
            </div>

            {currentUser && (
              <div ref={notifMobileRef} className="relative md:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setNotifMenuOpen((v) => !v);
                    refreshNotifications();
                  }}
                  className="relative min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-orange-50 hover:border-orange-300"
                  aria-label="Notifications"
                  title="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotificationCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-orange-600 px-1 text-[10px] font-bold text-white">
                      {unreadNotificationCount > 99
                        ? '99+'
                        : unreadNotificationCount}
                    </span>
                  )}
                </button>

                {notifMenuOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 bg-[#FAF9F6]">
                      <div>
                        <p className="text-xs font-bold text-[#0F2942]">
                          Notifications ({unreadNotificationCount} unread)
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Admin, Volunteer Leader &amp; your updates
                        </p>
                      </div>
                      {unreadNotificationCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleMarkNotificationsRead()}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#0F2942]"
                        >
                          <CheckCheck className="h-3.5 w-3.5 text-orange-700" />
                          Read all
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-5 text-center text-xs text-slate-500">
                          No notifications yet.
                        </p>
                      ) : (
                        notifications.slice(0, 20).map((n) => {
                          const isUnread = !n.readByUserIds.includes(currentUser.id);
                          const badge = getNotificationBadgeMeta(n);
                          return (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => {
                                handleMarkNotificationsRead(n.id);
                                setNotifMenuOpen(false);
                                setActiveTab(n.targetTab || 'schedule');
                              }}
                              className={`w-full text-left px-4 py-3 ${
                                isUnread ? 'bg-orange-50/50' : 'bg-white'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.badgeClass}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="text-[10px] font-mono-tabular text-slate-400">
                                  {new Date(n.createdAt).toLocaleString()}
                                </span>
                              </div>
                              <p className="mt-1 text-xs font-semibold text-[#0F2942]">
                                {n.summary || `${n.volunteerName} (${n.volunteerPhone})`}
                              </p>
                              <p className="text-[11px] text-slate-600 truncate">
                                {n.shiftDate} ({n.shiftTimeRange}) · {n.shiftActivities.join(', ')}
                              </p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {currentUser && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-orange-50 hover:border-orange-300"
                aria-label="Google Sheets and Drive Settings"
                title="Google Sheets & Drive Settings"
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 sm:py-8">
        {loading && shifts.length === 0 ? (
          <div className="space-y-4">
            <div className="h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-white border border-rose-200 p-6 text-center">
            <p className="text-sm text-rose-800">{loadError}</p>
            <button
              type="button"
              onClick={fetchSchedule}
              className="mt-3 min-h-[40px] rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'overview' && (
              <OverviewTab
                lang={lang}
                shifts={shifts}
                certificateRecords={certificateRecords}
                currentUser={currentUser}
                directoryLeaders={directory?.leaders}
                followedShiftIds={followedShiftIds}
                onToggleFollowShift={handleToggleFollowShift}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onUpdateShiftStatus={handleUpdateStatus}
                onEditShift={(shift) => {
                  setEditingShift(shift);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setAdminShiftModalOpen(true);
                }}
                onOpenCreateCalendarShift={(defaultDate, isPrepWindow) => {
                  setEditingShift(null);
                  setDefaultShiftDate(defaultDate);
                  setDefaultShiftPrep(Boolean(isPrepWindow));
                  setAdminShiftModalOpen(true);
                }}
                onDeleteCalendarShift={handleDeleteCalendarShift}
                onRemoveCalendarDate={handleRemoveCalendarDate}
              />
            )}

            {activeTab === 'schedule' && (
              <ScheduleTab
                lang={lang}
                shifts={shifts}
                currentUser={currentUser}
                directoryLeaders={directory?.leaders}
                followedShiftIds={followedShiftIds}
                onToggleFollowShift={handleToggleFollowShift}
                notifications={notifications}
                unreadNotificationCount={unreadNotificationCount}
                onMarkNotificationsRead={handleMarkNotificationsRead}
                onJoinShift={handleJoinShift}
                onLeaveShift={handleLeaveShift}
                onUpdateStatus={handleUpdateStatus}
                onAddIdea={handleAddIdea}
                onDecideApproval={handleDecideShiftApproval}
                onDecideCancelRequest={handleDecideCancelRequest}
                onOpenCreateShift={() => {
                  setEditingShift(null);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setAdminShiftModalOpen(true);
                }}
                onOpenEditShift={(shift) => {
                  setEditingShift(shift);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setAdminShiftModalOpen(true);
                }}
                onPromptLogin={() => setActiveTab('account')}
              />
            )}

            {activeTab === 'guidelines' && (
              <GuidelinesTab
                lang={lang}
                currentUser={currentUser}
                guidelines={guidelines}
                workspaceToken={workspaceToken}
                onSaveGuidelines={handleSaveGuidelines}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}

            {activeTab === 'support' && (
              <SupportTab
                lang={lang}
                shifts={shifts}
                currentUser={currentUser}
                directory={directory}
                onSaveDirectory={handleSaveDirectory}
              />
            )}

            {activeTab === 'account' && (
              <AccountTab
                lang={lang}
                currentUser={currentUser}
                shifts={shifts}
                directoryLeaders={directory?.leaders}
                certificateRecords={certificateRecords}
                notifications={notifications}
                unreadNotificationCount={unreadNotificationCount}
                onMarkNotificationsRead={handleMarkNotificationsRead}
                appsScriptUrl={config.webAppUrl || undefined}
                onAuthSuccess={handleAuthSuccess}
                onSignOut={handleSignOut}
                onCancelShift={handleLeaveShift}
                onDecideApproval={handleDecideShiftApproval}
                onDecideCancelRequest={handleDecideCancelRequest}
                onEditShift={(shift) => {
                  setEditingShift(shift);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setAdminShiftModalOpen(true);
                }}
                onShiftSaved={(updated) => {
                  replaceShiftInState(updated);
                  refreshNotifications();
                }}
                onVerifyCertificate={handleVerifyCertificate}
                onDirectoryUpdated={setDirectory}
                onNavigateSchedule={() => setActiveTab('schedule')}
              />
            )}
          </>
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="hidden md:block border-t border-slate-200 bg-white mt-12">
        <div className="mx-auto max-w-7xl px-6 py-5 flex items-center justify-between text-xs text-slate-500">
          <span>
            Bridge the Gap (BtG) Laos — Mahosot Hospital New Building, 4F, Zone A
          </span>
          {currentUser && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="font-semibold text-orange-700 hover:text-orange-900"
            >
              Google Sheets & Drive Sync Settings
            </button>
          )}
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation (compact <=15% viewport height cap) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden h-16"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center min-h-[44px] px-1 transition-colors ${
                isActive ? 'text-orange-700' : 'text-slate-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-1 text-[10px] font-medium truncate max-w-full">
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      <SettingsModal
        open={Boolean(currentUser) && settingsOpen}
        lang={lang}
        config={config}
        shifts={shifts}
        workspaceUser={workspaceUser}
        workspaceToken={workspaceToken}
        onAdminSessionLinked={handleAuthSuccess}
        onSaveConfig={handleSaveConfig}
        onFetchAppsScript={fetchSchedule}
        onClose={() => setSettingsOpen(false)}
      />

      <AdminShiftModal
        open={adminShiftModalOpen}
        shift={
          editingShift
            ? shifts.find((s) => s.id === editingShift.id) || editingShift
            : null
        }
        defaultDate={defaultShiftDate}
        defaultIsPrepWindow={defaultShiftPrep}
        isAdmin={currentUser?.preferredRole === 'Admin'}
        onSaved={(updated) => {
          replaceShiftInState(updated);
          refreshNotifications();
        }}
        onDeleted={(deletedId) => {
          handleShiftDeleted(deletedId);
          refreshNotifications();
        }}
        onClose={() => setAdminShiftModalOpen(false)}
      />
    </div>
  );
}
