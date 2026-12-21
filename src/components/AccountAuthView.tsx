import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  GitMerge,
  KeyRound,
  Loader2,
  LogIn,
  MessageCircle,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  normalizePhoneDisplay,
  normalizePhoneKey,
} from '../utils/phoneAuth.ts';
import {
  DuplicateMatchCandidate,
  DuplicateMatchReason,
  ParticipationMode,
  SpokenLanguages,
  UILanguage,
  VolunteerRole,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  apiService,
  isStaticHostMode,
  type SupportDirectoryState,
} from '../services/apiService.ts';
import {
  firebaseGoogleSignIn,
  formatFirebaseAuthError,
  MAIN_ADMIN_EMAIL,
} from '../firebase.ts';
import {
  googleWorkspaceSignIn,
  isWorkspaceAuthEnabled,
} from '../services/workspaceService.ts';
import { UI_COPY } from '../data/translations.ts';
import {
  getModeLabel,
  getRoleLabel,
  getSpokenLangLabel,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface AccountAuthViewProps {
  lang: UILanguage;
  appsScriptUrl?: string;
  leadCodeConfigured: boolean;
  resetCodeConfigured: boolean;
  onLeadCodeConfiguredChange: (value: boolean) => void;
  onResetCodeConfiguredChange: (value: boolean) => void;
  onAuthSuccess: (
    user: VolunteerUser,
    directory?: SupportDirectoryState,
  ) => void;
  onDirtyChange?: (sourceKey: string, isDirty: boolean) => void;
}

export const AccountAuthView: React.FC<AccountAuthViewProps> = ({
  lang,
  appsScriptUrl,
  leadCodeConfigured,
  resetCodeConfigured,
  onLeadCodeConfiguredChange,
  onResetCodeConfiguredChange,
  onAuthSuccess,
  onDirtyChange,
}) => {
  const copy = UI_COPY[lang];
  const isLo = lang === 'lo';

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>(
    'register',
  );

  // Registration & login form state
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

  // Forgot password state
  const [resetRoleMode, setResetRoleMode] = useState<'volunteer' | 'lead'>(
    'volunteer',
  );
  const [resetCodeInput, setResetCodeInput] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [setupResetCodeValue, setSetupResetCodeValue] = useState('');
  const [setupResetLeadCode, setSetupResetLeadCode] = useState('');
  const [confirmStaticAuthResetOpen, setConfirmStaticAuthResetOpen] =
    useState(false);

  // Duplicate volunteer screening state (1 Person = 1 Profile)
  const [duplicateMatches, setDuplicateMatches] = useState<
    DuplicateMatchCandidate[]
  >([]);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [bypassDuplicateSig, setBypassDuplicateSig] = useState<string>('');
  const [mergeTarget, setMergeTarget] =
    useState<DuplicateMatchCandidate | null>(null);
  const [mergeVerifyMode, setMergeVerifyMode] = useState<'password' | 'code'>(
    'password',
  );
  const [mergeVerifyInput, setMergeVerifyInput] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authDomainHint, setAuthDomainHint] = useState<{
    hostname: string;
    consoleUrl: string;
  } | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const registerSignature = useMemo(
    () =>
      [
        fullName.trim().toLowerCase(),
        nickname.trim().toLowerCase(),
        phone.replace(/\D/g, ''),
        email.trim().toLowerCase(),
      ].join('|'),
    [fullName, nickname, phone, email],
  );

  const isFormDirty = useMemo(() => {
    if (authMode === 'register') {
      return Boolean(
        fullName.trim() ||
          nickname.trim() ||
          phone.trim() ||
          email.trim() ||
          password.length > 0,
      );
    }
    if (authMode === 'reset') {
      return Boolean(
        resetCodeInput.trim() || resetNewPassword || setupResetCodeValue.trim(),
      );
    }
    return false;
  }, [
    authMode,
    fullName,
    nickname,
    phone,
    email,
    password,
    resetCodeInput,
    resetNewPassword,
    setupResetCodeValue,
  ]);

  useEffect(() => {
    onDirtyChange?.('account-register', isFormDirty);
  }, [isFormDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.('account-register', false);
    };
  }, [onDirtyChange]);

  // Debounced duplicate volunteer screening while typing in Register form
  useEffect(() => {
    if (authMode !== 'register') {
      setDuplicateMatches([]);
      setMergeTarget(null);
      return;
    }
    const cleanName = fullName.trim();
    const cleanNick = nickname.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanEmail = email.trim();
    const hasEnough =
      cleanName.length >= 2 ||
      cleanNick.length >= 2 ||
      cleanPhone.length >= 7 ||
      (cleanEmail.length >= 4 && cleanEmail.includes('@'));

    if (!hasEnough) {
      setDuplicateMatches([]);
      setMergeTarget(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setCheckingDuplicates(true);
      apiService
        .checkDuplicateVolunteer({
          fullName: cleanName || undefined,
          nickname: cleanNick || undefined,
          phone: phone.trim() || undefined,
          email: cleanEmail || undefined,
        })
        .then((res) => {
          if (cancelled) return;
          setDuplicateMatches(res.matches || []);
          setMergeTarget((prev) =>
            prev && res.matches.some((m) => m.userId && m.userId === prev.userId)
              ? prev
              : null,
          );
        })
        .catch(() => {
          if (!cancelled) setDuplicateMatches([]);
        })
        .finally(() => {
          if (!cancelled) setCheckingDuplicates(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authMode, fullName, nickname, phone, email]);

  const reasonLabel = (reason: DuplicateMatchReason): string => {
    switch (reason) {
      case 'fullName':
        return copy.account.duplicateReasonName;
      case 'nickname':
        return copy.account.duplicateReasonNickname;
      case 'phone':
        return copy.account.duplicateReasonPhone;
      case 'email':
        return copy.account.duplicateReasonEmail;
      default:
        return reason;
    }
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    setAuthDomainHint(null);
    setSuccessMsg(null);
    try {
      if (isStaticHostMode()) {
        await firebaseGoogleSignIn();
        const session = await apiService.exchangeGoogleSession();
        onAuthSuccess(session.user, session.directory);
        return;
      }

      let accessToken: string | undefined;
      try {
        const ws = await googleWorkspaceSignIn();
        accessToken = ws?.accessToken;
      } catch (wsErr) {
        const wsFormatted = formatFirebaseAuthError(wsErr, lang);
        if (
          wsFormatted.isUnauthorizedDomain ||
          wsFormatted.isAdminOnly ||
          String(wsErr).toLowerCase().includes('popup-closed-by-user') ||
          String(wsErr).toLowerCase().includes('cancelled-popup-request') ||
          String(wsErr).toLowerCase().includes('popup-blocked')
        ) {
          throw wsErr;
        }
        await firebaseGoogleSignIn();
      }
      const session = await apiService.exchangeGoogleSession(accessToken);
      onAuthSuccess(session.user, session.directory);
    } catch (err) {
      const formatted = formatFirebaseAuthError(err, lang);
      setErrorMsg(formatted.message);
      if (
        formatted.isUnauthorizedDomain &&
        formatted.hostname &&
        formatted.consoleUrl
      ) {
        setAuthDomainHint({
          hostname: formatted.hostname,
          consoleUrl: formatted.consoleUrl,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanIdentifier = phone.includes('@')
      ? phone.trim().toLowerCase()
      : normalizePhoneDisplay(phone);
    if (!cleanIdentifier || !password) {
      setErrorMsg(
        isLo
          ? 'ກະລຸນາປ້ອນເບີໂທ (ຫຼື ອີເມວ) ແລະ ລະຫັດຜ່ານ.'
          : 'Please enter your phone number (or email) and password.',
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.loginVolunteer(
        { phone: cleanIdentifier, password },
        appsScriptUrl,
      );
      onAuthSuccess(res.user, res.directory);
      setPassword('');
    } catch (err) {
      console.error('[Auth] Login failed:', err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ເຂົ້າລະບົບບໍ່ສຳເລັດ.'
            : 'Login failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanFullName = fullName.trim();
    const cleanNickname = nickname.trim();
    const cleanPhone = normalizePhoneDisplay(phone);
    const phoneDigits = normalizePhoneKey(cleanPhone);
    const cleanEmail = email.trim();

    if (cleanFullName.length < 2) {
      setErrorMsg(
        isLo
          ? 'ກະລຸນາປ້ອນຊື່ ແລະ ນາມສະກຸນຢ່າງໜ້ອຍ 2 ຕົວອັກສອນ.'
          : 'Please enter your full name (at least 2 characters).',
      );
      return;
    }
    if (phoneDigits.length < 7) {
      setErrorMsg(
        isLo
          ? 'ກະລຸນາປ້ອນເບີໂທ / WhatsApp ທີ່ຖືກຕ້ອງ (ຢ່າງໜ້ອຍ 7 ຕົວເລກ).'
          : 'Please enter a valid Lao phone / WhatsApp number (at least 7 digits).',
      );
      return;
    }
    if (password.length < 4) {
      setErrorMsg(
        isLo
          ? 'ລະຫັດຜ່ານຕ້ອງມີຢ່າງໜ້ອຍ 4 ຕົວອັກສອນ.'
          : 'Password must be at least 4 characters.',
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      // Run a fresh duplicate check before creating a new profile unless user explicitly confirmed this exact entry
      if (bypassDuplicateSig !== registerSignature) {
        const dupRes = await apiService
          .checkDuplicateVolunteer({
            fullName: cleanFullName || undefined,
            nickname: cleanNickname || undefined,
            phone: cleanPhone || undefined,
            email: cleanEmail || undefined,
          })
          .catch((dupErr) => {
            console.warn('[Auth] Duplicate check skipped due to transient error:', dupErr);
            return { hasMatches: false, matches: [] };
          });

        if (dupRes.hasMatches && dupRes.matches.length > 0) {
          setDuplicateMatches(dupRes.matches);
          setErrorMsg(
            isLo
              ? 'ພົບບັນຊີອາສາທີ່ກົງກັນແລ້ວ (1 ຄົນ = 1 ບັນຊີ). ກະລຸນາເລືອກເຂົ້າລະບົບ ຫຼື ຮວມກັບບັນຊີເດີມດ້ານເທິງ.'
              : 'An existing volunteer profile matches your details (1 Person = 1 Profile). Please sign in or merge with your existing profile above.',
          );
          setBusy(false);
          return;
        }
      }

      const res = await apiService.registerVolunteer(
        {
          fullName: cleanFullName,
          nickname: cleanNickname || undefined,
          phone: cleanPhone,
          password,
          email: cleanEmail || undefined,
          languages,
          preferredRole,
          participationMode,
          leadAccessCode:
            preferredRole === 'Volunteer Lead' || preferredRole === 'Admin'
              ? leadAccessCode.trim()
              : undefined,
        },
        appsScriptUrl,
      );
      setDuplicateMatches([]);
      setMergeTarget(null);
      setPassword('');
      setLeadAccessCode('');
      onDirtyChange?.('account-register', false);
      onAuthSuccess(res.user, res.directory);
    } catch (err) {
      console.error('[Auth] Registration failed:', err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ລົງທະບຽນບໍ່ສຳເລັດ. ກະລຸນາລອງໃໝ່ອີກຄັ້ງ.'
            : 'Registration failed. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeTarget?.userId || mergeVerifyInput.trim().length < 4) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.mergeVolunteerProfile({
        targetUserId: mergeTarget.userId,
        fullName: fullName.trim() || undefined,
        nickname: nickname.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        languages,
        preferredRole,
        participationMode,
        verificationPassword:
          mergeVerifyMode === 'password' ? mergeVerifyInput : undefined,
        resetCode:
          mergeVerifyMode === 'code' ? mergeVerifyInput.trim() : undefined,
        newPassword: password.length >= 4 ? password : undefined,
        leadAccessCode:
          preferredRole === 'Volunteer Lead' || preferredRole === 'Admin'
            ? leadAccessCode
            : undefined,
      });
      setMergeTarget(null);
      setMergeVerifyInput('');
      setDuplicateMatches([]);
      onAuthSuccess(res.user, res.directory);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດຮວມກັບບັນຊີເດີມໄດ້. ກະລຸນາກວດສອບລະຫັດຜ່ານ ຫຼື ລະຫັດທີມ.'
            : 'Could not merge with existing profile. Please check your password or reset code.',
      );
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
      onResetCodeConfiguredChange(true);
      setResetCodeInput(setupResetCodeValue.trim());
      setSetupResetCodeValue('');
      setSetupResetLeadCode('');
      setSuccessMsg(
        isLo
          ? 'ຕັ້ງຄ່າລະຫັດທີມສຳລັບຕັ້ງລະຫັດຜ່ານໃໝ່ແລ້ວ. ອາສາສະໝັກສາມາດນຳໃຊ້ໄດ້ທັນທີດ້ານລຸ່ມ.'
          : 'Team password reset code configured. Volunteers can now use it below to reset their password.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບັນທຶກລະຫັດທີມບໍ່ສຳເລັດ.'
            : 'Failed to save reset code.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetNewPassword !== resetConfirmPassword) {
      setErrorMsg(
        isLo
          ? 'ລະຫັດຜ່ານໃໝ່ທັງສອງຊ່ອງບໍ່ກົງກັນ.'
          : 'New passwords do not match.',
      );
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
        err instanceof Error
          ? err.message
          : isLo
            ? 'ຢືນຢັນລະຫັດ ແລະ ຕັ້ງລະຫັດຜ່ານໃໝ່ບໍ່ສຳເລັດ.'
            : 'Failed to verify reset code and update password.',
      );
    } finally {
      setBusy(false);
    }
  };

  const hasExactPhoneMatch = duplicateMatches.some((m) =>
    m.reasons.includes('phone'),
  );

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-xl font-bold text-[#FB5A0A]">
              {copy.account.title}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {lang === 'lo'
                ? 'ອາສາສະໝັກ Bridge the Gap ໃນລາວ'
                : 'Bridge the Gap in Laos Volunteer'}
            </p>
          </div>

          <div className="inline-flex rounded-lg bg-[#FCFCFA] border border-slate-200 p-1">
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setErrorMsg(null);
                setAuthDomainHint(null);
              }}
              className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                authMode === 'register'
                  ? 'bg-[#FB5A0A] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#111111]'
              }`}
            >
              {copy.account.registerTab}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setErrorMsg(null);
                setAuthDomainHint(null);
              }}
              className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                authMode === 'login'
                  ? 'bg-[#FB5A0A] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#111111]'
              }`}
            >
              {copy.account.loginTab}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800 space-y-2.5">
            <p>{errorMsg}</p>
            {authDomainHint && (
              <div className="rounded-lg border border-rose-200 bg-white/90 p-3 text-xs text-slate-700 space-y-2">
                <p className="font-semibold text-[#111111]">
                  {isLo
                    ? 'ວິທີແກ້ໄຂ (1 ຄັ້ງເທົ່ານັ້ນ):'
                    : 'Quick one-time fix for Main Admin:'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-slate-100 px-2 py-1 font-mono text-[11px] text-[#111111]">
                    {authDomainHint.hostname}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(authDomainHint.hostname)
                        .then(() => {
                          setCopiedDomain(true);
                          window.setTimeout(() => setCopiedDomain(false), 2000);
                        })
                        .catch(() => undefined);
                    }}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-slate-50"
                  >
                    {copiedDomain
                      ? isLo
                        ? 'ສຳເນົາແລ້ວ'
                        : 'Copied'
                      : isLo
                        ? 'ສຳເນົາໂດເມນ'
                        : 'Copy Domain'}
                  </button>
                  <a
                    href={authDomainHint.consoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center rounded-md bg-[#FB5A0A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#E04D05]"
                  >
                    {isLo
                      ? 'ເປີດ Firebase Authorized Domains'
                      : 'Open Firebase Authorized Domains'}
                  </a>
                </div>
              </div>
            )}
            {authMode === 'login' && (
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('reset');
                    setErrorMsg(null);
                    setAuthDomainHint(null);
                    setSuccessMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FB5A0A] underline hover:text-[#E04D05]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {copy.account.forgotPasswordLink}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setErrorMsg(null);
                    setAuthDomainHint(null);
                    setSuccessMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111111] underline hover:text-[#FB5A0A]"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {isLo
                    ? 'ອາສາໃໝ່? ສ້າງບັນຊີອາສາສະໝັກ'
                    : 'New volunteer? Create Volunteer Profile'}
                </button>
              </div>
            )}
          </div>
        )}

        {successMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs font-medium text-[#111111]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FB5A0A]" />
            <span>{successMsg}</span>
          </div>
        )}

        {authMode === 'reset' ? (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#FB5A0A]" />
                {copy.account.resetTitle}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className="text-xs font-semibold text-slate-600 hover:text-[#111111] underline"
              >
                {isLo ? 'ກັບໄປໜ້າເຂົ້າລະບົບ' : 'Back to Login'}
              </button>
            </div>

            <div className="grid grid-cols-2 rounded-xl bg-[#FCFCFA] border border-slate-200 p-1 gap-1">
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
                    ? 'bg-[#FB5A0A] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#111111]'
                }`}
              >
                {isLo ? 'ອາສາສະໝັກ (ລະຫັດທີມ)' : 'Volunteer (Team Code)'}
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
                    ? 'bg-[#FB5A0A] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#111111]'
                }`}
              >
                {isLo
                  ? 'ຜູ້ດູແລລະບົບ / ຜູ້ນຳອາສາ'
                  : 'Admin / Volunteer Lead'}
              </button>
            </div>

            {resetRoleMode === 'volunteer' && !resetCodeConfigured ? (
              <form
                onSubmit={handleSetupResetCode}
                className="rounded-xl border border-orange-200 bg-orange-50/70 p-4 space-y-3"
              >
                <div>
                  <p className="text-xs font-bold text-[#111111]">
                    {isLo
                      ? 'ຕັ້ງຄ່າຄັ້ງທຳອິດ: ກຳນົດລະຫັດທີມສຳລັບຕັ້ງລະຫັດຜ່ານໃໝ່'
                      : 'First-Run Setup: Configure Team Password Reset Code'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {isLo
                      ? 'ກຳນົດລະຫັດທີມຄັ້ງດຽວ ເພື່ອໃຫ້ອາສາສະໝັກທີ່ລືມລະຫັດຜ່ານສາມາດຕັ້ງລະຫັດຜ່ານໃໝ່ໄດ້ດ້ານລຸ່ມ.'
                      : 'Set the shared team reset code once so volunteers who forget their password can reset it below.'}
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="setup-reset-code"
                    className="block text-xs font-semibold text-[#111111] mb-1"
                  >
                    {isLo
                      ? 'ລະຫັດທີມສຳລັບຕັ້ງລະຫັດຜ່ານໃໝ່ (ຢ່າງໜ້ອຍ 4 ຕົວອັກສອນ)'
                      : 'Team Reset Code (min 4 characters)'}
                  </label>
                  <input
                    id="setup-reset-code"
                    type="text"
                    required
                    minLength={4}
                    value={setupResetCodeValue}
                    onChange={(e) => setSetupResetCodeValue(e.target.value)}
                    placeholder={
                      isLo
                        ? 'ປ້ອນລະຫັດທີມສຳລັບອາສາສະໝັກ'
                        : 'Enter shared volunteer reset code'
                    }
                    className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#111111]"
                  />
                </div>
                {leadCodeConfigured && (
                  <div>
                    <label
                      htmlFor="setup-reset-lead-code"
                      className="block text-xs font-semibold text-[#111111] mb-1"
                    >
                      {isLo
                        ? 'ລະຫັດຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບ'
                        : 'Coordinator / Admin Access Code'}
                    </label>
                    <input
                      id="setup-reset-lead-code"
                      type="password"
                      required
                      value={setupResetLeadCode}
                      onChange={(e) => setSetupResetLeadCode(e.target.value)}
                      placeholder={
                        isLo
                          ? 'ປ້ອນລະຫັດຜູ້ປະສານງານ'
                          : 'Enter coordinator access code'
                      }
                      className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#111111]"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy || setupResetCodeValue.trim().length < 4}
                  className="min-h-[42px] rounded-lg bg-[#111111] px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
                >
                  {busy
                    ? isLo
                      ? 'ກຳລັງບັນທຶກ...'
                      : 'Saving...'
                    : isLo
                      ? 'ບັນທຶກລະຫັດທີມ'
                      : 'Save Team Reset Code'}
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <form
                  onSubmit={handleVerifyAndResetPassword}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="reset-phone"
                      className="block text-xs font-semibold text-[#111111] mb-1.5"
                    >
                      {isLo
                        ? `${copy.account.phoneLabel} ຫຼື ອີເມວ`
                        : `${copy.account.phoneLabel} / Email`}
                    </label>
                    <input
                      id="reset-phone"
                      type="text"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={
                        isLo
                          ? '020 xxxx xxxx ຫຼື ອີເມວຂອງທ່ານ'
                          : '020 xxxx xxxx or mailokhamsay@gmail.com'
                      }
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reset-code"
                      className="block text-xs font-semibold text-[#111111] mb-1.5"
                    >
                      {resetRoleMode === 'lead'
                        ? isLo
                          ? 'ລະຫັດຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບ'
                          : 'Coordinator / Admin Access Code'
                        : isLo
                          ? 'ລະຫັດທີມສຳລັບຕັ້ງລະຫັດຜ່ານໃໝ່'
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
                          ? isLo
                            ? 'ປ້ອນລະຫັດສ່ວນບຸກຄົນຂອງຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບ'
                            : 'Enter your private Coordinator / Admin Access Code'
                          : isLo
                            ? 'ປ້ອນລະຫັດທີມຈາກ Mailo ຫຼື ຜູ້ນຳອາສາ'
                            : 'Enter team reset code from Mailo / Lead'
                      }
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono-tabular text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                    <p className="mt-1 text-xs text-slate-600">
                      {resetRoleMode === 'lead' ? (
                        <span className="block font-medium text-amber-800">
                          {isLo
                            ? 'ກະລຸນາຈື່ ແລະ ບັນທຶກລະຫັດຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບຂອງທ່ານໄວ້ ເພາະຈະຕ້ອງໃຊ້ເວລາທ່ານລືມລະຫັດຜ່ານ (ບໍ່ແມ່ນລະຫັດທີມອາສາ).'
                            : 'Remember your Coordinator / Admin Access Code — it is required here whenever you forget your password (not the shared volunteer reset code).'}
                        </span>
                      ) : isLo ? (
                        'ຕ້ອງການລະຫັດທີມບໍ່? ກະລຸນາສອບຖາມ Mailo ຫຼື ຜູ້ນຳອາສາໃນກຸ່ມ WhatsApp.'
                      ) : (
                        'Need the team reset code? Ask Mailo or your Volunteer Lead in the WhatsApp group.'
                      )}
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="reset-new-pw"
                        className="block text-xs font-semibold text-[#111111] mb-1.5"
                      >
                        {isLo
                          ? 'ລະຫັດຜ່ານໃໝ່ (ຢ່າງໜ້ອຍ 4 ຕົວ)'
                          : 'New Password (min 4 chars)'}
                      </label>
                      <input
                        id="reset-new-pw"
                        type="password"
                        required
                        minLength={4}
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="reset-confirm-pw"
                        className="block text-xs font-semibold text-[#111111] mb-1.5"
                      >
                        {isLo
                          ? 'ຢືນຢັນລະຫັດຜ່ານໃໝ່'
                          : 'Confirm New Password'}
                      </label>
                      <input
                        id="reset-confirm-pw"
                        type="password"
                        required
                        minLength={4}
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy || resetCodeInput.trim().length < 4}
                    className="min-h-[46px] w-full rounded-xl bg-[#FB5A0A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#E04D05] disabled:opacity-60"
                  >
                    {busy
                      ? isLo
                        ? 'ກຳລັງອັບເດດລະຫັດຜ່ານ...'
                        : 'Updating password...'
                      : resetRoleMode === 'lead'
                        ? isLo
                          ? 'ຢືນຢັນລະຫັດຜູ້ປະສານງານ ແລະ ຕັ້ງລະຫັດຜ່ານໃໝ່'
                          : 'Verify Coordinator Code & Reset Password'
                        : copy.account.verifyResetBtn}
                  </button>
                </form>

                {resetRoleMode === 'lead' && isStaticHostMode() && (
                  <div className="rounded-xl border border-slate-200 bg-[#FCFCFA] p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-600">
                      {isLo
                        ? 'ລືມທັງລະຫັດຜ່ານ ແລະ ລະຫັດຜູ້ປະສານງານໃນບຣາວເຊີນີ້ບໍ່?'
                        : 'Forgot both your Admin password and Coordinator Access Code on this browser?'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setConfirmStaticAuthResetOpen(true)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] hover:bg-slate-100"
                    >
                      {isLo
                        ? 'ລ້າງບັນຊີ ແລະ ການຕັ້ງຄ່າໃນບຣາວເຊີ'
                        : 'Reset Browser Accounts & Setup'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : authMode === 'login' ? (
          <div className="mt-5 space-y-5">
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-phone"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  {isLo
                    ? `${copy.account.phoneLabel} ຫຼື ອີເມວ`
                    : `${copy.account.phoneLabel} / Email`}
                </label>
                <input
                  id="login-phone"
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={
                    isLo
                      ? '020 xxxx xxxx ຫຼື email@example.org'
                      : '020 xxxx xxxx or email@example.org'
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-[#111111]"
                  >
                    {copy.account.passwordLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('reset');
                      setErrorMsg(null);
                      setAuthDomainHint(null);
                      setSuccessMsg(null);
                    }}
                    className="text-xs font-semibold text-[#FB5A0A] hover:text-[#E04D05] underline"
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
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 flex items-start gap-2"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="min-h-[46px] w-full rounded-xl bg-[#FB5A0A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#E04D05] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      {isLo ? 'ກຳລັງເຂົ້າລະບົບ...' : 'Signing in...'}
                    </span>
                  </>
                ) : (
                  copy.account.loginBtn
                )}
              </button>
            </form>

            {/* Main Admin Only Google Sign-In */}
            {isWorkspaceAuthEnabled() && (
              <div className="pt-4 border-t border-slate-200">
                <div className="rounded-xl bg-orange-50/70 border border-orange-200 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#111111] flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                      {isLo
                        ? 'ເຂົ້າລະບົບຜູ້ດູແລຫຼັກ (Google)'
                        : 'Main Admin Login (Google Only)'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                      {isLo ? (
                        <>
                          ສະຫງວນໄວ້ສະເພາະຜູ້ດູແລຫຼັກ (
                          <span className="font-semibold">
                            {MAIN_ADMIN_EMAIL}
                          </span>
                          ) ເພື່ອຈັດການຕາຕະລາງ ແລະ ອັບເດດສົດ. ອາສາສະໝັກທົ່ວໄປກະລຸນາເຂົ້າລະບົບດ້ານເທິງ.
                        </>
                      ) : (
                        <>
                          Reserved exclusively for the Main Admin (
                          <span className="font-semibold">
                            {MAIN_ADMIN_EMAIL}
                          </span>
                          ) to manage schedules and publish live updates. Volunteers please sign in above with phone and password.
                        </>
                      )}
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
                        {isLo
                          ? 'ເຂົ້າລະບົບ Admin ດ້ວຍ Google'
                          : 'Main Admin Google Sign-In'}
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-name"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  {copy.account.fullNameLabel}
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={
                    isLo
                      ? 'ຕົວຢ່າງ: Somphone Keovongsa'
                      : 'e.g. Somphone Keovongsa'
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-nickname"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  {copy.account.nicknameLabel}
                </label>
                <input
                  id="reg-nickname"
                  type="text"
                  required
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder={isLo ? 'ຕົວຢ່າງ: Som' : 'e.g. Som'}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
            </div>
            <p className="-mt-2 text-xs text-slate-500">
              {copy.account.nicknameNote}
            </p>

            <div>
              <label
                htmlFor="reg-phone"
                className="block text-xs font-semibold text-[#111111] mb-1.5"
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
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                {copy.account.phoneNote}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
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
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-email"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  {copy.account.emailLabel}
                </label>
                <input
                  id="reg-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.org"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
            </div>

            {/* Duplicate Volunteer Screening Banner (1 Person = 1 Profile) */}
            {duplicateMatches.length > 0 && (
              <div className="rounded-xl border-2 border-[#FB5A0A]/60 bg-orange-50/70 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-[#FB5A0A] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#111111]">
                      {copy.account.duplicateTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-700 leading-relaxed">
                      {copy.account.duplicateDesc}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {duplicateMatches.map((m, idx) => (
                    <div
                      key={`${m.userId || m.fullName}-${idx}`}
                      className="rounded-lg border border-orange-200 bg-white p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="text-xs">
                          <div className="font-bold text-[#111111]">
                            {m.nickname ? `${m.nickname} · ` : ''}
                            {m.fullName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-600 font-mono-tabular">
                            {m.phoneMasked}
                            {m.emailMasked ? ` · ${m.emailMasked}` : ''}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {m.reasons.map((r) => (
                              <span
                                key={r}
                                className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#111111]"
                              >
                                {reasonLabel(r)}
                              </span>
                            ))}
                            {m.preferredRole && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                {getRoleLabel(m.preferredRole, lang)}
                              </span>
                            )}
                            {m.cohortYears && m.cohortYears.length > 0 && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono-tabular text-slate-700">
                                {isLo ? 'ປີ: ' : 'Years: '}
                                {m.cohortYears.join(', ')}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAuthMode('login');
                              setErrorMsg(null);
                              setSuccessMsg(
                                isLo
                                  ? 'ກະລຸນາປ້ອນເບີໂທ ແລະ ລະຫັດຜ່ານເພື່ອເຂົ້າສູ່ບັນຊີເດີມຂອງທ່ານ.'
                                  : 'Enter your phone number and password to sign in to your existing profile.',
                              );
                            }}
                            className="min-h-[32px] inline-flex items-center gap-1 rounded-lg bg-[#111111] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-neutral-800"
                          >
                            <LogIn className="h-3 w-3" />
                            {copy.account.duplicateViewExisting}
                          </button>

                          {m.userId && (
                            <button
                              type="button"
                              onClick={() => {
                                setMergeTarget(
                                  mergeTarget?.userId === m.userId ? null : m,
                                );
                                setMergeVerifyInput('');
                                setErrorMsg(null);
                              }}
                              className="min-h-[32px] inline-flex items-center gap-1 rounded-lg bg-[#FB5A0A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#E04D05]"
                            >
                              <GitMerge className="h-3 w-3" />
                              {copy.account.duplicateMergeBtn}
                            </button>
                          )}
                        </div>
                      </div>

                      {mergeTarget?.userId &&
                        mergeTarget.userId === m.userId && (
                          <div className="mt-2 pt-2.5 border-t border-slate-100 space-y-2.5">
                            <p className="text-[11px] font-semibold text-[#111111]">
                              {isLo
                                ? 'ຢືນຢັນຄວາມເປັນເຈົ້າຂອງບັນຊີເພື່ອຮວມ ແລະ ອັບເດດຂໍ້ມູນໃສ່ບັນຊີເດີມ:'
                                : 'Verify ownership to merge and update your existing profile:'}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setMergeVerifyMode('password');
                                  setMergeVerifyInput('');
                                }}
                                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                                  mergeVerifyMode === 'password'
                                    ? 'bg-[#111111] text-white'
                                    : 'border border-slate-300 bg-white text-slate-700'
                                }`}
                              >
                                {isLo
                                  ? 'ຢືນຢັນດ້ວຍລະຫັດຜ່ານເດີມ'
                                  : 'Existing Password'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMergeVerifyMode('code');
                                  setMergeVerifyInput('');
                                }}
                                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                                  mergeVerifyMode === 'code'
                                    ? 'bg-[#111111] text-white'
                                    : 'border border-slate-300 bg-white text-slate-700'
                                }`}
                              >
                                {isLo
                                  ? 'ຢືນຢັນດ້ວຍລະຫັດທີມ'
                                  : 'Team Reset Code'}
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type={
                                  mergeVerifyMode === 'password'
                                    ? 'password'
                                    : 'text'
                                }
                                value={mergeVerifyInput}
                                onChange={(e) =>
                                  setMergeVerifyInput(e.target.value)
                                }
                                placeholder={
                                  mergeVerifyMode === 'password'
                                    ? isLo
                                      ? 'ປ້ອນລະຫັດຜ່ານຂອງບັນຊີເດີມ'
                                      : 'Enter existing account password'
                                    : isLo
                                      ? 'ປ້ອນລະຫັດທີມຈາກຜູ້ນຳອາສາ'
                                      : 'Enter team reset code'
                                }
                                className="flex-1 min-w-[200px] min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
                              />
                              <button
                                type="button"
                                disabled={
                                  busy || mergeVerifyInput.trim().length < 4
                                }
                                onClick={(ev) => void handleConfirmMerge(ev)}
                                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#FB5A0A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-50"
                              >
                                <GitMerge className="h-3.5 w-3.5" />
                                {isLo ? 'ຢືນຢັນການຮວມ' : 'Confirm Merge'}
                              </button>
                            </div>
                          </div>
                        )}
                    </div>
                  ))}
                </div>

                {!hasExactPhoneMatch && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-600">
                      {isLo
                        ? 'ຖ້າເປັນຄົນລະຄົນກັນແທ້ (ຊື່ ຫຼື ຊື່ຫຼິ້ນຄ້າຍກັນເທົ່ານັ້ນ):'
                        : 'If this is a different person with a similar name or nickname:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setBypassDuplicateSig(registerSignature);
                        setErrorMsg(null);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-slate-50"
                    >
                      {bypassDuplicateSig === registerSignature
                        ? isLo
                          ? 'ຢືນຢັນແລ້ວ — ກົດສ້າງບັນຊີດ້ານລຸ່ມ'
                          : 'Confirmed — Click Create Below'
                        : isLo
                          ? 'ບໍ່ແມ່ນຂ້ອຍ — ສ້າງບັນຊີໃໝ່ຕໍ່'
                          : 'Different Person — Continue Registration'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {checkingDuplicates && (
              <p className="text-[11px] text-slate-500">
                {isLo
                  ? 'ກຳລັງກວດສອບບັນຊີຊ້ຳ...'
                  : 'Checking for existing volunteer profiles...'}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-lang"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  {copy.account.languagesLabel}
                </label>
                <select
                  id="reg-lang"
                  value={languages}
                  onChange={(e) =>
                    setLanguages(e.target.value as SpokenLanguages)
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#111111]"
                >
                  <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
                  <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
                  <option value="LA+EN">
                    {getSpokenLangLabel('LA+EN', lang)}
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="reg-role"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  {copy.account.roleLabel}
                </label>
                <select
                  id="reg-role"
                  value={preferredRole}
                  onChange={(e) =>
                    setPreferredRole(e.target.value as VolunteerRole)
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#111111]"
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
                  <option value="Admin">{getRoleLabel('Admin', lang)}</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-mode"
                className="block text-xs font-semibold text-[#111111] mb-1.5"
              >
                {copy.account.modeLabel}
              </label>
              <select
                id="reg-mode"
                value={participationMode}
                onChange={(e) =>
                  setParticipationMode(e.target.value as ParticipationMode)
                }
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#111111]"
              >
                <option value="onsite">{copy.account.modeOnsite}</option>
                <option value="online">{copy.account.modeOnline}</option>
                <option value="core_team">
                  {getModeLabel('core_team', lang)}
                </option>
              </select>
            </div>

            {(preferredRole === 'Volunteer Lead' ||
              preferredRole === 'Admin') && (
              <div className="rounded-xl bg-orange-50/70 border border-orange-200 p-4 space-y-2.5">
                <div>
                  <label
                    htmlFor="reg-lead-code"
                    className="block text-xs font-semibold text-[#111111] mb-1"
                  >
                    {isLo
                      ? 'ລະຫັດຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບ'
                      : 'Coordinator / Admin Access Code'}
                  </label>
                  {preferredRole === 'Admin' && (
                    <p className="text-xs text-slate-700 leading-relaxed mb-2">
                      {isLo
                        ? 'ການລົງທະບຽນຜູ້ດູແລລະບົບຕ້ອງໃຫ້ຂໍ້ມູນທັງ 3 ຢ່າງກົງກັນ: ໜ້າທີ່ (ຜູ້ດູແລລະບົບ), ຮູບແບບການເຂົ້າຮ່ວມ (ທີມຫຼັກ BtG), ແລະ ລະຫັດຜູ້ປະສານງານ. ຖ້າບໍ່ກົງກັນ 3 ຄັ້ງ, ລະບົບຈະແຈ້ງເຕືອນຜູ້ດູແລລະບົບຫຼັກ (Mailo).'
                        : 'Admin registration requires all 3 to match: Preferred Role (Admin), Participation Mode (BTG Core Team), and your Coordinator / Admin Access Code. After 3 mismatched attempts, a security notification is sent to Main Admin (Mailo).'}
                    </p>
                  )}
                  {preferredRole === 'Volunteer Lead' && (
                    <p className="text-xs text-slate-700 leading-relaxed mb-2">
                      {isLo
                        ? 'ການລົງທະບຽນຜູ້ນຳອາສາຕ້ອງໃຫ້ຜູ້ດູແລລະບົບສ້າງລະຫັດສ່ວນບຸກຄົນໃຫ້ທ່ານໃນລະບົບກ່ອນ. ຂໍ້ມູນທັງ 4 ຢ່າງຕ້ອງກົງກັນ: ຊື່ ແລະ ນາມສະກຸນ, ເບີໂທ, ໜ້າທີ່ (ຜູ້ນຳອາສາ), ແລະ ລະຫັດສ່ວນບຸກຄົນຂອງທ່ານ.'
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
                    placeholder={
                      isLo
                        ? 'ປ້ອນລະຫັດຜູ້ປະສານງານ / ຜູ້ດູແລລະບົບ'
                        : 'Enter Coordinator / Admin Access Code'
                    }
                    className="w-full min-h-[42px] rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm text-[#111111]"
                  />
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-950">
                  {isLo ? (
                    <span>
                      <strong>ໝາຍເຫດ:</strong> ກະລຸນາຈື່ ແລະ
                      ບັນທຶກລະຫັດຜູ້ປະສານງານຂອງທ່ານໄວ້
                      ເພາະຈະຕ້ອງໃຊ້ເວລາທ່ານລືມລະຫັດຜ່ານ.
                    </span>
                  ) : (
                    <span>
                      <strong>Note:</strong> Please save your Coordinator /
                      Admin Access Code because it will be required if you ever
                      forget your password.
                    </span>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[46px] w-full rounded-xl bg-[#FB5A0A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#E04D05] disabled:opacity-60"
            >
              {busy
                ? isLo
                  ? 'ກຳລັງລົງທະບຽນ...'
                  : 'Registering...'
                : copy.account.registerBtn}
            </button>
          </form>
        )}
      </div>

      {/* Helpful Info Sidebar — Strict Single Language */}
      <div className="lg:col-span-5 space-y-6">
        <aside className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-bold text-[#FB5A0A]">
            {isLo
              ? 'ເປັນຫຍັງຈຶ່ງຕ້ອງລົງທະບຽນກ່ອນເຂົ້າຮ່ວມຮອບອາສາ?'
              : 'Why Register Before Joining Shifts?'}
          </h2>
          <ul className="space-y-3 text-sm text-slate-700">
            <li className="flex items-start gap-2.5">
              <UserCheck className="h-4 w-4 text-[#FB5A0A] shrink-0 mt-1" />
              <span>
                {isLo
                  ? 'ກົດລົງຊື່ເຂົ້າຮ່ວມຮອບອາສາໄດ້ໃນຄັ້ງດຽວ ໂດຍລະບົບຈະບັນທຶກຊື່, ເບີໂທ, ໜ້າທີ່, ພາສາທີ່ເວົ້າໄດ້ ແລະ ຮູບແບບການເຂົ້າຮ່ວມ (ລົງພື້ນທີ່ ຫຼື ອອນລາຍ) ລົງໃນຕາຕະລາງ.'
                  : 'One-click shift sign-up records your Name, Phone, Role, Languages, and On-Site / Online mode directly to the schedule.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Award className="h-4 w-4 text-[#FB5A0A] shrink-0 mt-1" />
              <span>
                {isLo
                  ? 'ອາສາສະໝັກທີ່ສຳເລັດຢ່າງໜ້ອຍ 1 ຮອບ (ລົງພື້ນທີ່ ຫຼື ອອນລາຍ) ຈະໄດ້ຮັບໃບຢັ້ງຢືນຢ່າງເປັນທາງການຫຼັງຈົບໂຄງການ ໂດຍໃຊ້ຊື່ ແລະ ນາມສະກຸນພາສາອັງກິດ.'
                  : 'Volunteers who complete at least 1 shift (On-Site or Online) receive an official end-of-project Certificate using their English full name.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#FB5A0A] shrink-0 mt-1" />
              <span>
                {isLo
                  ? 'ລະບົບປິດຮັບການປ່ຽນແປງລ່ວງໜ້າ 72 ຊົ່ວໂມງ (3 ມື້) ເພື່ອປ້ອງກັນບໍ່ໃຫ້ຂາດອາສາສະໝັກກະທັນຫັນ ສຳລັບເດັກນ້ອຍທີ່ປິ່ນປົວຢູ່ໂຮງໝໍ.'
                  : 'Strict 72-hour (3-day) shift lock protects hospitalized children from sudden understaffing.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <MessageCircle className="h-4 w-4 text-[#FB5A0A] shrink-0 mt-1" />
              <span>
                {isLo
                  ? 'ລະບົບສ້າງຂໍ້ຄວາມຢືນຢັນຜ່ານ WhatsApp ໃຫ້ໂດຍອັດຕະໂນມັດ ເພື່ອໃຫ້ທ່ານເຂົ້າຮ່ວມກຸ່ມອາສາສະໝັກໂຮງໝໍມະໂຫສົດໄດ້ທັນທີ.'
                  : 'Generate a pre-filled WhatsApp confirmation message and join the active Mahosot volunteer group immediately.'}
              </span>
            </li>
          </ul>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmStaticAuthResetOpen}
        lang={lang}
        title={
          isLo
            ? 'ລ້າງບັນຊີ ແລະ ການຕັ້ງຄ່າໃນບຣາວເຊີນີ້?'
            : 'Reset Browser Accounts & Setup?'
        }
        description={
          isLo
            ? 'ການດຳເນີນການນີ້ຈະລ້າງບັນຊີ ແລະ ລະຫັດທີມທີ່ເກັບໄວ້ໃນບຣາວເຊີນີ້ ເພື່ອໃຫ້ທ່ານລົງທະບຽນໃໝ່ໄດ້. ຕາຕະລາງອາສາຈະຍັງຄົງຢູ່ຄືເກົ່າ.'
            : 'This clears local accounts and Team Reset codes stored in this browser so you can register again with your Coordinator / Admin Access Code. Your shift schedule will stay intact.'
        }
        confirmLabel={isLo ? 'ລ້າງການຕັ້ງຄ່າ' : 'Reset Browser Setup'}
        onConfirm={() => {
          apiService.resetStaticBrowserAuth();
          onLeadCodeConfiguredChange(true);
          onResetCodeConfiguredChange(false);
          setResetCodeInput('');
          setLeadAccessCode('');
          setPassword('');
          setConfirmStaticAuthResetOpen(false);
          setErrorMsg(null);
          setAuthMode('register');
          setPreferredRole('Admin');
          setSuccessMsg(
            isLo
              ? 'ລ້າງບັນຊີໃນບຣາວເຊີແລ້ວ. ທ່ານສາມາດລົງທະບຽນໃໝ່ດ້ານລຸ່ມໄດ້ເລີຍ.'
              : 'Browser accounts reset. You can now register again with your Coordinator / Admin Access Code below.',
          );
        }}
        onCancel={() => setConfirmStaticAuthResetOpen(false)}
      />
    </div>
  );
};
