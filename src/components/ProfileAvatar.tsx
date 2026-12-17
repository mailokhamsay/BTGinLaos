import React from 'react';
import { Check } from 'lucide-react';
import { UILanguage } from '../types/volunteer.ts';

export const ANIMAL_AVATAR_SHEET_URL =
  './assets/aistudio/animal-work-ambulance-hospital-vector-set-funny-mammal-physician-healthcare-specialist-328782196_a8d52702.webp';

export interface AnimalAvatarOption {
  id: string;
  labelEn: string;
  labelLo: string;
  spriteClass: string;
}

export const ANIMAL_AVATAR_OPTIONS: AnimalAvatarOption[] = [
  {
    id: 'cow-nurse',
    labelEn: 'Cow Nurse',
    labelLo: 'ງົວພະຍາບານ',
    spriteClass: '-left-[6%] -top-[6%]',
  },
  {
    id: 'bear-eye',
    labelEn: 'Bear Doctor',
    labelLo: 'ໝີທ່ານໝໍ',
    spriteClass: '-left-[115%] -top-[9%]',
  },
  {
    id: 'cat-cone',
    labelEn: 'Cat Care',
    labelLo: 'ແມວນ້ອຍ',
    spriteClass: '-left-[217%] -top-[13%]',
  },
  {
    id: 'dog-doctor',
    labelEn: 'Puppy Doctor',
    labelLo: 'ໝານ້ອຍທ່ານໝໍ',
    spriteClass: '-left-[9%] -top-[109%]',
  },
  {
    id: 'penguin-medic',
    labelEn: 'Penguin Medic',
    labelLo: 'ແພນກວິນກູ້ໄພ',
    spriteClass: '-left-[116%] -top-[107%]',
  },
  {
    id: 'bunny-nurse',
    labelEn: 'Bunny Nurse',
    labelLo: 'ກະຕ່າຍພະຍາບານ',
    spriteClass: '-left-[214%] -top-[104%]',
  },
  {
    id: 'wolf-nurse',
    labelEn: 'Wolf Nurse',
    labelLo: 'ໝາປ່າພະຍາບານ',
    spriteClass: '-left-[9%] -top-[209%]',
  },
  {
    id: 'chipmunk-medic',
    labelEn: 'Chipmunk Medic',
    labelLo: 'ກະຮອກທ່ານໝໍ',
    spriteClass: '-left-[115%] -top-[209%]',
  },
  {
    id: 'tiger-doctor',
    labelEn: 'Tiger Doctor',
    labelLo: 'ເສືອນ້ອຍທ່ານໝໍ',
    spriteClass: '-left-[217%] -top-[209%]',
  },
];

export const VALID_AVATAR_IDS = new Set<string>(
  ANIMAL_AVATAR_OPTIONS.map((opt) => opt.id),
);

export function sanitizeAvatarId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return VALID_AVATAR_IDS.has(trimmed) ? trimmed : undefined;
}

