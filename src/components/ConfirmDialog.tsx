import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { UI_COPY } from '../data/translations.ts';
import type { UILanguage } from '../types/volunteer.ts';

interface ConfirmDialogProps {
  open: boolean;
  lang?: UILanguage;
  title: string;
  description: string;
  warningBanner?: string;
  details?: string[];
  requireAcknowledgeLabel?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  loadingLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  lang = 'en',
  title,
  description,
  warningBanner,
  details,
  requireAcknowledgeLabel,
  confirmLabel,
  cancelLabel,
  tone = 'primary',
  loading = false,
  loadingLabel,
  onConfirm,
  onCancel,
}) => {
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (open) {
      setAcknowledged(false);
    }
  }, [open]);

  if (!open) return null;

  const resolvedCancelLabel = cancelLabel || UI_COPY[lang].common.cancel;
  const confirmDisabled =
    loading || (Boolean(requireAcknowledgeLabel) && !acknowledged);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 shadow-xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                tone === 'danger'
                  ? 'bg-rose-50 text-rose-700'
                  : 'bg-[#FB5A0A]/10 text-[#FB5A0A]'
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="text-lg font-semibold text-[#111111]"
              >
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-700">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111] transition-colors"
            aria-label={UI_COPY[lang].common.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {warningBanner && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs sm:text-sm font-medium leading-relaxed text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>{warningBanner}</span>
          </div>
        )}

        {details && details.length > 0 && (
          <ul className="mt-4 space-y-1.5 rounded-xl bg-[#FCFCFA] border border-[#FB5A0A]/25 p-3.5 text-xs text-[#111111]">
            {details.map((item, index) => (
              <li key={index} className="leading-relaxed">
                • {item}
              </li>
            ))}
          </ul>
        )}

        {requireAcknowledgeLabel && (
          <label className="mt-4 flex items-start gap-2.5 rounded-xl border border-neutral-200 bg-[#FCFCFA] px-3.5 py-2.5 text-xs font-medium text-[#111111] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-[#FB5A0A] focus:ring-[#FB5A0A] shrink-0"
            />
            <span className="leading-relaxed">{requireAcknowledgeLabel}</span>
          </label>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="min-h-[42px] px-4 py-2 rounded-lg border border-neutral-300 bg-white text-sm font-medium text-[#111111] hover:bg-[#FCFCFA] transition-colors whitespace-nowrap shrink-0"
          >
            {resolvedCancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={confirmDisabled}
            className={`min-h-[42px] px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-[#FB5A0A] hover:bg-[#E04D05]'
            }`}
          >
            {loading
              ? loadingLabel ||
                (lang === 'lo' ? 'ກຳລັງດຳເນີນການ...' : 'Processing...')
              : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
