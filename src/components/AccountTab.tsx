import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  CheckCheck,
  CheckCircle2,
  Edit3,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  CertificateType,
  CertificateVerificationRecord,
  LeaderContact,
  ParticipationMode,
  RegistrationDeskType,
  ShiftNotification,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  UILanguage,
  VolunteerCertificateSummary,
  VolunteerLeadGrant,
  VolunteerRole,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  apiService,
  isStaticHostMode,
  type SupportDirectoryState,
} from '../services/apiService.ts';
import {
  googleWorkspaceSignIn,
  isWorkspaceAuthEnabled,
} from '../services/workspaceService.ts';
import { UI_COPY } from '../data/translations.ts';
import {
  aggregateVolunteerCertificates,
  buildEmergencyLeadWhatsAppLink,
  buildShiftConfirmationWhatsAppLink,
  buildShiftLeadAndAdminWhatsAppLinks,
  getCertificateTypeLabel,
  getDisplayName,
  getNotificationBadgeMeta,
  getParticipantApprovalStatus,
  getProjectCertificateReleaseStatus,
  getShiftCapacityState,
  isExemptFromShiftLimit,
  isLeadOrAdminRole,
  isShiftWithin72Hours,
  isShiftWithinOneWeek,
  normalizeCertificateNameKey,
  resolveLeaderDisplayName,
  WHATSAPP_GROUP_INVITE_URL,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { CancelShiftRequestModal } from './CancelShiftRequestModal.tsx';
import { CertificateModal } from './CertificateModal.tsx';

interface AccountTabProps {
  lang: UILanguage;
  currentUser: VolunteerUser | null;
  shifts: ShiftSlot[];
  directoryLeaders?: LeaderContact[];
  certificateRecords: CertificateVerificationRecord[];
  notifications?: ShiftNotification[];
  unreadNotificationCount?: number;
  onMarkNotificationsRead?: (notificationId?: string) => void;
  appsScriptUrl?: string;
  onAuthSuccess: (user: VolunteerUser) => void;
  onSignOut: () => void;
  onCancelShift: (
    shift: ShiftSlot,
    options?: {
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    },
  ) => Promise<{
    pendingCancelApproval?: boolean;
    withdrewCancelRequest?: boolean;
  } | void>;
  onDecideApproval?: (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
  ) => Promise<void>;
  onDecideCancelRequest?: (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
    note?: string,
  ) => Promise<void>;
  onEditShift?: (shift: ShiftSlot) => void;
  onShiftSaved: (updated: ShiftSlot) => void;
  onVerifyCertificate: (payload: {
    fullName: string;
    certificateType: CertificateType;
    periodLabel?: string;
    verified: boolean;
    note?: string;
    source?: 'shift' | 'manual';
  }) => Promise<void>;
  onDirectoryUpdated?: (directory: SupportDirectoryState) => void;
  onNavigateSchedule: () => void;
}

export const AccountTab: React.FC<AccountTabProps> = ({
  lang,
  currentUser,
  shifts,
  directoryLeaders = [],
  certificateRecords,
  notifications = [],
  unreadNotificationCount = 0,
  onMarkNotificationsRead,
  appsScriptUrl,
  onAuthSuccess,
  onSignOut,
  onCancelShift,
  onDecideApproval,
  onDecideCancelRequest,
  onEditShift,
  onShiftSaved,
  onVerifyCertificate,
  onDirectoryUpdated,
  onNavigateSchedule,
}) => {
  const copy = UI_COPY[lang];
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('register');
  const [leadCodeConfigured, setLeadCodeConfigured] = useState(false);
  const [resetCodeConfigured, setResetCodeConfigured] = useState(false);
  const [hasEnvResetCode, setHasEnvResetCode] = useState(false);

  // Form states
  const [fullName, setFullName] = useState('');
  const [nickname, setNickname] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [languages, setLanguages] = useState<SpokenLanguages>('LA+EN');
  const [preferredRole, setPreferredRole] = useState<VolunteerRole>('Volunteer');
  const [participationMode, setParticipationMode] =
    useState<ParticipationMode>('onsite');
  const [leadAccessCode, setLeadAccessCode] = useState('');

  // Forgot password via Team Reset Code (Volunteer) or Coordinator Access Code (Admin/Lead)
  const [resetRoleMode, setResetRoleMode] = useState<'volunteer' | 'lead'>('volunteer');
  const [resetCodeInput, setResetCodeInput] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [setupResetCodeValue, setSetupResetCodeValue] = useState('');
  const [setupResetLeadCode, setSetupResetLeadCode] = useState('');
  const [confirmStaticAuthResetOpen, setConfirmStaticAuthResetOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastShiftAlert, setLastShiftAlert] = useState<{
    action: 'joined' | 'canceled';
    shift: ShiftSlot;
    pendingAdminApproval?: boolean;
  } | null>(null);

  // Edit profile & change password state
  const [editingProfile, setEditingProfile] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [editName, setEditName] = useState('');
  const [editNickname, setEditNickname] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editLang, setEditLang] = useState<SpokenLanguages>('LA+EN');
  const [editRole, setEditRole] = useState<VolunteerRole>('Volunteer');
  const [editMode, setEditMode] = useState<ParticipationMode>('onsite');
  const [editLeadCode, setEditLeadCode] = useState('');

  // Admin / Lead team reset code, Volunteer Leader grants & recorded users state
  const [adminNewResetCode, setAdminNewResetCode] = useState('');
  const [recordedUsers, setRecordedUsers] = useState<VolunteerUser[]>([]);
  const [showRecordedUsers, setShowRecordedUsers] = useState(false);
  const [leadGrants, setLeadGrants] = useState<VolunteerLeadGrant[]>([]);
  const [editingGrantId, setEditingGrantId] = useState<string | null>(null);
  const [leadGrantName, setLeadGrantName] = useState('');
  const [leadGrantPhone, setLeadGrantPhone] = useState('');
  const [leadGrantCode, setLeadGrantCode] = useState('');
  const [revokeGrantTarget, setRevokeGrantTarget] =
    useState<VolunteerLeadGrant | null>(null);

  // Cancel & Update/Edit shift state
  const [cancelTarget, setCancelTarget] = useState<ShiftSlot | null>(null);
  const [cancelRequestTarget, setCancelRequestTarget] =
    useState<ShiftSlot | null>(null);
  const [editShiftTarget, setEditShiftTarget] = useState<ShiftSlot | null>(null);
  const [editSlotRole, setEditSlotRole] = useState<VolunteerRole>('Volunteer');
  const [editSlotMode, setEditSlotMode] = useState<ParticipationMode>('onsite');
  const [editSlotLang, setEditSlotLang] = useState<SpokenLanguages>('LA+EN');
  const [editSlotDesk, setEditSlotDesk] =
    useState<RegistrationDeskType>('Registration Desk');
  const [editTargetShiftId, setEditTargetShiftId] = useState<string>('');

  // Certificates & Online Volunteer Quick-Add state
  const profileSectionRef = useRef<HTMLElement | null>(null);
  const [certSearch, setCertSearch] = useState('');
  const [selectedCertificate, setSelectedCertificate] =
    useState<VolunteerCertificateSummary | null>(null);
  const [inspectedProfile, setInspectedProfile] = useState<{
    summary: VolunteerCertificateSummary;
    profile: VolunteerUser | null;
  } | null>(null);
  const [onlineName, setOnlineName] = useState('');
  const [onlineTask, setOnlineTask] = useState(
    'Online: Bilingual Poster & Material Support',
  );
  const [onlineDate, setOnlineDate] = useState('2027-01-10');
  const [onlinePhone, setOnlinePhone] = useState('');
  const [onlineLang, setOnlineLang] = useState<SpokenLanguages>('LA+EN');
  const [onlineStatus, setOnlineStatus] = useState<ShiftStatus>('Complete');

  // Admin / Lead custom Donor / Fundraiser / Past Leader certificate state
  const [customCertName, setCustomCertName] = useState('');
  const [customCertType, setCustomCertType] =
    useState<CertificateType>('donation');
  const [customCertPeriod, setCustomCertPeriod] = useState('January 2027');
  const [customCertNote, setCustomCertNote] = useState('');

  useEffect(() => {
    apiService
      .getLeadStatus()
      .then((res) => setLeadCodeConfigured(res.leadCodeConfigured))
      .catch(() => undefined);
    apiService
      .getResetCodeStatus()
      .then((res) => {
        setResetCodeConfigured(res.resetCodeConfigured);
        setHasEnvResetCode(res.hasEnvResetCode);
      })
      .catch(() => undefined);
    if (currentUser && isLeadOrAdminRole(currentUser.preferredRole)) {
      apiService
        .adminGetRegisteredUsers()
        .then((users) => setRecordedUsers(users))
        .catch(() => setRecordedUsers([]));
    } else {
      setRecordedUsers([]);
    }
    if (currentUser?.preferredRole === 'Admin') {
      apiService
        .adminGetLeadGrants()
        .then((grants) => setLeadGrants(grants))
        .catch(() => setLeadGrants([]));
    } else {
      setLeadGrants([]);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) {
      setEditName(currentUser.fullName);
      setEditNickname(currentUser.nickname || '');
      setEditPhone(currentUser.phone);
      setEditEmail(currentUser.email || '');
      setEditLang(currentUser.languages);
      setEditRole(currentUser.preferredRole);
      setEditMode(currentUser.participationMode || 'onsite');
    }
  }, [currentUser]);

  const myShifts = useMemo(() => {
    if (!currentUser) return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    return shifts.filter((s) =>
      s.participants.some(
        (p) =>
          p.volunteerId === currentUser.id ||
          (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
      ),
    );
  }, [shifts, currentUser]);

  const availableRescheduleShifts = useMemo(() => {
    if (!currentUser || !editShiftTarget) return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const userIsLead = isLeadOrAdminRole(currentUser.preferredRole);
    return shifts.filter((s) => {
      if (s.id === editShiftTarget.id) return false;
      if (isShiftWithin72Hours(s) && !userIsLead) return false;
      const alreadyJoined = s.participants.some(
        (p) =>
          p.volunteerId === currentUser.id ||
          (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
      );
      return !alreadyJoined;
    });
  }, [shifts, currentUser, editShiftTarget]);

  const pendingShiftApprovals = useMemo(() => {
    const list: Array<{ shift: ShiftSlot; participant: ShiftParticipant }> = [];
    for (const s of shifts) {
      for (const p of s.participants) {
        if (getParticipantApprovalStatus(p) === 'pending_admin') {
          list.push({ shift: s, participant: p });
        }
      }
    }
    return list;
  }, [shifts]);

  const pendingCancelRequests = useMemo(() => {
    const list: Array<{ shift: ShiftSlot; participant: ShiftParticipant }> = [];
    for (const s of shifts) {
      for (const p of s.participants) {
        if (p.cancelRequest?.status === 'pending_approval') {
          list.push({ shift: s, participant: p });
        }
      }
    }
    return list;
  }, [shifts]);

  const allCertificates = useMemo(
    () => aggregateVolunteerCertificates(shifts, certificateRecords),
    [shifts, certificateRecords],
  );

  const projectReleaseStatus = useMemo(
    () => getProjectCertificateReleaseStatus(shifts),
    [shifts],
  );

  const existingCustomCertMatch = useMemo(() => {
    const normalized = normalizeCertificateNameKey(customCertName);
    if (normalized.length < 2) return null;
    return (
      allCertificates.find(
        (c) =>
          c.key === normalized ||
          normalizeCertificateNameKey(c.fullName) === normalized,
      ) || null
    );
  }, [allCertificates, customCertName]);

  const activeSelectedCertificate = useMemo(() => {
    if (!selectedCertificate) return null;
    return (
      allCertificates.find((c) => c.key === selectedCertificate.key) ||
      selectedCertificate
    );
  }, [allCertificates, selectedCertificate]);

  const filteredCertificates = useMemo(() => {
    const q = certSearch.trim().toLowerCase();
    if (!q) return allCertificates;
    return allCertificates.filter((c) => c.fullName.toLowerCase().includes(q));
  }, [allCertificates, certSearch]);

  const myCertificateSummary = useMemo<VolunteerCertificateSummary | null>(() => {
    if (!currentUser) return null;
    const normName = normalizeCertificateNameKey(currentUser.fullName);
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const userEmail = currentUser.email?.trim().toLowerCase() || '';
    const match = allCertificates.find(
      (c) =>
        c.key === normName ||
        normalizeCertificateNameKey(c.fullName) === normName ||
        (userDigits.length >= 7 &&
          (c.phones || []).some((ph) => ph.replace(/\D/g, '') === userDigits)) ||
        (userEmail.length > 0 &&
          (c.emails || []).some((em) => em.trim().toLowerCase() === userEmail)),
    );
    if (match) return match;
    const defaultType: CertificateType = isLeadOrAdminRole(
      currentUser.preferredRole,
    )
      ? 'volunteer_leader'
      : currentUser.preferredRole === 'Fundraising'
        ? 'fundraising'
        : currentUser.preferredRole === 'Donation'
          ? 'donation'
          : 'volunteer';
    return {
      key: normName,
      fullName: currentUser.fullName,
      completedCount: 0,
      onsiteCompletedCount: 0,
      onlineCompletedCount: 0,
      totalJoinedCount: myShifts.length,
      participationTypes: [currentUser.participationMode || 'onsite'],
      roles: [currentUser.preferredRole],
      languages: currentUser.languages,
      eligible: false,
      certificateId: 'BTG-2027-0000',
      completedDates: [],
      completedActivities: [],
      certificateType: defaultType,
      periodLabel: 'January 2027',
      verified: false,
      source: 'shift',
    };
  }, [allCertificates, currentUser, myShifts.length]);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const ws = await googleWorkspaceSignIn();
      if (!ws) throw new Error('Google sign-in canceled.');
      const session = await apiService.exchangeGoogleSession(ws.accessToken);
      onAuthSuccess(session.user);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google sign-in failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.loginVolunteer(
        { phone, password },
        appsScriptUrl,
      );
      onAuthSuccess(res.user);
      setPassword('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.registerVolunteer(
        {
          fullName,
          nickname: nickname.trim() || undefined,
          phone,
          password,
          email: email || undefined,
          languages,
          preferredRole,
          participationMode,
          leadAccessCode:
            preferredRole === 'Volunteer Lead' || preferredRole === 'Admin'
              ? leadAccessCode
              : undefined,
        },
        appsScriptUrl,
      );
      onAuthSuccess(res.user);
      setPassword('');
      setLeadAccessCode('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.updateProfile({
        fullName: editName,
        nickname: editNickname.trim(),
        phone: editPhone,
        email: editEmail,
        languages: editLang,
        preferredRole: editRole,
        participationMode: editMode,
        leadAccessCode:
          editRole === 'Volunteer Lead' || editRole === 'Admin'
            ? editLeadCode
            : undefined,
      });
      onAuthSuccess(res.user);
      setEditingProfile(false);
      setEditLeadCode('');
      setSuccessMsg('Profile updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Profile update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetupResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (setupResetCodeValue.trim().length < 4) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiService.setupVolunteerResetCode(
        setupResetCodeValue.trim(),
        setupResetLeadCode.trim() || undefined,
      );
      setResetCodeConfigured(true);
      setResetCodeInput(setupResetCodeValue.trim());
      setSetupResetCodeValue('');
      setSetupResetLeadCode('');
      setSuccessMsg(
        'Team password reset code configured. Volunteers can now use it below to reset their password.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save reset code.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetNewPassword !== resetConfirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.resetPasswordWithCode({
        phone,
        resetCode: resetCodeInput.trim(),
        newPassword: resetNewPassword,
      });
      setResetCodeInput('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setAuthMode('login');
      onAuthSuccess(res.user);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to verify reset code and update password.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPasswordInput !== confirmNewPasswordInput) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiService.changePassword({
        currentPassword: currentPasswordInput || undefined,
        newPassword: newPasswordInput,
      });
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setChangingPassword(false);
      setSuccessMsg('Password updated successfully.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not change password.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAdminUpdateResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminNewResetCode.trim().length < 4) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiService.setupVolunteerResetCode(adminNewResetCode.trim());
      setResetCodeConfigured(true);
      setAdminNewResetCode('');
      setSuccessMsg(
        'Volunteer password reset code updated. Volunteers who forget their password can now use this code.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update reset code.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLeadGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      leadGrantName.trim().length < 2 ||
      leadGrantPhone.trim().length < 7 ||
      leadGrantCode.trim().length < 4
    ) {
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const savedName = leadGrantName.trim();
      const res = await apiService.adminSaveLeadGrant({
        grantId: editingGrantId || undefined,
        fullName: savedName,
        phone: leadGrantPhone.trim(),
        accessCode: leadGrantCode.trim(),
      });
      setLeadGrants(res.grants);
      if (res.directory) {
        onDirectoryUpdated?.(res.directory);
      }
      setEditingGrantId(null);
      setLeadGrantName('');
      setLeadGrantPhone('');
      setLeadGrantCode('');
      setSuccessMsg(
        `Authorized Volunteer Leader code saved for ${savedName} and synced to Direct Contact to Volunteer Leaders. Share their individual Coordinator / Admin Access Code so they can register and reset forgotten passwords.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to save Volunteer Leader authorization.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevokeLeadGrant = async () => {
    if (!revokeGrantTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.adminDeleteLeadGrant(revokeGrantTarget.id);
      setLeadGrants(res.grants);
      if (res.directory) {
        onDirectoryUpdated?.(res.directory);
      }
      if (editingGrantId === revokeGrantTarget.id) {
        setEditingGrantId(null);
        setLeadGrantName('');
        setLeadGrantPhone('');
        setLeadGrantCode('');
      }
      setSuccessMsg(
        `Removed Volunteer Leader authorization for ${revokeGrantTarget.fullName} and updated Direct Contact to Volunteer Leaders.`,
      );
      setRevokeGrantTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to remove Volunteer Leader authorization.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRecordOnlineVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onlineName.trim().length < 2) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updatedShift = await apiService.adminRecordOnlineVolunteer({
        name: onlineName.trim(),
        taskTitle: onlineTask.trim(),
        date: onlineDate,
        phone: onlinePhone.trim() || undefined,
        languages: onlineLang,
        status: onlineStatus,
      });
      onShiftSaved(updatedShift);
      setSuccessMsg(
        `Recorded Online Volunteer "${onlineName.trim()}" (${onlineStatus}) — added to Online Tasks & Certificate Roster.`,
      );
      setOnlineName('');
      setOnlinePhone('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to record online volunteer.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddAndVerifyCustomCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customCertName.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) return;
    if (existingCustomCertMatch) {
      setErrorMsg(
        `Only one certificate per person is allowed. "${existingCustomCertMatch.fullName}" already has a certificate record (${getCertificateTypeLabel(existingCustomCertMatch.certificateType, 'en')}) — open their existing record in the roster below to update or verify it.`,
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onVerifyCertificate({
        fullName: cleanName,
        certificateType: customCertType,
        periodLabel: customCertPeriod.trim() || 'January 2027',
        verified: true,
        note: customCertNote.trim() || undefined,
        source: 'manual',
      });
      setSuccessMsg(
        projectReleaseStatus.projectEnded
          ? `Verified "${cleanName}" (${getCertificateTypeLabel(customCertType, 'en')}) — 1 certificate unlocked for printing & PDF.`
          : `Pre-verified "${cleanName}" (${getCertificateTypeLabel(customCertType, 'en')}) — 1 certificate per person, queued to release at the end of the project (${projectReleaseStatus.releaseDateLabel}).`,
      );
      setCustomCertName('');
      setCustomCertNote('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to verify custom certificate.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleQuickToggleVerify = async (
    c: VolunteerCertificateSummary,
    nextVerified: boolean,
  ) => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onVerifyCertificate({
        fullName: c.fullName,
        certificateType: c.certificateType,
        periodLabel: c.periodLabel,
        verified: nextVerified,
        note: c.verificationNote,
        source: c.source,
      });
      setSuccessMsg(
        nextVerified
          ? projectReleaseStatus.projectEnded
            ? `Verified "${c.fullName}" — Print / Save PDF is now unlocked.`
            : `Pre-verified "${c.fullName}" — certificate will release at the end of the project (${projectReleaseStatus.releaseDateLabel}).`
          : `Verification revoked for "${c.fullName}".`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to update certificate verification.',
      );
    } finally {
      setBusy(false);
    }
  };

  const scrollToProfileSection = () => {
    window.setTimeout(() => {
      profileSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 60);
  };

  const handleGoToProfileFromCertificate = (
    summary: VolunteerCertificateSummary,
    matchedProfile: VolunteerUser | null,
  ) => {
    setSelectedCertificate(null);
    const isSelf = Boolean(
      currentUser &&
        (normalizeCertificateNameKey(currentUser.fullName) === summary.key ||
          (matchedProfile && matchedProfile.id === currentUser.id)),
    );
    if (isSelf) {
      setInspectedProfile(null);
      setEditingProfile(true);
      setChangingPassword(false);
    } else {
      setInspectedProfile({ summary, profile: matchedProfile });
      setCertSearch(summary.fullName);
    }
    scrollToProfileSection();
  };

  const handleConfirmCancelShift = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setLastShiftAlert(null);
    try {
      const res = await onCancelShift(cancelTarget);
      const leadList =
        cancelTarget.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || 'Admin';
      if (res && res.pendingCancelApproval) {
        setSuccessMsg(
          `Cancellation request submitted for ${cancelTarget.date} (${cancelTarget.timeRange}) — waiting for Admin or Shift Lead (${leadList}) verification & approval.`,
        );
      } else {
        setSuccessMsg(
          `Canceled shift on ${cancelTarget.date} (${cancelTarget.timeRange}). Notification sent to Admin & Shift Lead (${leadList}).`,
        );
      }
      setLastShiftAlert({ action: 'canceled', shift: cancelTarget });
      setCancelTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel shift.');
      setCancelTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitCancelRequest = async (payload: {
    reason: string;
    coverVolunteer: string;
  }) => {
    if (!cancelRequestTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setLastShiftAlert(null);
    try {
      const res = await onCancelShift(cancelRequestTarget, payload);
      const leadList =
        cancelRequestTarget.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || 'Admin';
      setSuccessMsg(
        res && res.pendingCancelApproval
          ? `Cancellation request sent for ${cancelRequestTarget.date} (${cancelRequestTarget.timeRange}) — Admin or Shift Lead (${leadList}) will verify coverage & reason before approving.`
          : `Canceled shift on ${cancelRequestTarget.date} (${cancelRequestTarget.timeRange}). Notification sent to Admin & Shift Lead (${leadList}).`,
      );
      setLastShiftAlert({ action: 'canceled', shift: cancelRequestTarget });
      setCancelRequestTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not submit cancellation request.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawCancelRequest = async (shift: ShiftSlot) => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onCancelShift(shift, { withdrawCancelRequest: true });
      setSuccessMsg(
        `Withdrew cancellation request for ${shift.date} (${shift.timeRange}) — you remain on this shift.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to withdraw cancellation request.',
      );
    } finally {
      setBusy(false);
    }
  };

  const openEditShiftModal = (shift: ShiftSlot) => {
    if (!currentUser) return;
    if (isLeadOrAdminRole(currentUser.preferredRole) && onEditShift) {
      onEditShift(shift);
      return;
    }
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const mySlot = shift.participants.find(
      (p) =>
        p.volunteerId === currentUser.id ||
        (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
    );
    setEditSlotRole(mySlot?.role || currentUser.preferredRole);
    setEditSlotMode(
      mySlot?.participationMode ||
        (shift.category === 'online' ? 'online' : currentUser.participationMode || 'onsite'),
    );
    setEditSlotLang(mySlot?.languages || currentUser.languages);
    setEditSlotDesk(mySlot?.desk || shift.deskType || 'Registration Desk');
    setEditTargetShiftId(shift.id);
    setEditShiftTarget(shift);
  };

  const handleSaveMyShiftEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editShiftTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const selectedTarget =
        editTargetShiftId !== editShiftTarget.id
          ? shifts.find((s) => s.id === editTargetShiftId)
          : editShiftTarget;

      const res = await apiService.updateMyShiftSlot(editShiftTarget.id, {
        role: editSlotRole,
        participationMode: editSlotMode,
        languages: editSlotLang,
        desk:
          selectedTarget?.category === 'registration' ? editSlotDesk : undefined,
        targetShiftId:
          editTargetShiftId && editTargetShiftId !== editShiftTarget.id
            ? editTargetShiftId
            : undefined,
      });

      if (res.sourceShift) {
        onShiftSaved(res.sourceShift);
      }
      onShiftSaved(res.shift);
      const targetLeads =
        res.shift.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || 'Admin';
      setSuccessMsg(
        res.moved
          ? res.pendingAdminApproval
            ? `Moved request to ${res.shift.date} (${res.shift.timeRange}) — notification sent to Admin & Shift Lead (${targetLeads}). Pending Admin approval because 5/5 regular slots are filled.`
            : `Moved your shift to ${res.shift.date} (${res.shift.timeRange}). Notification sent to Admin & Shift Lead (${targetLeads}).`
          : `Updated your shift details for ${res.shift.date} (${res.shift.timeRange}).`,
      );
      if (res.moved) {
        setLastShiftAlert({
          action: 'joined',
          shift: res.shift,
          pendingAdminApproval: res.pendingAdminApproval,
        });
      }
      setEditShiftTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not update shift.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAccountApprovalDecision = async (
    shift: ShiftSlot,
    participant: ShiftParticipant,
    decision: 'approve' | 'decline',
  ) => {
    if (!onDecideApproval) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onDecideApproval(shift, participant.id, decision);
      setSuccessMsg(
        decision === 'approve'
          ? `Approved ${getDisplayName(participant)} as an extra volunteer for ${shift.date} (${shift.timeRange}).`
          : `Declined extra spot request for ${getDisplayName(participant)} on ${shift.date}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to process approval.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAccountCancelDecision = async (
    shift: ShiftSlot,
    participant: ShiftParticipant,
    decision: 'approve' | 'decline',
  ) => {
    if (!onDecideCancelRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onDecideCancelRequest(shift, participant.id, decision);
      setSuccessMsg(
        decision === 'approve'
          ? `Verified & approved cancellation for ${getDisplayName(participant)} on ${shift.date} (${shift.timeRange}).`
          : `Declined cancellation request for ${getDisplayName(participant)} on ${shift.date}. Volunteer remains scheduled.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to process cancellation decision.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <img
                src="./assets/aistudio/WhatsApp_Image_2026-11-27_at_17.37.42_a76e6123.jpeg"
                alt="Bridge the Gap Volunteer Team"
                className="h-10 w-auto object-contain"
              />
              <div>
                <h1 className="text-xl font-bold text-[#0F2942]">
                  {copy.account.title}
                </h1>
                <p className="mt-0.5 text-xs text-slate-500">
                  Bridge the Gap (BtG) Laos — Mahosot Hospital
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setErrorMsg(null);
                }}
                className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  authMode === 'register'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {copy.account.registerTab}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setErrorMsg(null);
                }}
                className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  authMode === 'login'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {copy.account.loginTab}
              </button>
            </div>
          </div>

          {/* Admin / Coordinator Google Sign-In Box (shown when Google Workspace OAuth is configured) */}
          {isWorkspaceAuthEnabled() && (
            <div className="mt-5 rounded-xl bg-orange-50/70 border border-orange-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#0F2942]">
                  Admin & Coordinator Sign-In
                </p>
                <p className="text-xs text-slate-600">
                  Sign in with <span className="font-semibold">mailokhamsay@gmail.com</span> for instant Admin access to edit shifts & contacts.
                </p>
              </div>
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
            </div>
          )}

          {errorMsg && (
            <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800 space-y-2">
              <p>{errorMsg}</p>
              {authMode === 'login' && (
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('reset');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-800 underline hover:text-orange-950"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {copy.account.forgotPasswordLink}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2942] underline hover:text-orange-800"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    New volunteer? Create Volunteer Profile
                  </button>
                </div>
              )}
            </div>
          )}

          {successMsg && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs font-medium text-orange-950">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-orange-700" />
              <span>{successMsg}</span>
            </div>
          )}

          {authMode === 'reset' ? (
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0F2942] flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-orange-700" />
                  {copy.account.resetTitle}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className="text-xs font-semibold text-slate-600 hover:text-[#0F2942] underline"
                >
                  Back to Login
                </button>
              </div>

              <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetRoleMode('volunteer');
                    setResetCodeInput('');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    resetRoleMode === 'volunteer'
                      ? 'bg-white text-[#0F2942] shadow-xs'
                      : 'text-slate-600 hover:text-[#0F2942]'
                  }`}
                >
                  Volunteer (Team Code)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetRoleMode('lead');
                    setResetCodeInput('');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    resetRoleMode === 'lead'
                      ? 'bg-white text-[#0F2942] shadow-xs'
                      : 'text-slate-600 hover:text-[#0F2942]'
                  }`}
                >
                  Admin / Volunteer Lead
                </button>
              </div>

              {resetRoleMode === 'volunteer' && !resetCodeConfigured ? (
                <form
                  onSubmit={handleSetupResetCode}
                  className="rounded-xl border border-orange-200 bg-orange-50/70 p-4 space-y-3"
                >
                  <div>
                    <p className="text-xs font-bold text-[#0F2942]">
                      First-Run Setup: Configure Team Password Reset Code
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Set the shared team reset code once so volunteers who forget their password can reset it below.
                    </p>
                  </div>
                  <div>
                    <label
                      htmlFor="setup-reset-code"
                      className="block text-xs font-semibold text-[#0F2942] mb-1"
                    >
                      Team Reset Code (min 4 characters)
                    </label>
                    <input
                      id="setup-reset-code"
                      type="text"
                      required
                      minLength={4}
                      value={setupResetCodeValue}
                      onChange={(e) => setSetupResetCodeValue(e.target.value)}
                      placeholder="Enter shared volunteer reset code"
                      className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
                    />
                  </div>
                  {leadCodeConfigured && (
                    <div>
                      <label
                        htmlFor="setup-reset-lead-code"
                        className="block text-xs font-semibold text-[#0F2942] mb-1"
                      >
                        Coordinator / Admin Access Code
                      </label>
                      <input
                        id="setup-reset-lead-code"
                        type="password"
                        required
                        value={setupResetLeadCode}
                        onChange={(e) => setSetupResetLeadCode(e.target.value)}
                        placeholder="Enter coordinator access code"
                        className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
                      />
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={busy || setupResetCodeValue.trim().length < 4}
                    className="min-h-[42px] rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {busy ? 'Saving...' : 'Save Team Reset Code'}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <form onSubmit={handleVerifyAndResetPassword} className="space-y-4">
                    <div>
                      <label
                        htmlFor="reset-phone"
                        className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                      >
                        {copy.account.phoneLabel} / Email
                      </label>
                      <input
                        id="reset-phone"
                        type="text"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="020 xxxx xxxx or mailokhamsay@gmail.com"
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="reset-code"
                        className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                      >
                        {resetRoleMode === 'lead'
                          ? 'Coordinator / Admin Access Code'
                          : 'Team Password Reset Code'}
                      </label>
                      <input
                        id="reset-code"
                        type={resetRoleMode === 'lead' ? 'password' : 'text'}
                        required
                        minLength={4}
                        value={resetCodeInput}
                        onChange={(e) => setResetCodeInput(e.target.value)}
                        placeholder={
                          resetRoleMode === 'lead'
                            ? 'Enter your private Coordinator / Admin Access Code'
                            : 'Enter team reset code from Mailo / Lead'
                        }
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono-tabular text-[#0F2942] focus:border-orange-600 focus:outline-none"
                      />
                      <p className="mt-1 text-xs text-slate-600">
                        {resetRoleMode === 'lead' ? (
                          <>
                            <span className="block font-medium text-amber-800">
                              {lang === 'lo'
                                ? 'ກະລຸນາຈື່ ແລະ ບັນທຶກ Coordinator / Admin Access Code ຂອງທ່ານໄວ້ ເພາະຈະຕ້ອງໃຊ້ເວລາທ່ານລືມລະຫັດຜ່ານ (ບໍ່ແມ່ນລະຫັດຣີເຊັດທີມອາສາ).'
                                : 'Remember / note your Coordinator / Admin Access Code — it is required here whenever you forget your password (not the shared volunteer reset code).'}
                            </span>
                          </>
                        ) : (
                          'Need the team reset code? Ask Mailo or your Volunteer Lead in the WhatsApp group.'
                        )}
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="reset-new-pw"
                          className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                        >
                          New Password (min 4 chars)
                        </label>
                        <input
                          id="reset-new-pw"
                          type="password"
                          required
                          minLength={4}
                          value={resetNewPassword}
                          onChange={(e) => setResetNewPassword(e.target.value)}
                          className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="reset-confirm-pw"
                          className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                        >
                          Confirm New Password
                        </label>
                        <input
                          id="reset-confirm-pw"
                          type="password"
                          required
                          minLength={4}
                          value={resetConfirmPassword}
                          onChange={(e) => setResetConfirmPassword(e.target.value)}
                          className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busy || resetCodeInput.trim().length < 4}
                      className="min-h-[46px] w-full rounded-xl bg-orange-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-60"
                    >
                      {busy
                        ? 'Updating password...'
                        : resetRoleMode === 'lead'
                          ? 'Verify Coordinator Code & Reset Password'
                          : copy.account.verifyResetBtn}
                    </button>
                  </form>

                  {resetRoleMode === 'lead' && isStaticHostMode() && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-600">
                        Forgot both your Admin password and Coordinator Access Code on this browser?
                      </p>
                      <button
                        type="button"
                        onClick={() => setConfirmStaticAuthResetOpen(true)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2942] hover:bg-slate-100"
                      >
                        Reset Browser Accounts & Setup
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : authMode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="login-phone"
                  className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                >
                  {copy.account.phoneLabel} / Email
                </label>
                <input
                  id="login-phone"
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="020 xxxx xxxx or email@example.org"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-[#0F2942]"
                  >
                    {copy.account.passwordLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('reset');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="text-xs font-semibold text-orange-700 hover:text-orange-900 underline"
                  >
                    {copy.account.forgotPasswordLink}
                  </button>
                </div>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="min-h-[46px] w-full rounded-xl bg-orange-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-60"
              >
                {busy ? 'Signing in...' : copy.account.loginBtn}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="reg-name"
                    className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                  >
                    {copy.account.fullNameLabel}
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Somphone Keovongsa (English)"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-nickname"
                    className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                  >
                    {copy.account.nicknameLabel}
                  </label>
                  <input
                    id="reg-nickname"
                    type="text"
                    required
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="e.g. Som"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                  />
                </div>
              </div>
              <p className="-mt-2 text-xs text-slate-500">
                {copy.account.nicknameNote}
              </p>

              <div>
                <label
                  htmlFor="reg-phone"
                  className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                >
                  {copy.account.phoneLabel}
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="020 xxxx xxxx"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                />
                <p className="mt-1 text-xs text-slate-500">
                  {copy.account.phoneNote}
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="reg-password"
                    className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                  >
                    {copy.account.passwordLabel}
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    minLength={4}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-email"
                    className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                  >
                    {copy.account.emailLabel}
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.org"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="reg-lang"
                    className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                  >
                    {copy.account.languagesLabel}
                  </label>
                  <select
                    id="reg-lang"
                    value={languages}
                    onChange={(e) =>
                      setLanguages(e.target.value as SpokenLanguages)
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
                  >
                    <option value="LA">LA (ພາສາລາວ)</option>
                    <option value="EN">EN (ອັງກິດ)</option>
                    <option value="LA+EN">LA+EN (ລາວ + ອັງກິດ)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="reg-role"
                    className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                  >
                    {copy.account.roleLabel}
                  </label>
                  <select
                    id="reg-role"
                    value={preferredRole}
                    onChange={(e) =>
                      setPreferredRole(e.target.value as VolunteerRole)
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
                  >
                    <option value="Volunteer">Volunteer</option>
                    <option value="Registration/Translation">
                      Registration/Translation
                    </option>
                    <option value="Donation">Donation</option>
                    <option value="Fundraising">Fundraising</option>
                    <option value="Volunteer Lead">Volunteer Lead</option>
                    <option value="Admin">Admin</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-mode"
                  className="block text-xs font-semibold text-[#0F2942] mb-1.5"
                >
                  {copy.account.modeLabel}
                </label>
                <select
                  id="reg-mode"
                  value={participationMode}
                  onChange={(e) =>
                    setParticipationMode(e.target.value as ParticipationMode)
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
                >
                  <option value="onsite">{copy.account.modeOnsite}</option>
                  <option value="online">{copy.account.modeOnline}</option>
                  <option value="core_team">BTG Core Team</option>
                </select>
              </div>

              {(preferredRole === 'Volunteer Lead' || preferredRole === 'Admin') && (
                <div className="rounded-xl bg-orange-50/70 border border-orange-200 p-4 space-y-2.5">
                  <div>
                    <label
                      htmlFor="reg-lead-code"
                      className="block text-xs font-semibold text-[#0F2942] mb-1"
                    >
                      Coordinator / Admin Access Code
                    </label>
                    {preferredRole === 'Admin' && (
                      <p className="text-xs text-slate-700 leading-relaxed mb-2">
                        {lang === 'lo'
                          ? 'ການລົງທະບຽນ Admin ຕ້ອງໃຫ້ຂໍ້ມູນທັງ 3 ຢ່າງກົງກັນ: ໜ້າທີ່ທີ່ສົນໃຈ (Admin), ຮູບແບບການເປັນອາສາ (BTG Core Team), ແລະ Coordinator / Admin Access Code. ຖ້າບໍ່ກົງກັນ 3 ຄັ້ງ, ລະບົບຈະສົ່ງແຈ້ງເຕືອນຫາ Main Admin (Mailo).'
                          : 'Admin registration requires all 3 to match: Preferred Role (Admin), Participation Mode (BTG Core Team), and your Coordinator / Admin Access Code. After 3 mismatched attempts, a security notification is sent to Main Admin (Mailo).'}
                      </p>
                    )}
                    {preferredRole === 'Volunteer Lead' && (
                      <p className="text-xs text-slate-700 leading-relaxed mb-2">
                        {lang === 'lo'
                          ? 'ການລົງທະບຽນ Volunteer Leader ຕ້ອງໃຫ້ Admin ສ້າງລະຫັດສ່ວນບຸກຄົນໃຫ້ທ່ານໃນເວັບໄຊກ່ອນ. ຂໍ້ມູນທັງ 4 ຢ່າງຕ້ອງກົງກັນ: ຊື່ ແລະ ນາມສະກຸນ, ເບີໂທ, ໜ້າທີ່ທີ່ສົນໃຈ (Volunteer Lead), ແລະ Coordinator / Admin Access Code ຂອງທ່ານ.'
                          : 'Volunteer Leader registration requires an Admin to authorize your individual Coordinator / Admin Access Code on the website first. All 4 must match: Full Name, Phone Number, Preferred Role (Volunteer Lead), and your individual Access Code.'}
                      </p>
                    )}
                    <input
                      id="reg-lead-code"
                      type="password"
                      required
                      minLength={4}
                      value={leadAccessCode}
                      onChange={(e) => setLeadAccessCode(e.target.value)}
                      placeholder="Enter Coordinator / Admin Access Code"
                      className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
                    />
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-950">
                    {lang === 'lo' ? (
                      <span>
                        <strong>ໝາຍເຫດ:</strong> ກະລຸນາຈື່ ແລະ ບັນທຶກ{' '}
                        <span className="font-semibold">
                          Coordinator / Admin Access Code
                        </span>{' '}
                        ຂອງທ່ານໄວ້ ເພາະຈະຕ້ອງໃຊ້ເວລາທ່ານລືມລະຫັດຜ່ານ.
                      </span>
                    ) : (
                      <span>
                        <strong>Remember / Note:</strong> Please save your{' '}
                        <span className="font-semibold">
                          Coordinator / Admin Access Code
                        </span>{' '}
                        because it will be required if you ever forget your
                        password.
                      </span>
                    )}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="min-h-[46px] w-full rounded-xl bg-orange-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-60"
              >
                {busy ? 'Creating profile...' : copy.account.registerBtn}
              </button>
            </form>
          )}
        </div>

        {/* Helpful Info & Public Certificate Lookup */}
        <div className="lg:col-span-5 space-y-6">
          <aside className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">
                {lang === 'lo'
                  ? 'ເປັນຫຍັງຈຶ່ງຕ້ອງລົງທະບຽນກ່ອນເຂົ້າຮ່ວມວຽກແຕ່ລະຮອບ?'
                  : 'Why Register Before Joining Shifts?'}
              </h2>
              {lang === 'en' && (
                <p className="mt-0.5 text-xs font-semibold text-orange-700">
                  ເປັນຫຍັງຈຶ່ງຕ້ອງລົງທະບຽນກ່ອນເຂົ້າຮ່ວມວຽກແຕ່ລະຮອບ?
                </p>
              )}
            </div>
            <ul className="space-y-3 text-sm text-slate-600">
              <li className="flex items-start gap-2.5">
                <UserCheck className="h-4 w-4 text-orange-600 shrink-0 mt-1" />
                <span className="space-y-1">
                  {lang === 'lo' ? (
                    <span className="block text-[#0F2942]">
                      ການລົງທະບຽນເຂົ້າຮ່ວມວຽກດ້ວຍການກົດພຽງຄັ້ງດຽວ ຈະບັນທຶກຂໍ້ມູນຂອງທ່ານ ເຊັ່ນ: ຊື່, ເບີໂທລະສັບ, ບົດບາດໜ້າທີ່, ພາສາທີ່ເວົ້າໄດ້, ແລະ ຮູບແບບການເຮັດວຽກ (ຢູ່ສະຖານທີ່ຈິງ ຫຼື ອອນລາຍ) ລົງໃນຕາຕະລາງ.
                    </span>
                  ) : (
                    <>
                      <span className="block">
                        One-click shift sign-up records your Name, Phone, Role, Languages, and On-Site / Online mode to the schedule.
                      </span>
                      <span className="block text-xs text-slate-500">
                        ການລົງທະບຽນເຂົ້າຮ່ວມວຽກດ້ວຍການກົດພຽງຄັ້ງດຽວ ຈະບັນທຶກຂໍ້ມູນຂອງທ່ານ ເຊັ່ນ: ຊື່, ເບີໂທລະສັບ, ບົດບາດໜ້າທີ່, ພາສາທີ່ເວົ້າໄດ້, ແລະ ຮູບແບບການເຮັດວຽກ (ຢູ່ສະຖານທີ່ຈິງ ຫຼື ອອນລາຍ) ລົງໃນຕາຕະລາງ.
                      </span>
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Award className="h-4 w-4 text-orange-600 shrink-0 mt-1" />
                <span className="space-y-1">
                  {lang === 'lo' ? (
                    <span className="block text-[#0F2942]">
                      ອາສາສະໝັກທີ່ເຂົ້າຮ່ວມເຮັດວຽກຢ່າງໜ້ອຍ 1 ຮອບ (ບໍ່ວ່າຈະເປັນຢູ່ສະຖານທີ່ຈິງ ຫຼື ອອນລາຍ) ຈະໄດ້ຮັບໃບຢັ້ງຢືນຢ່າງເປັນທາງການເມື່ອສິ້ນສຸດໂຄງການ ໂດຍມີຊື່-ນາມສະກຸນຂອງທ່ານລະບຸໄວ້ໃນນັ້ນ.
                    </span>
                  ) : (
                    <>
                      <span className="block">
                        Volunteers who complete at least 1 shift (On-Site or Online) receive an official end-of-project Certificate with their full name.
                      </span>
                      <span className="block text-xs text-slate-500">
                        ອາສາສະໝັກທີ່ເຂົ້າຮ່ວມເຮັດວຽກຢ່າງໜ້ອຍ 1 ຮອບ (ບໍ່ວ່າຈະເປັນຢູ່ສະຖານທີ່ຈິງ ຫຼື ອອນລາຍ) ຈະໄດ້ຮັບໃບຢັ້ງຢືນຢ່າງເປັນທາງການເມື່ອສິ້ນສຸດໂຄງການ ໂດຍມີຊື່-ນາມສະກຸນຂອງທ່ານລະບຸໄວ້ໃນນັ້ນ.
                      </span>
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-orange-600 shrink-0 mt-1" />
                <span className="space-y-1">
                  {lang === 'lo' ? (
                    <span className="block text-[#0F2942]">
                      ມີກົດລະບຽບການລັອກການລົງທະບຽນລ່ວງໜ້າ 72 ຊົ່ວໂມງ (3 ມື້) ເພື່ອປ້ອງກັນບໍ່ໃຫ້ເກີດສະຖານະການຂາດແຄນອາສາສະໝັກຢ່າງກະທັນຫັນ, ເຊິ່ງອາດສົ່ງຜົນກະທົບຕໍ່ເດັກນ້ອຍທີ່ກຳລັງປິ່ນປົວຢູ່ໃນໂຮງໝໍ.
                    </span>
                  ) : (
                    <>
                      <span className="block">
                        Strict 72-hour (3-day) shift lock protects hospitalized children from sudden understaffing.
                      </span>
                      <span className="block text-xs text-slate-500">
                        ມີກົດລະບຽບການລັອກການລົງທະບຽນລ່ວງໜ້າ 72 ຊົ່ວໂມງ (3 ມື້) ເພື່ອປ້ອງກັນບໍ່ໃຫ້ເກີດສະຖານະການຂາດແຄນອາສາສະໝັກຢ່າງກະທັນຫັນ, ເຊິ່ງອາດສົ່ງຜົນກະທົບຕໍ່ເດັກນ້ອຍທີ່ກຳລັງປິ່ນປົວຢູ່ໃນໂຮງໝໍ.
                      </span>
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <MessageCircle className="h-4 w-4 text-orange-600 shrink-0 mt-1" />
                <span className="space-y-1">
                  {lang === 'lo' ? (
                    <span className="block text-[#0F2942]">
                      ລະບົບຈະສ້າງຂໍ້ຄວາມຢືນຢັນຜ່ານ WhatsApp ໃຫ້ໂດຍອັດຕະໂນມັດ, ເຊິ່ງທ່ານສາມາດນຳໃຊ້ເພື່ອເຂົ້າຮ່ວມກຸ່ມອາສາສະໝັກໂຮງໝໍມະໂຫສົດໄດ້ທັນທີ.
                    </span>
                  ) : (
                    <>
                      <span className="block">
                        Generate a pre-filled WhatsApp confirmation message and join the active Mahosot volunteer group immediately.
                      </span>
                      <span className="block text-xs text-slate-500">
                        ລະບົບຈະສ້າງຂໍ້ຄວາມຢືນຢັນຜ່ານ WhatsApp ໃຫ້ໂດຍອັດຕະໂນມັດ, ເຊິ່ງທ່ານສາມາດນຳໃຊ້ເພື່ອເຂົ້າຮ່ວມກຸ່ມອາສາສະໝັກໂຮງໝໍມະໂຫສົດໄດ້ທັນທີ.
                      </span>
                    </>
                  )}
                </span>
              </li>
            </ul>
          </aside>
        </div>

        <ConfirmDialog
          open={confirmStaticAuthResetOpen}
          title="Reset Browser Accounts & Setup?"
          description="This clears local accounts and Team Reset codes stored in this browser so you can register again with your Coordinator / Admin Access Code. Your shift schedule will stay intact."
          confirmLabel="Reset Browser Setup"
          onConfirm={() => {
            apiService.resetStaticBrowserAuth();
            setLeadCodeConfigured(true);
            setResetCodeConfigured(false);
            setResetCodeInput('');
            setLeadAccessCode('');
            setPassword('');
            setConfirmStaticAuthResetOpen(false);
            setErrorMsg(null);
            setAuthMode('register');
            setPreferredRole('Admin');
            setSuccessMsg(
              'Browser accounts reset. You can now register again with your Coordinator / Admin Access Code below.',
            );
          }}
          onCancel={() => setConfirmStaticAuthResetOpen(false)}
        />
      </div>
    );
  }

  // Logged-In Volunteer / Admin Profile Dashboard
  const isLead = isLeadOrAdminRole(currentUser.preferredRole);

  return (
    <div className="space-y-6">
      {successMsg && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-950 space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-orange-700" />
            <span>{successMsg}</span>
          </div>
          {lastShiftAlert && (() => {
            const { adminLink, leadLinks } =
              buildShiftLeadAndAdminWhatsAppLinks(
                lastShiftAlert.shift,
                getDisplayName(currentUser),
                lastShiftAlert.action,
                Boolean(lastShiftAlert.pendingAdminApproval),
              );
            return (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <span className="text-xs font-medium text-orange-900">
                  WhatsApp Alert:
                </span>
                <a
                  href={adminLink.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-orange-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-orange-800"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Notify {adminLink.name}
                </a>
                {leadLinks.map((lead) => (
                  <a
                    key={lead.name}
                    href={lead.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#0F2942] hover:bg-orange-100"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-orange-700" />
                    Notify Shift Lead: {lead.name}
                  </a>
                ))}
              </div>
            );
          })()}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Profile Header Card */}
      <section
        id="volunteer-profile-section"
        ref={profileSectionRef}
        className="rounded-2xl bg-white border border-slate-200 p-6 scroll-mt-20"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-orange-700">
              {currentUser.preferredRole} ·{' '}
              {currentUser.participationMode === 'online'
                ? 'Online Volunteer'
                : currentUser.participationMode === 'core_team'
                  ? 'BTG Core Team'
                  : 'On-Site'}{' '}
              ·{' '}
              {currentUser.languages}
              {currentUser.preferredRole === 'Admin'
                ? ' · Full Manual Edit Privileges Active'
                : ''}
            </p>
            <h1 className="mt-1 text-2xl font-bold text-[#0F2942]">
              {getDisplayName(currentUser)}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {lang === 'lo'
                ? 'ຊື່-ນາມສະກຸນພາສາອັງກິດ (ສຳລັບໃບຢັ້ງຢືນ): '
                : 'English Full Name (Certificate): '}
              <span className="font-semibold text-[#0F2942]">
                {currentUser.fullName}
              </span>
            </p>
            <p className="mt-1 font-mono-tabular text-sm text-slate-600">
              {currentUser.phone}
              {currentUser.email ? ` · ${currentUser.email}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={buildShiftConfirmationWhatsAppLink(
                getDisplayName(currentUser),
                currentUser.phone,
                myShifts,
              )}
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800 whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-4 w-4" />
              {copy.account.sendWaConfirm}
            </a>

            <button
              type="button"
              onClick={() => {
                setEditingProfile((v) => !v);
                setChangingPassword(false);
              }}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Edit3 className="h-3.5 w-3.5" />
              {copy.account.editProfile}
            </button>

            <button
              type="button"
              onClick={() => {
                setChangingPassword((v) => !v);
                setEditingProfile(false);
              }}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {copy.account.changePassword}
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              {copy.account.signOut}
            </button>
          </div>
        </div>

        {editingProfile && (
          <form
            onSubmit={handleSaveProfile}
            className="mt-6 pt-5 border-t border-slate-100 grid gap-4 sm:grid-cols-2"
          >
            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                {copy.account.fullNameLabel}
              </label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                {copy.account.nicknameLabel}
              </label>
              <input
                type="text"
                value={editNickname}
                onChange={(e) => setEditNickname(e.target.value)}
                placeholder="e.g. Som"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                {copy.account.phoneLabel}
              </label>
              <input
                type="tel"
                required
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                {copy.account.emailLabel}
              </label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                {copy.account.languagesLabel}
              </label>
              <select
                value={editLang}
                onChange={(e) => setEditLang(e.target.value as SpokenLanguages)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="LA">LA</option>
                <option value="EN">EN</option>
                <option value="LA+EN">LA+EN</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                {copy.account.roleLabel}
              </label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as VolunteerRole)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Volunteer">Volunteer</option>
                <option value="Registration/Translation">
                  Registration/Translation
                </option>
                <option value="Donation">Donation</option>
                <option value="Fundraising">Fundraising</option>
                <option value="Volunteer Lead">Volunteer Lead</option>
                <option value="Admin">Admin</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                {copy.account.modeLabel}
              </label>
              <select
                value={editMode}
                onChange={(e) => setEditMode(e.target.value as ParticipationMode)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="onsite">{copy.account.modeOnsite}</option>
                <option value="online">{copy.account.modeOnline}</option>
                <option value="core_team">BTG Core Team</option>
              </select>
            </div>

            {(editRole === 'Volunteer Lead' || editRole === 'Admin') &&
              !isLead && (
                <div className="sm:col-span-2 rounded-xl bg-orange-50/70 border border-orange-200 p-4 space-y-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                      Coordinator / Admin Access Code
                    </label>
                    {editRole === 'Admin' && (
                      <p className="text-xs text-slate-700 leading-relaxed mb-2">
                        {lang === 'lo'
                          ? 'ການປ່ຽນເປັນ Admin ຕ້ອງໃຫ້ຂໍ້ມູນທັງ 3 ຢ່າງກົງກັນ: ໜ້າທີ່ທີ່ສົນໃຈ (Admin), ຮູບແບບການເປັນອາສາ (BTG Core Team), ແລະ Coordinator / Admin Access Code. ຖ້າບໍ່ກົງກັນ 3 ຄັ້ງ, ລະບົບຈະແຈ້ງເຕືອນ Main Admin (Mailo).'
                          : 'Upgrading to Admin requires all 3 to match: Preferred Role (Admin), Participation Mode (BTG Core Team), and the Coordinator / Admin Access Code. After 3 mismatched attempts, Main Admin (Mailo) is notified.'}
                      </p>
                    )}
                    {editRole === 'Volunteer Lead' && (
                      <p className="text-xs text-slate-700 leading-relaxed mb-2">
                        {lang === 'lo'
                          ? 'ການປ່ຽນເປັນ Volunteer Leader ຕ້ອງໃຫ້ Admin ສ້າງລະຫັດສ່ວນບຸກຄົນໃຫ້ທ່ານກ່ອນ. ຂໍ້ມູນທັງ 4 ຢ່າງຕ້ອງກົງກັນ: ຊື່ ແລະ ນາມສະກຸນ, ເບີໂທ, ໜ້າທີ່ (Volunteer Lead), ແລະ Coordinator / Admin Access Code.'
                          : 'Upgrading to Volunteer Leader requires an Admin-issued individual code matching all 4: Full Name, Phone Number, Preferred Role (Volunteer Lead), and your Coordinator / Admin Access Code.'}
                      </p>
                    )}
                    <input
                      type="password"
                      required
                      value={editLeadCode}
                      onChange={(e) => setEditLeadCode(e.target.value)}
                      placeholder="Enter Coordinator / Admin Access Code"
                      className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
                    />
                  </div>
                  <p className="text-xs text-amber-900">
                    {lang === 'lo'
                      ? 'ໝາຍເຫດ: ກະລຸນາຈື່ ແລະ ບັນທຶກ Coordinator / Admin Access Code ໄວ້ ເພາະຈະຕ້ອງໃຊ້ເວລາທ່ານລືມລະຫັດຜ່ານ.'
                      : 'Remember / Note: Save your Coordinator / Admin Access Code — it will be used if you ever forget your password.'}
                  </p>
                </div>
              )}

            <div className="sm:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white"
              >
                {copy.account.saveProfile}
              </button>
            </div>
          </form>
        )}

        {changingPassword && (
          <form
            onSubmit={handleChangePasswordSubmit}
            className="mt-6 pt-5 border-t border-slate-100 grid gap-4 sm:grid-cols-3"
          >
            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                Current Password (if set)
              </label>
              <input
                type="password"
                value={currentPasswordInput}
                onChange={(e) => setCurrentPasswordInput(e.target.value)}
                placeholder="Enter current password"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                New Password (min 4 chars)
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={confirmNewPasswordInput}
                onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setChangingPassword(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Update Password'}
              </button>
            </div>
          </form>
        )}
      </section>

      {isLead && inspectedProfile && (
        <section className="rounded-2xl bg-white border-2 border-orange-300 p-6 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-orange-700">
                Profile &amp; Shift Recheck (Before Verify &amp; Unlock)
              </p>
              <h2 className="mt-1 text-xl font-bold text-[#0F2942]">
                {inspectedProfile.profile?.nickname?.trim()
                  ? `${inspectedProfile.profile.nickname} (${inspectedProfile.profile.fullName})`
                  : inspectedProfile.profile?.fullName ||
                    inspectedProfile.summary.fullName}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {inspectedProfile.profile
                  ? 'Registered Volunteer Account Matched'
                  : 'Shift / Roster Participant Record'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const target =
                    allCertificates.find(
                      (c) => c.key === inspectedProfile.summary.key,
                    ) || inspectedProfile.summary;
                  setSelectedCertificate(target);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Back to Certificate &amp; Verify &amp; Unlock
              </button>
              <button
                type="button"
                onClick={() => setInspectedProfile(null)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
            <div>
              <span className="block text-[11px] text-slate-500">
                English Full Name (Certificate){inspectedProfile.profile?.nickname ? ' · Nickname' : ''}
              </span>
              <span className="font-semibold text-[#0F2942]">
                {inspectedProfile.profile?.fullName ||
                  inspectedProfile.summary.fullName}
                {inspectedProfile.profile?.nickname
                  ? ` · ${inspectedProfile.profile.nickname}`
                  : ''}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">
                Phone / WhatsApp
              </span>
              <span className="font-mono-tabular font-semibold text-[#0F2942]">
                {inspectedProfile.profile?.phone ||
                  inspectedProfile.summary.phones?.join(', ') ||
                  'Not listed'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Email</span>
              <span className="font-semibold text-[#0F2942]">
                {inspectedProfile.profile?.email ||
                  inspectedProfile.summary.emails?.join(', ') ||
                  'Not listed'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">
                Role, Mode &amp; Languages
              </span>
              <span className="font-semibold text-[#0F2942]">
                {inspectedProfile.profile?.preferredRole ||
                  inspectedProfile.summary.roles.join(', ') ||
                  'Volunteer'}{' '}
                ·{' '}
                {(inspectedProfile.profile?.participationMode ||
                  inspectedProfile.summary.participationTypes[0]) === 'online'
                  ? 'Online Volunteer'
                  : (inspectedProfile.profile?.participationMode ||
                        inspectedProfile.summary.participationTypes[0]) ===
                      'core_team'
                    ? 'BTG Core Team'
                    : 'On-Site'}{' '}
                ·{' '}
                {inspectedProfile.profile?.languages ||
                  inspectedProfile.summary.languages}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-bold text-[#0F2942]">
              Recorded Shifts for{' '}
              {inspectedProfile.profile?.fullName ||
                inspectedProfile.summary.fullName}
            </h3>
            {(() => {
              const targetKey = inspectedProfile.summary.key;
              const targetPhoneDigits = (
                inspectedProfile.profile?.phone ||
                inspectedProfile.summary.phones?.[0] ||
                ''
              ).replace(/\D/g, '');
              const matchedShifts = shifts.filter((s) =>
                s.participants.some(
                  (p) =>
                    p.name.trim().toLowerCase() === targetKey ||
                    (inspectedProfile.profile &&
                      p.volunteerId === inspectedProfile.profile.id) ||
                    (targetPhoneDigits.length >= 7 &&
                      p.phone.replace(/\D/g, '') === targetPhoneDigits),
                ),
              );
              if (matchedShifts.length === 0) {
                return (
                  <p className="text-xs text-slate-500">
                    No shift slots recorded (manual or external donor/fundraiser
                    entry).
                  </p>
                );
              }
              return (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {matchedShifts.map((s) => {
                    const p = s.participants.find(
                      (item) =>
                        item.name.trim().toLowerCase() === targetKey ||
                        (inspectedProfile.profile &&
                          item.volunteerId === inspectedProfile.profile.id) ||
                        (targetPhoneDigits.length >= 7 &&
                          item.phone.replace(/\D/g, '') === targetPhoneDigits),
                    );
                    const effectiveStatus =
                      p?.status === 'Complete' ||
                      (s.status === 'Complete' && p?.status !== 'Not show up')
                        ? 'Complete'
                        : p?.status || s.status;
                    return (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-mono-tabular font-semibold text-[#0F2942]">
                            {s.date} ({s.timeRange})
                          </span>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="font-medium text-slate-700">
                            {s.activities.join(', ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="text-slate-500">
                            {p?.role || 'Volunteer'}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              effectiveStatus === 'Complete'
                                ? 'bg-emerald-50 text-emerald-800'
                                : effectiveStatus === 'Not show up'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {effectiveStatus}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {currentUser.preferredRole === 'Admin' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F2942] flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-orange-700" />
                {lang === 'lo'
                  ? 'ອະນຸມັດ Volunteer Leaders & ລະຫັດສ່ວນບຸກຄົນ (Admin ເທົ່ານັ້ນ)'
                  : 'Authorized Volunteer Leaders & Individual Access Codes (Admin Only)'}
              </h2>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {lang === 'lo'
                  ? 'Admin ຕ້ອງສ້າງ ຊື່ ແລະ ນາມສະກຸນ, ເບີໂທ ແລະ Coordinator / Admin Access Code ສ່ວນບຸກຄົນໃຫ້ Volunteer Leader ແຕ່ລະຄົນທີ່ນີ້ກ່ອນ. ຂໍ້ມູນທັງ 4 ຢ່າງ (ຊື່ ແລະ ນາມສະກຸນ, ເບີໂທ, Volunteer Lead, ແລະ ລະຫັດ) ຕ້ອງກົງກັນເວລາລົງທະບຽນ ຫຼື ຕັ້ງລະຫັດຜ່ານໃໝ່.'
                  : 'Create each new Volunteer Leader’s Full Name, Phone Number, and individual Coordinator / Admin Access Code here first. All 4 (Full Name, Phone Number, Volunteer Lead role, and individual code) must match when they register or reset their password.'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-[#0F2942]">
              {leadGrants.length} Authorized
            </span>
          </div>

          <form
            onSubmit={handleSaveLeadGrant}
            className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end rounded-xl border border-orange-200 bg-orange-50/40 p-4"
          >
            <div>
              <label
                htmlFor="lead-grant-name"
                className="block text-[11px] font-semibold text-[#0F2942] mb-1"
              >
                Full Name (ຊື່ ແລະ ນາມສະກຸນ)
              </label>
              <input
                id="lead-grant-name"
                type="text"
                required
                minLength={2}
                value={leadGrantName}
                onChange={(e) => setLeadGrantName(e.target.value)}
                placeholder="e.g. Mailo Khamsay"
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0F2942]"
              />
            </div>
            <div>
              <label
                htmlFor="lead-grant-phone"
                className="block text-[11px] font-semibold text-[#0F2942] mb-1"
              >
                Phone Number (ເບີໂທ)
              </label>
              <input
                id="lead-grant-phone"
                type="tel"
                required
                minLength={7}
                value={leadGrantPhone}
                onChange={(e) => setLeadGrantPhone(e.target.value)}
                placeholder="e.g. 02098007890"
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0F2942]"
              />
            </div>
            <div>
              <label
                htmlFor="lead-grant-code"
                className="block text-[11px] font-semibold text-[#0F2942] mb-1"
              >
                Individual Access Code (min 4 chars)
              </label>
              <input
                id="lead-grant-code"
                type="text"
                required
                minLength={4}
                value={leadGrantCode}
                onChange={(e) => setLeadGrantCode(e.target.value)}
                placeholder="e.g. Mailo_007"
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0F2942]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={
                  busy ||
                  leadGrantName.trim().length < 2 ||
                  leadGrantPhone.trim().length < 7 ||
                  leadGrantCode.trim().length < 4
                }
                className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-orange-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {editingGrantId ? 'Save Updated Leader' : 'Authorize Volunteer Leader'}
              </button>
              {editingGrantId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingGrantId(null);
                    setLeadGrantName('');
                    setLeadGrantPhone('');
                    setLeadGrantCode('');
                  }}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {leadGrants.length === 0 ? (
            <p className="text-xs text-slate-500">
              {lang === 'lo'
                ? 'ຍັງບໍ່ມີລາຍຊື່ Volunteer Leader ທີ່ໄດ້ຮັບອະນຸມັດ. ກະລຸນາເພີ່ມຊື່, ເບີໂທ, ແລະ ລະຫັດສ່ວນບຸກຄົນດ້ານເທິງກ່ອນ.'
                : 'No Volunteer Leaders authorized yet. Add their Full Name, Phone Number, and individual Access Code above before they register.'}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-3 py-2">Full Name (ຊື່ ແລະ ນາມສະກຸນ)</th>
                    <th className="px-3 py-2">Phone Number</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Created / Updated</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leadGrants.map((grant) => (
                    <tr key={grant.id}>
                      <td className="px-3 py-2 font-semibold text-[#0F2942]">
                        {grant.fullName}
                      </td>
                      <td className="px-3 py-2 font-mono-tabular text-slate-700">
                        {grant.phone}
                      </td>
                      <td className="px-3 py-2">
                        {grant.registeredUserId ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Registered
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            Awaiting Registration
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-500">
                        {new Date(grant.updatedAt || grant.createdAt).toLocaleDateString()}{' '}
                        · by {grant.createdBy}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGrantId(grant.id);
                              setLeadGrantName(grant.fullName);
                              setLeadGrantPhone(grant.phone);
                              setLeadGrantCode('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-50"
                          >
                            <KeyRound className="h-3 w-3" />
                            Update Code
                          </button>
                          <button
                            type="button"
                            onClick={() => setRevokeGrantTarget(grant)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            Revoke
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {isLead && (
        <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F2942] flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-orange-700" />
                Volunteer Password Reset Code (Admin / Lead)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {hasEnvResetCode
                  ? 'The shared volunteer reset code is configured via server environment Secrets (VOLUNTEER_RESET_CODE).'
                  : resetCodeConfigured
                    ? 'Shared team reset code is active. Volunteers who forgot their password can use it to set a new password.'
                    : 'No volunteer reset code is set yet. Enter a shared team code below to enable self-service password resets.'}
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${
                resetCodeConfigured
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {resetCodeConfigured ? 'Active' : 'Not Configured'}
            </span>
          </div>

          {!hasEnvResetCode && (
            <form
              onSubmit={handleAdminUpdateResetCode}
              className="flex flex-wrap items-center gap-2.5"
            >
              <input
                type="text"
                required
                minLength={4}
                value={adminNewResetCode}
                onChange={(e) => setAdminNewResetCode(e.target.value)}
                placeholder="Set or update shared volunteer reset code (min 4 chars)"
                className="flex-1 min-w-[240px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0F2942]"
              />
              <button
                type="submit"
                disabled={busy || adminNewResetCode.trim().length < 4}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {resetCodeConfigured ? 'Update Reset Code' : 'Activate Reset Code'}
              </button>
            </form>
          )}

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-orange-700" />
                <span className="text-xs font-bold text-[#0F2942]">
                  Recorded Registered &amp; Login Accounts ({recordedUsers.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowRecordedUsers((v) => !v)}
                className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-50"
              >
                {showRecordedUsers ? 'Hide List' : 'View Login Records'}
              </button>
            </div>

            {showRecordedUsers && (
              recordedUsers.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No registered volunteer accounts recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <th className="px-3 py-2">Nickname / Full Name</th>
                        <th className="px-3 py-2">Phone / Email</th>
                        <th className="px-3 py-2">Role &amp; Mode</th>
                        <th className="px-3 py-2">Last Login</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {recordedUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="px-3 py-2 font-semibold text-[#0F2942]">
                            <div>{getDisplayName(u)}</div>
                            {u.nickname?.trim() && (
                              <div className="text-[11px] font-normal text-slate-500">
                                {u.fullName}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-slate-600">
                            {u.phone}
                            {u.email ? ` · ${u.email}` : ''}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {u.preferredRole} ·{' '}
                            {u.participationMode === 'online'
                              ? 'Online'
                              : u.participationMode === 'core_team'
                                ? 'BTG Core Team'
                                : 'On-Site'}{' '}
                            · {u.languages}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-slate-500">
                            {new Date(u.lastLoginAt || u.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        </section>
      )}

      {/* My Project Certificate Eligibility Card */}
      {myCertificateSummary && (
        <section className="rounded-2xl bg-white border border-slate-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Award className="h-6 w-6 text-orange-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-lg font-bold text-[#0F2942]">
                  {copy.certificates.title}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Certificate Name:{' '}
                  <span className="font-semibold text-[#0F2942]">
                    {myCertificateSummary.fullName}
                  </span>{' '}
                  · Type:{' '}
                  <span className="font-semibold text-[#0F2942]">
                    {getCertificateTypeLabel(
                      myCertificateSummary.certificateType,
                      lang,
                    )}
                  </span>{' '}
                  · Completed:{' '}
                  <span className="font-mono-tabular font-bold text-[#0F2942]">
                    {myCertificateSummary.completedCount}
                  </span>{' '}
                  ({myCertificateSummary.onsiteCompletedCount} On-Site,{' '}
                  {myCertificateSummary.onlineCompletedCount} Online)
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {myCertificateSummary.verified
                    ? projectReleaseStatus.projectEnded
                      ? `${copy.certificates.unlockedLabel}${
                          myCertificateSummary.verifiedBy
                            ? ` by ${myCertificateSummary.verifiedBy}`
                            : ''
                        } — ID: ${myCertificateSummary.certificateId}`
                      : lang === 'lo'
                        ? `ຢືນຢັນແລ້ວ · ຈະເປີດໃຫ້ດາວໂຫຼດຫຼັງຈົບໂຄງການ (${projectReleaseStatus.releaseDateLabel}) — 1 ຄົນຕໍ່ 1 ໃບ`
                        : `Pre-Verified${
                            myCertificateSummary.verifiedBy
                              ? ` by ${myCertificateSummary.verifiedBy}`
                              : ''
                          } · Releases at End of Project (${projectReleaseStatus.releaseDateLabel}) — 1 certificate per person`
                    : `${copy.certificates.pendingVerifyLabel} · ${
                        lang === 'lo'
                          ? `ອອກໃຫ້ຫຼັງຈົບໂຄງການ (${projectReleaseStatus.releaseDateLabel}) · 1 ຄົນຕໍ່ 1 ໃບ`
                          : `Releases at End of Project (${projectReleaseStatus.releaseDateLabel}) · 1 certificate per person`
                      }`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setInspectedProfile(null);
                  setEditingProfile(true);
                  setChangingPassword(false);
                  scrollToProfileSection();
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 whitespace-nowrap"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Recheck Profile
              </button>
              <button
                type="button"
                onClick={() => setSelectedCertificate(myCertificateSummary)}
                className={`min-h-[42px] inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap ${
                  myCertificateSummary.verified &&
                  projectReleaseStatus.projectEnded
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Award className="h-4 w-4" />
                {myCertificateSummary.verified &&
                projectReleaseStatus.projectEnded
                  ? copy.certificates.printPdfBtn
                  : myCertificateSummary.verified
                    ? lang === 'lo'
                      ? `ເບິ່ງສະຖານະ (${projectReleaseStatus.releaseDateLabel})`
                      : `View Status (Releases ${projectReleaseStatus.releaseDateLabel})`
                    : copy.certificates.viewDownloadBtn}
              </button>
            </div>
          </div>
        </section>
      )}

      {isLead && pendingCancelRequests.length > 0 && (
        <section className="rounded-2xl bg-rose-50/60 border-2 border-rose-300 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F2942] flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-rose-800" />
                {lang === 'lo'
                  ? `ຄຳຂໍຍົກເລີກກະ (< 1 ອາທິດ) — Admin / ຜູ້ນຳອາສາກວດສອບ (${pendingCancelRequests.length})`
                  : `Cancellation Verification Queue (< 1 Week) (${pendingCancelRequests.length})`}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {lang === 'lo'
                  ? 'Admin ຫຼື ຜູ້ນຳອາສາຕ້ອງກວດສອບເຫດຜົນ ແລະ ຢືນຢັນວ່າມີຄົນປ່ຽນແທນກ່ອນອະນຸມັດ.'
                  : 'Admin or Volunteer Leader: verify good reason and volunteer coverage before approving cancellation.'}
              </p>
            </div>
          </div>
          <div className="divide-y divide-rose-200/70 rounded-xl border border-rose-200 bg-white">
            {pendingCancelRequests.map(({ shift, participant }) => {
              const shiftCap = getShiftCapacityState(shift);
              return (
                <div
                  key={`acct-cancel-${shift.id}-${participant.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="space-y-1 max-w-2xl">
                    <div>
                      <span className="font-bold text-[#0F2942]">
                        {getDisplayName(participant)}
                      </span>{' '}
                      <span className="text-slate-600">
                        ({participant.role} · {participant.languages} · {participant.phone})
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Shift:{' '}
                      <span className="font-mono-tabular font-semibold text-[#0F2942]">
                        {shift.date} ({shift.timeRange})
                      </span>{' '}
                      — {shift.activities.join(', ')} ·{' '}
                      <span className="font-semibold text-orange-800">
                        {shiftCap.regularCount}/{shiftCap.standardLimit} Vol
                      </span>
                    </div>
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-slate-800">
                      <span className="font-semibold text-[#0F2942]">Reason:</span>{' '}
                      {participant.cancelRequest?.reason}
                      <span className="mx-1.5 text-slate-300">|</span>
                      <span className="font-semibold text-[#0F2942]">Cover:</span>{' '}
                      {participant.cancelRequest?.coverVolunteer}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleAccountCancelDecision(
                          shift,
                          participant,
                          'approve',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verify &amp; Approve Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleAccountCancelDecision(
                          shift,
                          participant,
                          'decline',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {currentUser.preferredRole === 'Admin' && pendingShiftApprovals.length > 0 && (
        <section className="rounded-2xl bg-amber-50/70 border-2 border-amber-300 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F2942] flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-amber-800" />
                Admin Approval Queue: 6th+ Volunteers ({pendingShiftApprovals.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Approve or decline extra volunteer requests beyond 5 regular volunteers per shift. Volunteer Leaders &amp; BTG Core Team are unlimited.
              </p>
            </div>
          </div>
          <div className="divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white">
            {pendingShiftApprovals.map(({ shift, participant }) => (
              <div
                key={`${shift.id}-${participant.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-bold text-[#0F2942]">
                    {getDisplayName(participant)}
                  </span>{' '}
                  <span className="text-slate-600">
                    ({participant.role} · {participant.languages} · {participant.phone})
                  </span>
                  <div className="mt-0.5 text-slate-500">
                    Shift:{' '}
                    <span className="font-mono-tabular font-semibold text-[#0F2942]">
                      {shift.date} ({shift.timeRange})
                    </span>{' '}
                    — {shift.activities.join(', ')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleAccountApprovalDecision(shift, participant, 'approve')
                    }
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleAccountApprovalDecision(shift, participant, 'decline')
                    }
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {(isLead || notifications.length > 0) && (
        <section className="rounded-2xl bg-white border border-orange-200 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-orange-700" />
              <div>
                <h2 className="text-base font-bold text-[#0F2942]">
                  Notifications &amp; Updates ({unreadNotificationCount} unread)
                </h2>
                <p className="text-xs text-slate-500">
                  {currentUser.preferredRole === 'Admin'
                    ? 'Admin alert log: shift joins, cancellations, approvals & schedule changes.'
                    : isLead
                      ? 'Volunteer Lead alert log: updates for shifts you lead & Admin changes.'
                      : 'Updates from Admin, Volunteer Leader & changes related to your shifts or certificate.'}
                </p>
              </div>
            </div>
            {unreadNotificationCount > 0 && onMarkNotificationsRead && (
              <button
                type="button"
                onClick={() => onMarkNotificationsRead()}
                className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-[#0F2942] hover:bg-slate-100"
              >
                <CheckCheck className="h-3.5 w-3.5 text-orange-700" />
                Mark all read
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-[#FAF9F6] px-4 py-4 text-xs text-slate-500">
              No notifications yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 max-h-64 overflow-y-auto">
              {notifications.slice(0, 15).map((n) => {
                const isUnread = !n.readByUserIds.includes(currentUser.id);
                const badge = getNotificationBadgeMeta(n);
                return (
                  <div
                    key={n.id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs ${
                      isUnread ? 'bg-orange-50/50' : 'bg-white'
                    }`}
                  >
                    <div>
                      <span
                        className={`mr-2 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.badgeClass}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-bold text-[#0F2942]">
                        {n.summary || n.volunteerName}
                      </span>{' '}
                      <span className="text-slate-600">
                        {!n.summary ? `(${n.volunteerPhone}) · ` : '· '}
                        {n.shiftDate} ({n.shiftTimeRange}) —{' '}
                        {n.shiftActivities.join(', ')}
                      </span>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {n.actorName
                          ? `From ${n.actorRole || 'Team'}: ${n.actorName} · `
                          : ''}
                        Shift Lead(s):{' '}
                        {n.shiftLeaders
                          .map((l) =>
                            resolveLeaderDisplayName(l, directoryLeaders),
                          )
                          .join(', ') || 'Admin'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-[11px] text-slate-400">
                        {new Date(n.createdAt).toLocaleString()}
                      </span>
                      {isUnread && onMarkNotificationsRead && (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationsRead(n.id)}
                          className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-100"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* My Upcoming Shifts */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942]">
              {copy.account.myShiftsTitle}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Shifts within 72 hours are locked to protect ward coverage.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateSchedule}
            className="min-h-[38px] rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-[#0F2942] hover:bg-slate-50"
          >
            Browse All Shifts
          </button>
        </div>

        {myShifts.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-[#FAF9F6] p-8 text-center">
            <p className="text-sm text-slate-600">
              You have not joined any upcoming shifts yet.
            </p>
            <button
              type="button"
              onClick={onNavigateSchedule}
              className="mt-3 min-h-[40px] rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800"
            >
              Join a Shift in Volunteer Schedule
            </button>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {myShifts.map((shift) => {
              const locked = isShiftWithin72Hours(shift);
              const withinOneWeek = isShiftWithinOneWeek(shift);
              const userDigits = currentUser.phone.replace(/\D/g, '');
              const mySlot = shift.participants.find(
                (p) =>
                  p.volunteerId === currentUser.id ||
                  (userDigits.length >= 7 &&
                    p.phone.replace(/\D/g, '') === userDigits),
              );
              const isPendingAdmin =
                getParticipantApprovalStatus(mySlot) === 'pending_admin';
              const isPendingCancel =
                mySlot?.cancelRequest?.status === 'pending_approval';
              return (
                <div
                  key={shift.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-tabular font-semibold text-[#0F2942]">
                        {shift.date}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{shift.timeRange}</span>
                      {isPendingAdmin && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            {copy.schedule.pendingApprovalBadge}
                          </span>
                        </>
                      )}
                      {isPendingCancel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-900">
                            {lang === 'lo'
                              ? 'ລໍຖ້າ Admin/ຜູ້ນຳອະນຸມັດຍົກເລີກ'
                              : 'Cancel Pending Lead/Admin Approval'}
                          </span>
                        </>
                      )}
                      {locked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                            <Lock className="h-3.5 w-3.5" />
                            {copy.schedule.lockedBadge}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-bold text-[#0F2942]">
                      {shift.activities.join(', ')}
                    </p>
                    <p className="text-xs text-slate-500">
                      Leads:{' '}
                      {shift.leaders
                        .map((l) =>
                          resolveLeaderDisplayName(l, directoryLeaders),
                        )
                        .join(', ')}
                    </p>
                    {isPendingCancel && mySlot?.cancelRequest && (
                      <p className="mt-1 text-xs text-amber-900">
                        Reason: {mySlot.cancelRequest.reason} · Cover:{' '}
                        {mySlot.cancelRequest.coverVolunteer}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isPendingCancel ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleWithdrawCancelRequest(shift)}
                          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 whitespace-nowrap"
                        >
                          {lang === 'lo' ? 'ຖອນຄຳຂໍ (Keep Shift)' : 'Keep Shift'}
                        </button>
                        <a
                          href={buildEmergencyLeadWhatsAppLink(
                            shift,
                            getDisplayName(currentUser),
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-200 whitespace-nowrap"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp Lead
                        </a>
                      </>
                    ) : withinOneWeek && !isLead && !isPendingAdmin ? (
                      <>
                        {!locked && (
                          <button
                            type="button"
                            onClick={() => openEditShiftModal(shift)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] hover:bg-orange-50 hover:border-orange-300 whitespace-nowrap"
                          >
                            <Edit3 className="h-3.5 w-3.5 text-orange-700" />
                            {copy.schedule.editShift}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCancelRequestTarget(shift)}
                          className="min-h-[40px] rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap"
                        >
                          {lang === 'lo'
                            ? 'ຂໍຍົກເລີກ (< 7 ວັນ)'
                            : 'Request Cancel (< 7d)'}
                        </button>
                        {locked && (
                          <a
                            href={buildEmergencyLeadWhatsAppLink(
                              shift,
                              getDisplayName(currentUser),
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-200 whitespace-nowrap"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp Lead
                          </a>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditShiftModal(shift)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] hover:bg-orange-50 hover:border-orange-300 whitespace-nowrap"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-orange-700" />
                          {copy.schedule.editShift}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelTarget(shift)}
                          className="min-h-[40px] rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap"
                        >
                          {copy.schedule.leaveShift}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Volunteer Completion Roster & Admin Online Volunteer Quick-Add */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942]">
              {copy.certificates.rosterTitle}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {copy.certificates.subtitle}
            </p>
            <p className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50/70 px-3 py-1 text-[11px] font-semibold text-[#0F2942]">
              <Award className="h-3.5 w-3.5 text-orange-700 shrink-0" />
              {lang === 'lo'
                ? `ນະໂຍບາຍ: 1 ຄົນໄດ້ຮັບພຽງ 1 ໃບເທົ່ານັ້ນ · ໃບຢັ້ງຢືນຈະອອກໃຫ້ຫຼັງຈົບໂຄງການ (${projectReleaseStatus.releaseDateLabel})`
                : `Policy: Strictly 1 certificate per person · Download & PDF printing unlock at the end of the project (${projectReleaseStatus.releaseDateLabel})`}
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={certSearch}
              onChange={(e) => setCertSearch(e.target.value)}
              placeholder={copy.certificates.lookupPlaceholder}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs text-[#0F2942]"
            />
          </div>
        </div>

        {isLead && (
          <form
            onSubmit={handleRecordOnlineVolunteer}
            className="rounded-xl border border-orange-200 bg-orange-50/60 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F2942]">
              <Globe className="h-4 w-4 text-orange-700" />
              <span>{copy.certificates.addOnlineTitle}</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <input
                type="text"
                required
                value={onlineName}
                onChange={(e) => setOnlineName(e.target.value)}
                placeholder="Volunteer Full Name *"
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                value={onlineTask}
                onChange={(e) => setOnlineTask(e.target.value)}
                placeholder="Online Task (e.g. Posters, Translation)"
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="date"
                required
                value={onlineDate}
                onChange={(e) => setOnlineDate(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
              />
              <select
                value={onlineStatus}
                onChange={(e) => setOnlineStatus(e.target.value as ShiftStatus)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="Complete">Complete (Issue Cert)</option>
                <option value="Pending">Pending</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="tel"
                  value={onlinePhone}
                  onChange={(e) => setOnlinePhone(e.target.value)}
                  placeholder="Phone (optional)"
                  className="min-h-[36px] w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
                <select
                  value={onlineLang}
                  onChange={(e) => setOnlineLang(e.target.value as SpokenLanguages)}
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                >
                  <option value="LA">LA</option>
                  <option value="LA+EN">LA+EN</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy || onlineName.trim().length < 2}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Online Volunteer
              </button>
            </div>
          </form>
        )}

        {isLead && (
          <form
            onSubmit={handleAddAndVerifyCustomCertificate}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F2942]">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <span>{copy.certificates.addCustomCertTitle}</span>
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                {projectReleaseStatus.projectEnded
                  ? '1 certificate per person · Ready to issue'
                  : `1 certificate per person · Unlocks at end of project (${projectReleaseStatus.releaseDateLabel})`}
              </span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
              <input
                type="text"
                required
                value={customCertName}
                onChange={(e) => setCustomCertName(e.target.value)}
                placeholder="Recipient Full Name *"
                className="lg:col-span-3 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <select
                value={customCertType}
                onChange={(e) =>
                  setCustomCertType(e.target.value as CertificateType)
                }
                className="lg:col-span-3 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="donation">Generous Donation</option>
                <option value="fundraising">Fundraising &amp; Donations</option>
                <option value="volunteer">Volunteer</option>
                <option value="volunteer_leader">Volunteer Leader</option>
              </select>
              <input
                type="text"
                required
                value={customCertPeriod}
                onChange={(e) => setCustomCertPeriod(e.target.value)}
                placeholder="Month / Year (e.g. January 2027)"
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={customCertNote}
                onChange={(e) => setCustomCertNote(e.target.value)}
                placeholder="Note (e.g. Verified donor / attended)"
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={
                  busy ||
                  customCertName.trim().length < 2 ||
                  Boolean(existingCustomCertMatch)
                }
                className="lg:col-span-2 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {projectReleaseStatus.projectEnded
                  ? 'Verify & Add'
                  : 'Pre-Verify & Queue'}
              </button>
            </div>
            {existingCustomCertMatch && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                <span>
                  Only 1 certificate per person is allowed:{' '}
                  <strong>{existingCustomCertMatch.fullName}</strong> already has
                  a{' '}
                  <strong>
                    {getCertificateTypeLabel(
                      existingCustomCertMatch.certificateType,
                      lang,
                    )}
                  </strong>{' '}
                  record (
                  {existingCustomCertMatch.verified ? 'Verified' : 'Pending'}).
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCertificate(existingCustomCertMatch)}
                  className="min-h-[30px] rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap"
                >
                  Open Existing Record
                </button>
              </div>
            )}
          </form>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="px-4 py-3">Recipient Full Name</th>
                <th className="px-4 py-3">Certificate Type &amp; Period</th>
                <th className="px-4 py-3">Completed</th>
                <th className="px-4 py-3">Verification Gate</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCertificates.map((c) => (
                <tr key={c.key} className="hover:bg-orange-50/30">
                  <td className="px-4 py-3 font-semibold text-[#0F2942]">
                    {c.fullName}
                    <div className="text-[11px] font-normal text-slate-500">
                      {c.source === 'manual'
                        ? 'External Donor / Custom Record · 1 cert'
                        : `${c.participationTypes
                            .map((m) =>
                              m === 'online'
                                ? 'Online'
                                : m === 'core_team'
                                  ? 'BTG Core Team'
                                  : 'On-Site',
                            )
                            .join(' & ')} · ${c.languages}`}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <div className="font-semibold text-[#0F2942]">
                      {getCertificateTypeLabel(c.certificateType, lang)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {c.periodLabel}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono-tabular font-semibold text-[#0F2942]">
                    {c.source === 'manual'
                      ? 'Verified Entry'
                      : `${c.completedCount} / ${c.totalJoinedCount}`}
                    {c.source !== 'manual' && (
                      <div className="text-[11px] font-normal text-slate-500">
                        {c.onsiteCompletedCount} on-site ·{' '}
                        {c.onlineCompletedCount} online
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {c.verified ? (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {projectReleaseStatus.projectEnded
                            ? 'Verified & Issued'
                            : 'Pre-Verified'}
                        </span>
                        <div className="text-[11px] text-slate-500">
                          {projectReleaseStatus.projectEnded
                            ? c.verifiedBy
                              ? `by ${c.verifiedBy}`
                              : 'Ready to download'
                            : `Releases ${projectReleaseStatus.releaseDateLabel}${
                                c.verifiedBy ? ` · by ${c.verifiedBy}` : ''
                              }`}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                          <Lock className="h-3.5 w-3.5" />
                          Pending Verification
                        </span>
                        <div className="text-[11px] text-slate-500">
                          {c.completedCount >= 1
                            ? `Needs Admin check · Releases ${projectReleaseStatus.releaseDateLabel}`
                            : `No completed shift yet · Releases ${projectReleaseStatus.releaseDateLabel}`}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {isLead && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleQuickToggleVerify(c, !c.verified)
                          }
                          className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                            c.verified
                              ? 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                              : 'bg-emerald-700 text-white hover:bg-emerald-800'
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {c.verified
                            ? 'Revoke'
                            : projectReleaseStatus.projectEnded
                              ? 'Verify'
                              : 'Pre-Verify'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedCertificate(c)}
                        className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                          c.verified && projectReleaseStatus.projectEnded
                            ? 'bg-orange-700 text-white hover:bg-orange-800'
                            : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Award className="h-3.5 w-3.5" />
                        {isLead
                          ? 'Type / View'
                          : c.verified && projectReleaseStatus.projectEnded
                            ? 'Print / Save'
                            : c.verified
                              ? `Releases ${projectReleaseStatus.releaseDateLabel}`
                              : 'Status'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Upcoming Shift?"
        description={
          cancelTarget
            ? `Are you sure you want to leave the ${cancelTarget.date} (${cancelTarget.timeRange}) shift? Please notify the volunteer WhatsApp group so the team can rebalance coverage.`
            : ''
        }
        confirmLabel="Cancel Shift"
        tone="danger"
        loading={busy}
        onConfirm={handleConfirmCancelShift}
        onCancel={() => setCancelTarget(null)}
      />

      <CancelShiftRequestModal
        open={Boolean(cancelRequestTarget)}
        shift={cancelRequestTarget}
        lang={lang}
        loading={busy}
        onSubmit={handleSubmitCancelRequest}
        onCancel={() => {
          if (!busy) setCancelRequestTarget(null);
        }}
      />

      {editShiftTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-my-shift-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2
                  id="edit-my-shift-title"
                  className="text-lg font-bold text-[#0F2942]"
                >
                  {copy.schedule.editShift}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {editShiftTarget.date} · {editShiftTarget.timeRange} —{' '}
                  {editShiftTarget.activities.join(', ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditShiftTarget(null)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMyShiftEdit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  Shift Date &amp; Activity (Change / Reschedule Shift)
                </label>
                <select
                  value={editTargetShiftId}
                  onChange={(e) => setEditTargetShiftId(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F2942]"
                >
                  <option value={editShiftTarget.id}>
                    Keep current: {editShiftTarget.date} ({editShiftTarget.timeRange}) —{' '}
                    {editShiftTarget.activities.join(', ')}
                  </option>
                  {availableRescheduleShifts.map((s) => {
                    const sCap = getShiftCapacityState(s);
                    const exempt = isExemptFromShiftLimit(currentUser);
                    const suffix =
                      !exempt && sCap.needsAdminApproval
                        ? `${sCap.regularCount}/${sCap.standardLimit} · Needs Admin Approval`
                        : `${sCap.regularCount}/${sCap.standardLimit} Vol`;
                    return (
                      <option key={s.id} value={s.id}>
                        Move to: {s.date} ({s.timeRange}) — {s.activities.join(', ')} ({suffix})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                    {copy.account.roleLabel}
                  </label>
                  <select
                    value={editSlotRole}
                    onChange={(e) =>
                      setEditSlotRole(e.target.value as VolunteerRole)
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F2942]"
                  >
                    <option value="Volunteer">Volunteer</option>
                    <option value="Registration/Translation">
                      Registration/Translation
                    </option>
                    <option value="Donation">Donation</option>
                    <option value="Fundraising">Fundraising</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                    {copy.account.languagesLabel}
                  </label>
                  <select
                    value={editSlotLang}
                    onChange={(e) =>
                      setEditSlotLang(e.target.value as SpokenLanguages)
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F2942]"
                  >
                    <option value="LA">LA (ພາສາລາວ)</option>
                    <option value="EN">EN (ອັງກິດ)</option>
                    <option value="LA+EN">LA+EN (ລາວ + ອັງກິດ)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                  {copy.account.modeLabel}
                </label>
                <select
                  value={editSlotMode}
                  onChange={(e) =>
                    setEditSlotMode(e.target.value as ParticipationMode)
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F2942]"
                >
                  <option value="onsite">{copy.account.modeOnsite}</option>
                  <option value="online">{copy.account.modeOnline}</option>
                  <option value="core_team">BTG Core Team</option>
                </select>
              </div>

              {(shifts.find((s) => s.id === editTargetShiftId) || editShiftTarget)
                .category === 'registration' && (
                <div>
                  <label className="block text-xs font-semibold text-[#0F2942] mb-1">
                    Registration Desk Assignment
                  </label>
                  <select
                    value={editSlotDesk}
                    onChange={(e) =>
                      setEditSlotDesk(e.target.value as RegistrationDeskType)
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F2942]"
                  >
                    <option value="Registration Desk">Registration Desk</option>
                    <option value="Computer Desk">Computer Desk</option>
                    <option value="Discharge Desk">Discharge Desk</option>
                    <option value="Nurses Desk Support">
                      Nurses Desk Support
                    </option>
                    <option value="Exam Room Translation">
                      Exam Room Translation
                    </option>
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditShiftTarget(null)}
                  className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800 disabled:opacity-50"
                >
                  {busy ? 'Updating...' : 'Save Shift Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CertificateModal
        open={Boolean(activeSelectedCertificate)}
        lang={lang}
        summary={activeSelectedCertificate}
        currentUser={currentUser}
        canVerify={isLead}
        projectReleaseStatus={projectReleaseStatus}
        onVerifyChange={onVerifyCertificate}
        onGoToProfile={handleGoToProfileFromCertificate}
        onClose={() => setSelectedCertificate(null)}
      />

      <ConfirmDialog
        open={Boolean(revokeGrantTarget)}
        title="Revoke Volunteer Leader Authorization?"
        description={
          revokeGrantTarget
            ? `Remove individual Volunteer Leader code access for ${revokeGrantTarget.fullName} (${revokeGrantTarget.phone})? They will no longer be able to register or reset a Volunteer Leader account with that code unless re-authorized.`
            : ''
        }
        confirmLabel="Revoke Access"
        onConfirm={handleConfirmRevokeLeadGrant}
        onCancel={() => setRevokeGrantTarget(null)}
      />
    </div>
  );
};