export function computeInitials(fullName?: string, nickname?: string): string {
  const source = (nickname || fullName || 'BT').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface ProfileAvatarProps {
  avatarId?: string;
  fullName?: string;
  nickname?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-10 w-10 rounded-xl text-xs',
  md: 'h-12 w-12 rounded-xl text-sm',
  lg: 'h-14 w-14 sm:h-16 sm:w-16 rounded-2xl text-lg sm:text-xl',
};

export const ProfileAvatar: React.FC<ProfileAvatarProps> = ({
  avatarId,
  fullName,
  nickname,
  size = 'lg',
  className = '',
}) => {
  const option = avatarId
    ? ANIMAL_AVATAR_OPTIONS.find((item) => item.id === avatarId)
    : undefined;
  const sizeClass = SIZE_CLASSES[size];

  if (option) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden bg-white border-2 border-[#FB5A0A]/25 shadow-sm ring-4 ring-[#FB5A0A]/10 select-none ${sizeClass} ${className}`}
      >
        <img
          src={ANIMAL_AVATAR_SHEET_URL}
          alt={option.labelEn}
          draggable={false}
          className={`pointer-events-none absolute w-[320%] h-auto max-w-none ${option.spriteClass}`}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center bg-gradient-to-br from-[#FB5A0A] to-[#D94602] text-white font-extrabold tracking-tight shadow-md shadow-[#FB5A0A]/20 ring-4 ring-[#FB5A0A]/10 select-none ${sizeClass} ${className}`}
    >
      {computeInitials(fullName, nickname)}
    </div>
  );
};

interface AvatarPickerProps {
  value?: string;
  onChange: (nextAvatarId: string) => void;
  fullName?: string;
  nickname?: string;
  lang: UILanguage;
  compact?: boolean;
}

export const AvatarPicker: React.FC<AvatarPickerProps> = ({
  value,
  onChange,
  fullName,
  nickname,
  lang,
  compact = false,
}) => {
  const isLo = lang === 'lo';
  const currentId = sanitizeAvatarId(value) || '';
  const initials = computeInitials(fullName, nickname);

  return (
    <div className="rounded-xl border border-slate-200 bg-[#FCFCFA] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <ProfileAvatar
            avatarId={currentId || undefined}
            fullName={fullName}
            nickname={nickname}
            size="md"
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#111111]">
              {isLo ? 'ຮູບໂປຣໄຟລ໌ (Avatar)' : 'Profile Avatar'}
            </p>
            <p className="text-[11px] text-slate-500">
              {isLo
                ? 'ເລືອກຕົວກາຕູນສັດໂຮງໝໍ ຫຼື ຕົວອັກສອນຫຍໍ້ (ສາມາດປ່ຽນໄດ້ໃນການຕັ້ງຄ່າ)'
                : 'Pick a cute hospital mascot or initials (editable anytime in Settings)'}
            </p>
          </div>
        </div>
      </div>

      <div
        className={`grid gap-2 ${
          compact ? 'grid-cols-5' : 'grid-cols-5 sm:grid-cols-5'
        }`}
      >
        {/* Initials option */}
        <button
          type="button"
          onClick={() => onChange('')}
          aria-pressed={currentId === ''}
          className={`group relative flex flex-col items-center gap-1 rounded-xl border p-1.5 transition-all ${
            currentId === ''
              ? 'border-[#FB5A0A] bg-orange-50/80 ring-2 ring-[#FB5A0A]/25'
              : 'border-slate-200 bg-white hover:border-[#FB5A0A]/60'
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#FB5A0A] to-[#D94602] text-white text-xs font-extrabold">
            {initials}
          </div>
          <span className="text-[10px] font-semibold text-slate-700 truncate max-w-full">
            {isLo ? 'ຕົວອັກສອນ' : 'Initials'}
          </span>
          {currentId === '' && (
            <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#FB5A0A] text-white shadow-xs">
              <Check className="h-2.5 w-2.5" />
            </span>
          )}
        </button>

        {ANIMAL_AVATAR_OPTIONS.map((opt) => {
          const isSelected = currentId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              aria-pressed={isSelected}
              title={isLo ? opt.labelLo : opt.labelEn}
              className={`group relative flex flex-col items-center gap-1 rounded-xl border p-1.5 transition-all ${
                isSelected
                  ? 'border-[#FB5A0A] bg-orange-50/80 ring-2 ring-[#FB5A0A]/25'
                  : 'border-slate-200 bg-white hover:border-[#FB5A0A]/60'
              }`}
            >
              <div className="relative h-11 w-11 overflow-hidden rounded-xl bg-white border border-slate-100">
                <img
                  src={ANIMAL_AVATAR_SHEET_URL}
                  alt={isLo ? opt.labelLo : opt.labelEn}
                  draggable={false}
                  className={`pointer-events-none absolute w-[320%] h-auto max-w-none ${opt.spriteClass}`}
                />
              </div>
              <span className="text-[10px] font-semibold text-slate-700 truncate max-w-full">
                {isLo ? opt.labelLo : opt.labelEn}
              </span>
              {isSelected && (
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#FB5A0A] text-white shadow-xs">
                  <Check className="h-2.5 w-2.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
