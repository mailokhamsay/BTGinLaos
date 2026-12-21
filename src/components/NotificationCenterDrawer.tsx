import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AccountFocusSection,
  LeaderContact,
  PeerProfileTarget,
  ShiftNotification,
  UILanguage,
  VolunteerRole,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  formatDateWithYear,
  resolveLeaderDisplayName,
} from '../utils/shiftHelpers.ts';

type NotificationFilterTab = 'all' | 'unread' | 'action_required';
type DateGroupKey = 'today' | 'yesterday' | 'earlier';
type NotificationCategoryKey =
  | 'shift_reminder'
  | 'leader_verification'
  | 'certificate_approval'
  | 'system';

interface NotificationCenterDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: UILanguage;
  currentUser: VolunteerUser;
  effectiveUser: VolunteerUser;
  notifications: ShiftNotification[];
  unreadCount: number;
  leaders?: LeaderContact[];
  projectWindow: {
    lastScheduleDate: string | null;
    verifyStartDate: string | null;
    verifyEndDate: string | null;
  };
  onMarkAllRead: () => void;
  onNotificationClick: (notification: ShiftNotification) => void;
  onQuickJump: (section: AccountFocusSection) => void;
  onOpenPeerProfile?: (target: PeerProfileTarget) => void;
}

function getLaosDateStr(date: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Vientiane',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to local
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLaosTimeStr(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Vientiane',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
}

function getDateGroupKey(isoString: string, now: Date): DateGroupKey {
  const created = new Date(isoString);
  if (Number.isNaN(created.getTime())) return 'earlier';

  const createdDay = getLaosDateStr(created);
  const todayStr = getLaosDateStr(now);
  if (createdDay === todayStr) return 'today';

  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayStr = getLaosDateStr(yesterday);
  if (createdDay === yesterdayStr) return 'yesterday';

  return 'earlier';
}

function formatRelativeNotificationTime(
  isoString: string,
  lang: UILanguage,
  now: Date,
): string {
  const created = new Date(isoString);
  if (Number.isNaN(created.getTime())) return '';

  const diffMs = now.getTime() - created.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const group = getDateGroupKey(isoString, now);
  const timeStr = getLaosTimeStr(created);

  if (diffMin < 1) {
    return lang === 'lo' ? 'ຫາກໍ່ເກີດຂຶ້ນ' : 'Just now';
  }
  if (diffMin < 60) {
    return lang === 'lo' ? `${diffMin} ນາທີກ່ອນ` : `${diffMin}m ago`;
  }
  if (group === 'today') {
    if (diffHours < 4) {
      return lang === 'lo' ? `${diffHours} ຊມ ກ່ອນ` : `${diffHours}h ago`;
    }
    return lang === 'lo' ? `ມື້ນີ້, ${timeStr}` : `Today, ${timeStr}`;
  }
  if (group === 'yesterday') {
    return lang === 'lo' ? `ມື້ວານນີ້, ${timeStr}` : `Yesterday, ${timeStr}`;
  }

  const ymd = getLaosDateStr(created);
  return `${formatDateWithYear(ymd, lang)} · ${timeStr}`;
}

function isAboutViewer(n: ShiftNotification, viewer: VolunteerUser): boolean {
  const myName = viewer.fullName.trim().toLowerCase();
  const notifName = (n.volunteerName || '').trim().toLowerCase();
  if (myName && notifName && myName === notifName) return true;
  const myDigits = viewer.phone.replace(/\D/g, '');
  const notifDigits = (n.volunteerPhone || '').replace(/\D/g, '');
  return myDigits.length >= 7 && notifDigits === myDigits;
}

export function isActionRequiredNotification(
  n: ShiftNotification,
  viewerRole: VolunteerRole,
  aboutSelf: boolean,
): boolean {
  const isAdmin = viewerRole === 'Admin';
  const isLeader = viewerRole === 'Volunteer Lead';

  switch (n.action) {
    case 'daily_completion_reminder':
      return aboutSelf;
    case 'lead_daily_confirm_reminder':
    case 'completion_confirmed':
    case 'cancel_requested':
    case 'lead_post_project_verify_reminder':
      return isAdmin || isLeader;
    case 'certificate_early_requested':
      return isAdmin || isLeader;
    case 'certificate_leader_verified':
    case 'admin_post_project_approve_reminder':
    case 'admin_security_alert':
      return isAdmin;
    case 'certificate_verified':
      return aboutSelf;
    case 'joined':
      return Boolean(n.pendingAdminApproval && isAdmin);
    default:
      return false;
  }
}

interface NotificationCategoryVisual {
  key: NotificationCategoryKey;
  labelEn: string;
  labelLo: string;
  textClass: string;
  iconBgClass: string;
  iconClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}

function getCategoryVisual(n: ShiftNotification): NotificationCategoryVisual {
  switch (n.action) {
    case 'daily_completion_reminder':
    case 'lead_daily_confirm_reminder':
      return {
        key: 'shift_reminder',
        labelEn: 'Shift Reminder',
        labelLo: 'ແຈ້ງເຕືອນຮອບ',
        textClass: 'text-amber-700',
        iconBgClass: 'bg-amber-50 border-amber-200/80',
        iconClass: 'text-amber-700',
        Icon: Clock,
      };
    case 'completion_confirmed':
    case 'completion_verified':
    case 'completion_declined':
    case 'lead_post_project_verify_reminder':
    case 'cancel_requested':
      return {
        key: 'leader_verification',
        labelEn: 'Leader Verification',
        labelLo: 'ຜູ້ນຳກວດສອບ',
        textClass: 'text-sky-700',
        iconBgClass: 'bg-sky-50 border-sky-200/80',
        iconClass: 'text-sky-700',
        Icon: UserCheck,
      };
    case 'certificate_verified':
      return {
        key: 'certificate_approval',
        labelEn: 'Certificate Approved',
        labelLo: 'ອະນຸມັດໃບຢັ້ງຢືນແລ້ວ',
        textClass: 'text-emerald-700',
        iconBgClass: 'bg-emerald-50 border-emerald-200/80',
        iconClass: 'text-emerald-700',
        Icon: ShieldCheck,
      };
    case 'certificate_early_requested':
    case 'certificate_leader_verified':
    case 'certificate_revoked':
    case 'admin_post_project_approve_reminder':
      return {
        key: 'certificate_approval',
        labelEn: 'Certificate Approval',
        labelLo: 'ອະນຸມັດໃບຢັ້ງຢືນ',
        textClass: 'text-[#D94A05]',
        iconBgClass: 'bg-orange-50 border-orange-200/80',
        iconClass: 'text-[#FB5A0A]',
        Icon: Award,
      };
    case 'admin_security_alert':
      return {
        key: 'system',
        labelEn: 'System Alert',
        labelLo: 'ແຈ້ງເຕືອນລະບົບ',
        textClass: 'text-rose-700',
        iconBgClass: 'bg-rose-50 border-rose-200/80',
        iconClass: 'text-rose-700',
        Icon: AlertTriangle,
      };
    default:
      return {
        key: 'system',
        labelEn: 'System',
        labelLo: 'ລະບົບ',
        textClass: 'text-neutral-600',
        iconBgClass: 'bg-neutral-100 border-neutral-200/80',
        iconClass: 'text-neutral-600',
        Icon: CalendarDays,
      };
  }
}

function getStructuredNotificationCopy(
  n: ShiftNotification,
  viewerRole: VolunteerRole,
  aboutSelf: boolean,
  lang: UILanguage,
): { title: string; description: string; actionHint: string } {
  const isLo = lang === 'lo';
  const isAdmin = viewerRole === 'Admin';
  const isLeadViewer = isAdmin || viewerRole === 'Volunteer Lead';
  const name = n.volunteerName?.trim() || (isLo ? 'ອາສາສະໝັກ' : 'Volunteer');
  const hasNoLeader =
    n.shiftLeaders.length === 0 ||
    (n.summary || '').toLowerCase().includes('no leader assigned');

  const fallbackShiftDesc =
    n.shiftDate && /^\d{4}-\d{2}-\d{2}$/.test(n.shiftDate)
      ? `${formatDateWithYear(n.shiftDate, lang)} (${n.shiftTimeRange})${
          n.shiftActivities.length > 0 ? ` · ${n.shiftActivities.join(', ')}` : ''
        }`
      : n.shiftActivities.join(', ');

  switch (n.action) {
    case 'daily_completion_reminder':
      return {
        title: isLo
          ? 'ຢືນຢັນສຳເລັດຮອບມື້ນີ້ (22:00)'
          : 'Confirm Today’s Shift (22:00)',
        description:
          n.summary ||
          (isLo
            ? `ກະລຸນາກົດ "ສຳເລັດ" ສຳລັບຮອບ ${fallbackShiftDesc}`
            : `Please click "Completed" for ${fallbackShiftDesc}`),
        actionHint: isLo ? 'ກົດສຳເລັດ' : 'Mark Completed',
      };

    case 'lead_daily_confirm_reminder':
      return {
        title: hasNoLeader
          ? isLo
            ? 'ບໍ່ມີຜູ້ນຳຮອບ — Admin ຢືນຢັນໂດຍກົງ'
            : 'No Leader Assigned — Admin Confirm'
          : isLo
            ? 'ກວດສອບການເຂົ້າຮ່ວມປະຈຳວັນ (22:00)'
            : '22:00 Daily Attendance Check',
        description:
          n.summary ||
          (isLo
            ? `ຕິດຕາມ/ຢືນຢັນອາສາ: ${name}`
            : `Follow up or confirm attendance for ${name}`),
        actionHint: isLo ? 'ຢືນຢັນ' : 'Confirm',
      };

    case 'completion_confirmed':
      return {
        title: isLo
          ? `${name} ກົດສຳເລັດຮອບແລ້ວ`
          : `${name} marked shift completed`,
        description:
          n.summary ||
          (isLo
            ? `ລໍຖ້າຜູ້ນຳອາສາຢືນຢັນຮອບ ${fallbackShiftDesc}`
            : `Ready for attendance confirmation on ${fallbackShiftDesc}`),
        actionHint: isLeadViewer
          ? isLo
            ? 'ຢືນຢັນ'
            : 'Confirm'
          : isLo
            ? 'ເບິ່ງຮອບ'
            : 'View Shift',
      };

    case 'completion_verified':
      return {
        title: aboutSelf
          ? isLo
            ? 'ຢືນຢັນການເຂົ້າຮ່ວມຮອບແລ້ວ'
            : 'Shift Attendance Confirmed'
          : isLo
            ? `ຢືນຢັນການເຂົ້າຮ່ວມຂອງ ${name} ແລ້ວ`
            : `Attendance Confirmed — ${name}`,
        description:
          n.summary ||
          (isLo
            ? `ຢືນຢັນຮອບ ${fallbackShiftDesc} ສຳເລັດແລ້ວ`
            : `Completed shift verified for ${fallbackShiftDesc}`),
        actionHint:
          isLeadViewer && !aboutSelf
            ? isLo
              ? 'ເບິ່ງລາຍຊື່'
              : 'Review Roster'
            : isLo
              ? 'ເບິ່ງຮອບຂອງຂ້ອຍ'
              : 'View Shift',
      };

    case 'completion_declined':
      return {
        title: aboutSelf
          ? isLo
            ? 'ອັບເດດສະຖານະການເຂົ້າຮ່ວມ'
            : 'Shift Attendance Updated'
          : isLo
            ? `ອັບເດດສະຖານະຮອບຂອງ ${name}`
            : `Attendance Updated — ${name}`,
        description: n.summary || fallbackShiftDesc,
        actionHint: isLo ? 'ກວດສອບ' : 'Review',
      };

    case 'certificate_early_requested':
      return {
        title: aboutSelf
          ? isLo
            ? 'ສົ່ງຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າແລ້ວ'
            : 'Early Certificate Request Submitted'
          : isLo
            ? `ຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າ — ${name}`
            : `Early Certificate Request — ${name}`,
        description:
          n.summary ||
          (isLo
            ? 'ລໍຖ້າຜູ້ນຳອາສາກວດສອບ ແລະ Admin ອະນຸມັດສຸດທ້າຍ'
            : 'Awaiting Leader verification and Admin final approval'),
        actionHint:
          isLeadViewer && !aboutSelf
            ? isAdmin
              ? isLo
                ? 'ກວດ & ອະນຸມັດ'
                : 'Review & Approve'
              : isLo
                ? 'ກວດສອບ'
                : 'Verify'
            : isLo
              ? 'ເບິ່ງໃບຢັ້ງຢືນ'
              : 'View Certificate',
      };

    case 'certificate_leader_verified':
      return {
        title: aboutSelf
          ? isLo
            ? 'ຜູ້ນຳອາສາກວດສອບຂໍ້ມູນແລ້ວ'
            : 'Certificate Record Verified by Leader'
          : isLo
            ? `ຜູ້ນຳກວດແລ້ວ — ລໍຖ້າ Admin ອະນຸມັດ (${name})`
            : `Ready for Admin Approval — ${name}`,
        description:
          n.summary ||
          (isLo
            ? 'ຂັ້ນຕອນ 1 ສຳເລັດ — ລໍຖ້າ Admin ອະນຸມັດໃບຢັ້ງຢືນ'
            : 'Step 1 complete — ready for final Admin certificate approval'),
        actionHint:
          isAdmin && !aboutSelf
            ? isLo
              ? 'ອະນຸມັດ'
              : 'Approve'
            : isLo
              ? 'ເບິ່ງໃບຢັ້ງຢືນ'
              : 'View Certificate',
      };

    case 'certificate_verified':
      return {
        title: aboutSelf
          ? isLo
            ? 'ອະນຸມັດໃບຢັ້ງຢືນແລ້ວ — ພ້ອມບັນທຶກ/ພິມ'
            : 'Certificate Approved — Ready to Save'
          : isLo
            ? `ອະນຸມັດໃບຢັ້ງຢືນໃຫ້ ${name} ແລ້ວ`
            : `Certificate Approved — ${name}`,
        description:
          n.summary ||
          (isLo
            ? 'ໃບຢັ້ງຢືນຂອງທ່ານພ້ອມໃຫ້ດາວໂຫຼດ ແລະ ພິມແລ້ວ'
            : 'Your Thank You Certificate is unlocked for download & print'),
        actionHint: isLo ? 'ເບິ່ງໃບຢັ້ງຢືນ' : 'View Certificate',
      };

    case 'certificate_revoked':
      return {
        title: aboutSelf
          ? isLo
            ? 'ສະຖານະໃບຢັ້ງຢືນມີການປ່ຽນແປງ'
            : 'Certificate Status Updated'
          : isLo
            ? `ປ່ຽນສະຖານະໃບຢັ້ງຢືນ — ${name}`
            : `Certificate Updated — ${name}`,
        description:
          n.summary ||
          (isLo
            ? 'ກັບສູ່ສະຖານະລໍຖ້າກວດສອບ'
            : 'Returned to pending verification status'),
        actionHint: isLo ? 'ກວດສອບ' : 'Review',
      };

    case 'lead_post_project_verify_reminder':
      return {
        title: hasNoLeader
          ? isLo
            ? 'ເປີດກວດສອບ 1 ອາທິດ — Admin ໂດຍກົງ'
            : '1-Week Verification Open — Admin Direct'
          : isLo
            ? 'ເປີດກວດສອບຫຼັງຈົບໂຄງການ (1 ອາທິດ)'
            : '1-Week Post-Project Verification Open',
        description:
          n.summary ||
          (isLo
            ? `ກວດສອບຜົນສຳເລັດຮອບ ແລະ ຂໍ້ມູນຂອງ ${name}`
            : `Verify attendance & records for ${name}`),
        actionHint: isLo ? 'ກວດສອບ' : 'Review',
      };

    case 'admin_post_project_approve_reminder':
      return {
        title: isLo
          ? 'ເປີດອະນຸມັດໃບຢັ້ງຢືນ (1 ອາທິດ)'
          : '1-Week Certificate Approval Window Open',
        description:
          n.summary ||
          (isLo
            ? 'ອາສາສະໝັກພ້ອມໃຫ້ Admin ອະນຸມັດໃບຢັ້ງຢືນສຸດທ້າຍ'
            : 'Volunteers are ready for final Admin certificate approval'),
        actionHint: isLo ? 'ອະນຸມັດ' : 'Review Roster',
      };

    case 'cancel_requested':
      return {
        title: isLo ? `ຄຳຂໍຍົກເລີກຮອບ — ${name}` : `Cancel Request — ${name}`,
        description: n.summary || fallbackShiftDesc,
        actionHint: isLeadViewer
          ? isLo
            ? 'ກວດສອບ'
            : 'Review'
          : isLo
            ? 'ເບິ່ງຮອບ'
            : 'View Shift',
      };

    case 'joined':
      if (n.pendingAdminApproval && isAdmin) {
        return {
          title: isLo
            ? `ຂໍອະນຸມັດອາສາຄົນທີ 6+ — ${name}`
            : `6th+ Volunteer Approval — ${name}`,
          description: n.summary || fallbackShiftDesc,
          actionHint: isLo ? 'ອະນຸມັດ' : 'Review',
        };
      }
      return {
        title: isLo ? `${name} ເຂົ້າຮ່ວມຮອບ` : `${name} joined a shift`,
        description: n.summary || fallbackShiftDesc,
        actionHint: isLo ? 'ເປີດຮອບ' : 'Open Shift',
      };

    case 'cancel_approved':
    case 'cancel_declined':
    case 'admin_approved':
    case 'admin_declined':
      return {
        title:
          n.action === 'cancel_approved'
            ? isLo
              ? 'ອະນຸມັດການຍົກເລີກຮອບແລ້ວ'
              : 'Cancellation Approved'
            : n.action === 'cancel_declined'
              ? isLo
                ? 'ປະຕິເສດຄຳຂໍຍົກເລີກຮອບ'
                : 'Cancellation Declined'
              : n.action === 'admin_approved'
                ? isLo
                  ? 'ອະນຸມັດການເຂົ້າຮ່ວມຮອບແລ້ວ'
                  : 'Shift Join Approved'
                : isLo
                  ? 'ປະຕິເສດການເຂົ້າຮ່ວມຮອບ'
                  : 'Shift Join Declined',
        description: n.summary || fallbackShiftDesc,
        actionHint: aboutSelf
          ? isLo
            ? 'ເບິ່ງຮອບ'
            : 'View Shift'
          : isLo
            ? 'ເປີດຕາຕະລາງ'
            : 'Open Shift',
      };

    case 'admin_security_alert':
      return {
        title: isLo ? 'ແຈ້ງເຕືອນຄວາມປອດໄພ Admin' : 'Admin Security Alert',
        description: n.summary || `${name} (${n.volunteerPhone})`,
        actionHint: isLo ? 'ເປີດໂປຣໄຟລ໌' : 'Review',
      };

    default:
      return {
        title:
          n.action === 'canceled'
            ? isLo
              ? `${name} ຍົກເລີກຮອບ`
              : `${name} canceled a shift`
            : n.action === 'idea_added'
              ? isLo
                ? `ໄອເດຍກິດຈະກຳໃໝ່ — ${name}`
                : `New Activity Idea — ${name}`
              : isLo
                ? `ອັບເດດຮອບອາສາ`
                : `Shift Schedule Update`,
        description: n.summary || fallbackShiftDesc,
        actionHint: isLo ? 'ເປີດເບິ່ງ' : 'Open Shift',
      };
  }
}

export const NotificationCenterDrawer: React.FC<
  NotificationCenterDrawerProps
> = ({
  open,
  onClose,
  lang,
  currentUser,
  effectiveUser,
  notifications,
  unreadCount,
  leaders,
  projectWindow,
  onMarkAllRead,
  onNotificationClick,
  onQuickJump,
  onOpenPeerProfile,
}) => {
  const isLo = lang === 'lo';
  const [activeFilter, setActiveFilter] =
    useState<NotificationFilterTab>('all');
  const [scheduleInfoExpanded, setScheduleInfoExpanded] = useState(false);

  const isLeadViewer =
    effectiveUser.preferredRole === 'Admin' ||
    effectiveUser.preferredRole === 'Volunteer Lead';

  // Close on Escape and lock body scroll while drawer is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  const now = useMemo(() => new Date(), [open, notifications.length]);

  const enriched = useMemo(() => {
    return notifications.map((n) => {
      const isUnread = !n.readByUserIds.includes(currentUser.id);
      const aboutSelf = isAboutViewer(n, effectiveUser);
      const actionRequired = isActionRequiredNotification(
        n,
        effectiveUser.preferredRole,
        aboutSelf,
      );
      const groupKey = getDateGroupKey(n.createdAt, now);
      return {
        notification: n,
        isUnread,
        aboutSelf,
        actionRequired,
        groupKey,
      };
    });
  }, [notifications, currentUser.id, effectiveUser, now]);

  const actionRequiredCount = useMemo(
    () => enriched.filter((item) => item.actionRequired).length,
    [enriched],
  );

  const filteredItems = useMemo(() => {
    if (activeFilter === 'unread') {
      return enriched.filter((item) => item.isUnread);
    }
    if (activeFilter === 'action_required') {
      return enriched.filter((item) => item.actionRequired);
    }
    return enriched;
  }, [enriched, activeFilter]);

  const groupedSections = useMemo(() => {
    const groups: Record<DateGroupKey, typeof filteredItems> = {
      today: [],
      yesterday: [],
      earlier: [],
    };
    for (const item of filteredItems.slice(0, 60)) {
      groups[item.groupKey].push(item);
    }
    const ordered: Array<{
      key: DateGroupKey;
      label: string;
      items: typeof filteredItems;
    }> = [
      {
        key: 'today',
        label: isLo ? 'ມື້ນີ້' : 'Today',
        items: groups.today,
      },
      {
        key: 'yesterday',
        label: isLo ? 'ມື້ວານນີ້' : 'Yesterday',
        items: groups.yesterday,
      },
      {
        key: 'earlier',
        label: isLo ? 'ກ່ອນໜ້ານີ້' : 'Earlier',
        items: groups.earlier,
      },
    ];
    return ordered.filter((g) => g.items.length > 0);
  }, [filteredItems, isLo]);

  if (!open) return null;

  const roleSubtitle = (() => {
    if (effectiveUser.preferredRole === 'Admin') {
      return isLo
        ? 'ການຢືນຢັນ 22:00, ຜູ້ນຳກວດສອບ, ຄຳຂໍລ່ວງໜ້າ & ອະນຸມັດໃບຢັ້ງຢືນ'
        : '22:00 checks, Leader verifications, early requests & final approvals';
    }
    if (effectiveUser.preferredRole === 'Volunteer Lead') {
      return isLo
        ? 'ແຈ້ງເຕືອນ 22:00 ຂອງຮອບທີ່ນຳ, ຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າ & ກວດສອບ 1 ອາທິດ'
        : '22:00 shift alerts, early certificate requests & 1-week verification';
    }
    return isLo
      ? 'ເຕືອນ 22:00 ມື້ອາສາ, ການຢືນຢັນຮອບ ແລະ ສະຖານະໃບຢັ້ງຢືນ'
      : '22:00 shift reminders, attendance confirmations & certificate status';
  })();

  const windowDetailText =
    projectWindow.lastScheduleDate && projectWindow.verifyStartDate
      ? isLo
        ? `ເປີດກວດສອບ 1 ອາທິດຫຼັງມື້ສຸດທ້າຍ (${formatDateWithYear(projectWindow.lastScheduleDate, lang)}): ເລີ່ມ ${formatDateWithYear(projectWindow.verifyStartDate, lang)}`
        : `Opens 1 week after last shift (${formatDateWithYear(projectWindow.lastScheduleDate, lang)}): ${formatDateWithYear(projectWindow.verifyStartDate, lang)}`
      : isLo
        ? '1 ອາທິດຫຼັງມື້ສຸດທ້າຍຂອງໂຄງການ (ຫຼື ຂໍລ່ວງໜ້າເມື່ອບໍ່ມີຮອບເຫຼືອ)'
        : 'Opens 1 week after last scheduled day (or Early Request with 0 shifts left)';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={isLo ? 'ສູນແຈ້ງເຕືອນ' : 'Notification Center'}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-neutral-950/35 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-out Drawer Panel */}
      <aside className="relative z-10 flex h-full w-full max-w-[440px] flex-col bg-white border-l border-neutral-200 shadow-2xl">
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3 border-b border-neutral-200 bg-white px-5 pt-5 pb-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FB5A0A]/10 text-[#FB5A0A]">
              <Bell className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#111111] tracking-tight">
                  {isLo ? 'ສູນແຈ້ງເຕືອນ' : 'Notification Center'}
                </h2>
                {unreadCount > 0 && (
                  <span className="inline-flex items-center rounded-md bg-[#FB5A0A]/10 px-1.5 py-0.5 text-[11px] font-bold text-[#FB5A0A] font-mono-tabular">
                    {unreadCount} {isLo ? 'ໃໝ່' : 'new'}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-neutral-500 leading-snug">
                {roleSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111] transition-colors"
            aria-label={isLo ? 'ປິດແຈ້ງເຕືອນ' : 'Close notifications'}
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Filter Tabs + Mark All Read Bar */}
        <div className="border-b border-neutral-200 bg-[#FCFCFA] px-5 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label={isLo ? 'ຕົວກອງແຈ້ງເຕືອນ' : 'Filter notifications'}
              className="inline-flex items-center rounded-lg border border-neutral-200 bg-white p-0.5"
            >
              {(
                [
                  {
                    id: 'all' as NotificationFilterTab,
                    label: isLo ? 'ທັງໝົດ' : 'All',
                    count: enriched.length,
                  },
                  {
                    id: 'unread' as NotificationFilterTab,
                    label: isLo ? 'ຍັງບໍ່ອ່ານ' : 'Unread',
                    count: unreadCount,
                  },
                  {
                    id: 'action_required' as NotificationFilterTab,
                    label: isLo ? 'ຕ້ອງດຳເນີນການ' : 'Action Required',
                    count: actionRequiredCount,
                  },
                ] as const
              ).map((tab) => {
                const active = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#FB5A0A] text-white shadow-xs'
                        : 'text-neutral-600 hover:text-[#111111] hover:bg-neutral-50'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span
                        className={`text-[10px] font-mono-tabular ${
                          active
                            ? 'text-white/90'
                            : tab.id === 'action_required'
                              ? 'text-[#FB5A0A] font-bold'
                              : 'text-neutral-400'
                        }`}
                      >
                        {tab.count > 99 ? '99+' : tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#FB5A0A] hover:bg-[#FB5A0A]/10 transition-colors whitespace-nowrap shrink-0"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {isLo ? 'ອ່ານທັງໝົດ' : 'Mark all read'}
                </span>
                <span className="sm:hidden">
                  {isLo ? 'ອ່ານໝົດ' : 'Read all'}
                </span>
              </button>
            )}
          </div>

          {/* Collapsible Auto-Schedule Strip */}
          <div className="rounded-xl border border-orange-200/70 bg-orange-50/50 px-3 py-2">
            <button
              type="button"
              onClick={() => setScheduleInfoExpanded((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left text-[11px]"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#111111]">
                <Sparkles className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                <span>
                  {isLo
                    ? 'ແຈ້ງເຕືອນອັດຕະໂນມັດ: 22:00 ປະຈຳວັນ · 1 ອາທິດຫຼັງຈົບ'
                    : 'Automated: 22:00 Daily Checks · 1-Week Post-Project'}
                </span>
              </span>
              {scheduleInfoExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 text-neutral-500 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-neutral-500 shrink-0" />
              )}
            </button>

            {scheduleInfoExpanded && (
              <div className="mt-2 pt-2 border-t border-orange-200/60 space-y-2 text-[11px] text-neutral-700">
                <p className="leading-relaxed">
                  <strong className="text-[#111111]">22:00:</strong>{' '}
                  {isLo
                    ? 'ແຈ້ງອາສາທີ່ຍັງບໍ່ໄດ້ກົດ "ສຳເລັດ", ພ້ອມແຈ້ງຜູ້ນຳອາສາ ແລະ Admin ເພື່ອຕິດຕາມ ຫຼື ຢືນຢັນໂດຍກົງ.'
                    : 'Alerts volunteers who haven’t clicked Completed, plus the Shift Leader & Admin for daily follow-up or direct confirmation.'}
                </p>
                <p className="leading-relaxed">
                  <strong className="text-[#111111]">
                    {isLo ? 'ໃບຢັ້ງຢືນ:' : 'Certificates:'}
                  </strong>{' '}
                  {windowDetailText}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {isLeadViewer ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onQuickJump('completion-verify')}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
                      >
                        {isLo ? 'ຄິວຢືນຢັນຮອບ' : 'Daily Queue'}
                        <ArrowRight className="h-3 w-3 text-[#FB5A0A]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickJump('certificates')}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
                      >
                        {isLo ? 'ອະນຸມັດໃບຢັ້ງຢືນ' : 'Certificate Roster'}
                        <ArrowRight className="h-3 w-3 text-[#FB5A0A]" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onQuickJump('my-shifts')}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
                      >
                        {isLo ? 'ຮອບອາສາຂອງຂ້ອຍ' : 'My Shifts'}
                        <ArrowRight className="h-3 w-3 text-[#FB5A0A]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickJump('my-certificate')}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
                      >
                        {isLo ? 'ໃບຢັ້ງຢືນຂອງຂ້ອຍ' : 'My Certificate'}
                        <ArrowRight className="h-3 w-3 text-[#FB5A0A]" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Notification Feed */}
        <div className="flex-1 overflow-y-auto">
          {groupedSections.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-8 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 border border-orange-200/70 text-[#FB5A0A]">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-[#111111]">
                {activeFilter === 'action_required'
                  ? isLo
                    ? 'ບໍ່ມີລາຍການທີ່ຕ້ອງດຳເນີນການ'
                    : 'No pending actions right now'
                  : isLo
                    ? 'ທ່ານອ່ານແຈ້ງເຕືອນຄົບແລ້ວ!'
                    : "You're all caught up!"}
              </h3>
              <p className="mt-1.5 max-w-xs text-xs text-neutral-500 leading-relaxed">
                {activeFilter === 'unread'
                  ? isLo
                    ? 'ບໍ່ມີແຈ້ງເຕືອນທີ່ຍັງບໍ່ທັນໄດ້ອ່ານ. ແຈ້ງເຕືອນໃໝ່ຈະປະກົດຢູ່ບ່ອນນີ້ໂດຍອັດຕະໂນມັດ.'
                    : 'No unread notifications right now. New shift reminders and approval updates will appear here.'
                  : activeFilter === 'action_required'
                    ? isLo
                      ? 'ການຢືນຢັນຮອບ 22:00, ການກວດສອບຜູ້ນຳ ແລະ ການອະນຸມັດໃບຢັ້ງຢືນທັງໝົດຖືກຈັດການແລ້ວ.'
                      : 'All 22:00 shift reminders, verifications, and certificate approvals are handled.'
                    : isLo
                      ? 'ເມື່ອມີການແຈ້ງເຕືອນຮອບ 22:00, ການຢືນຢັນ ຫຼື ໃບຢັ້ງຢືນ ຈະສະແດງຢູ່ບ່ອນນີ້.'
                      : 'Shift reminders, Leader verifications, and certificate updates will appear here.'}
              </p>
              {activeFilter !== 'all' && enriched.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter('all')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
                >
                  {isLo ? 'ເບິ່ງແຈ້ງເຕືອນທັງໝົດ' : 'View all notifications'}
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-neutral-100">
              {groupedSections.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <div className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-100 bg-[#FCFCFA]/95 backdrop-blur-xs px-5 py-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                      {group.label}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-neutral-400">
                      {group.items.length}
                    </span>
                  </div>

                  <div className="divide-y divide-neutral-100">
                    {group.items.map(
                      ({ notification: n, isUnread, aboutSelf, actionRequired }) => {
                        const cat = getCategoryVisual(n);
                        const CatIcon = cat.Icon;
                        const structured = getStructuredNotificationCopy(
                          n,
                          effectiveUser.preferredRole,
                          aboutSelf,
                          lang,
                        );
                        const relativeTime = formatRelativeNotificationTime(
                          n.createdAt,
                          lang,
                          now,
                        );
                        const hasShiftDate =
                          Boolean(n.shiftDate) &&
                          /^\d{4}-\d{2}-\d{2}$/.test(n.shiftDate);
                        const leadersText =
                          n.shiftLeaders.length > 0
                            ? n.shiftLeaders
                                .map((l) => resolveLeaderDisplayName(l, leaders))
                                .join(', ')
                            : '';

                        const hasClickableUser = Boolean(
                          onOpenPeerProfile && n.volunteerName?.trim(),
                        );

                        return (
                          <div
                            key={n.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => onNotificationClick(n)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onNotificationClick(n);
                              }
                            }}
                            className={`group w-full text-left px-5 py-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FB5A0A] ${
                              isUnread
                                ? 'bg-orange-50/40 hover:bg-orange-50/75'
                                : 'bg-white hover:bg-[#FCFCFA]'
                            }`}
                          >
                            <div className="flex items-start gap-3.5">
                              {/* Category Icon Tile */}
                              <div
                                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${cat.iconBgClass}`}
                              >
                                <CatIcon className={`h-4 w-4 ${cat.iconClass}`} />
                              </div>

                              {/* Body */}
                              <div className="min-w-0 flex-1 space-y-1">
                                {/* Top Meta Row: Category + Relative Timestamp + Unread Dot */}
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`text-[11px] font-semibold truncate ${cat.textClass}`}
                                    >
                                      {isLo ? cat.labelLo : cat.labelEn}
                                    </span>
                                    {actionRequired && isUnread && (
                                      <span className="text-[10px] font-semibold text-[#FB5A0A]">
                                        · {isLo ? 'ຕ້ອງການ' : 'Action'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="text-[11px] font-mono-tabular text-neutral-400">
                                      {relativeTime}
                                    </span>
                                    {isUnread && (
                                      <span
                                        className="h-2 w-2 rounded-full bg-[#FB5A0A] shrink-0"
                                        aria-label={isLo ? 'ຍັງບໍ່ອ່ານ' : 'Unread'}
                                      />
                                    )}
                                  </div>
                                </div>

                                {/* Short Bold Title */}
                                <p
                                  className={`text-[13px] leading-snug ${
                                    isUnread
                                      ? 'font-bold text-[#111111]'
                                      : 'font-semibold text-neutral-800'
                                  }`}
                                >
                                  {structured.title}
                                </p>

                                {/* Concise Description */}
                                <p className="text-xs text-neutral-600 leading-relaxed line-clamp-2">
                                  {structured.description}
                                </p>

                                {/* Context + Subtle Action Hint */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    {hasClickableUser && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOpenPeerProfile?.({
                                            fullName: n.volunteerName,
                                            phone: n.volunteerPhone,
                                            role: n.volunteerRole,
                                            participationMode: n.participationMode,
                                            shiftId: n.shiftId || undefined,
                                          });
                                        }}
                                        title={
                                          isLo
                                            ? 'ກົດເພື່ອເບິ່ງໂປຣໄຟລ໌'
                                            : 'View user profile'
                                        }
                                        className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111111] hover:border-[#FB5A0A]/60 hover:text-[#FB5A0A] transition-colors max-w-[170px] truncate cursor-pointer"
                                      >
                                        <UserIcon className="h-3 w-3 shrink-0 text-[#FB5A0A]" />
                                        <span className="truncate">
                                          {n.volunteerName}
                                        </span>
                                      </button>
                                    )}
                                    <span className="truncate text-[11px] text-neutral-500 font-mono-tabular">
                                      {hasShiftDate
                                        ? `${formatDateWithYear(n.shiftDate, lang)}${
                                            n.shiftTimeRange
                                              ? ` · ${n.shiftTimeRange}`
                                              : ''
                                          }`
                                        : leadersText
                                          ? `${isLo ? 'ຜູ້ນຳ:' : 'Lead:'} ${leadersText}`
                                          : !hasClickableUser
                                            ? n.volunteerName
                                            : ''}
                                    </span>
                                  </div>
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FB5A0A] whitespace-nowrap shrink-0 group-hover:translate-x-0.5 transition-transform">
                                    {structured.actionHint}
                                    <ArrowRight className="h-3 w-3" />
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      },
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
