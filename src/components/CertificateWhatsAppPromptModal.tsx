import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  Phone,
  ShieldCheck,
  X,
} from 'lucide-react';
import { UILanguage } from '../types/volunteer.ts';
import { buildCertificateApprovedWhatsAppPayload } from '../utils/shiftHelpers.ts';

export interface CertificateWhatsAppTarget {
  volunteerName: string;
  volunteerPhone?: string;
  adminName?: string;
  adminPhone?: string;
}

interface CertificateWhatsAppPromptModalProps {
  open: boolean;
  lang: UILanguage;
  target: CertificateWhatsAppTarget | null;
  onClose: () => void;
}

export const CertificateWhatsAppPromptModal: React.FC<
  CertificateWhatsAppPromptModalProps
> = ({ open, lang, target, onClose }) => {
  const isLo = lang === 'lo';
  const [phoneInput, setPhoneInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [launched, setLaunched] = useState(false);

  useEffect(() => {
    if (!open || !target) return;
    setPhoneInput(target.volunteerPhone || '');
    setCopied(false);
    setLaunched(false);
  }, [open, target]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const payload = useMemo(() => {
    if (!target) return null;
    return buildCertificateApprovedWhatsAppPayload({
      volunteerName: target.volunteerName,
      volunteerPhone: phoneInput,
      adminName: target.adminName,
      adminPhone: target.adminPhone,
    });
  }, [target, phoneInput]);

  if (!open || !target || !payload) return null;

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(payload.message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-neutral-950/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={
        isLo
          ? 'ສົ່ງແຈ້ງເຕືອນໃບຢັ້ງຢືນທາງ WhatsApp'
          : 'Send Certificate Approval WhatsApp Notification'
      }
    >
      <div className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-neutral-200 bg-[#FCFCFA] px-5 py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-700">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isLo ? 'ອະນຸມັດໃບຢັ້ງຢືນແລ້ວ' : 'Certificate Approved'}
                </span>
              </div>
              <h3 className="mt-0.5 text-base font-bold text-[#111111] leading-snug">
                {isLo
                  ? `ສົ່ງຂໍ້ຄວາມ WhatsApp ຫາ ${payload.volunteerName}`
                  : `Send WhatsApp to ${payload.volunteerName}`}
              </h3>
              <p className="mt-0.5 text-xs text-neutral-500">
                {isLo
                  ? 'ສົ່ງລິ້ງໃບຢັ້ງຢືນໂດຍກົງຈາກເບີ Admin ໄປຫາອາສາສະໝັກ.'
                  : 'Send the thank-you message & direct certificate link from Admin WhatsApp.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111] transition-colors"
            aria-label={isLo ? 'ປິດ' : 'Close'}
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {/* Sender / Recipient Attribution */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-neutral-200 bg-[#FCFCFA] px-3.5 py-2.5">
              <span className="flex items-center gap-1 text-[11px] font-semibold text-neutral-500">
                <ShieldCheck className="h-3.5 w-3.5 text-[#FB5A0A]" />
                {isLo ? 'ສົ່ງຈາກ (Admin)' : 'From (Admin WhatsApp)'}
              </span>
              <p className="mt-1 text-xs font-bold text-[#111111] truncate">
                {payload.senderAdminName}
              </p>
              <p className="text-xs font-mono-tabular text-neutral-600">
                {payload.senderAdminPhone}
              </p>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white px-3.5 py-2.5">
              <label
                htmlFor="cert-wa-phone-input"
                className="flex items-center gap-1 text-[11px] font-semibold text-neutral-500"
              >
                <Phone className="h-3.5 w-3.5 text-emerald-700" />
                {isLo ? 'ເບີ WhatsApp ອາສາສະໝັກ' : 'To (Volunteer WhatsApp)'}
              </label>
              <input
                id="cert-wa-phone-input"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder={isLo ? 'ເຊັ່ນ: 020 5555 1234' : 'e.g. 020 5555 1234'}
                className="mt-1 w-full rounded-lg border border-neutral-200 bg-[#FCFCFA] px-2.5 py-1.5 text-xs font-mono-tabular font-semibold text-[#111111] focus:border-[#FB5A0A] focus:bg-white focus:outline-none"
              />
              {!payload.hasRecipientPhone && (
                <p className="mt-1 text-[10px] font-medium text-amber-700">
                  {isLo
                    ? 'ຍັງບໍ່ມີເບີໂທ — ໃສ່ເບີໂທ ຫຼື ເລືອກຜູ້ຮັບໃນ WhatsApp.'
                    : 'No phone on file — enter number or pick contact in WhatsApp.'}
                </p>
              )}
            </div>
          </div>

          {/* Pre-filled Message Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-neutral-600">
                {isLo
                  ? 'ຂໍ້ຄວາມທີ່ກຽມໄວ້ (EN & LO)'
                  : 'Pre-filled WhatsApp Message (EN & LO)'}
              </span>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-neutral-600 hover:bg-neutral-100 hover:text-[#111111] transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    <span className="text-emerald-700">
                      {isLo ? 'ສຳເນົາແລ້ວ' : 'Copied'}
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>{isLo ? 'ສຳເນົາຂໍ້ຄວາມ' : 'Copy text'}</span>
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-neutral-200 bg-[#FCFCFA] p-3.5 font-sans text-xs leading-relaxed text-neutral-800">
              {payload.message}
            </pre>
          </div>

          {launched && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              {isLo
                ? 'ເປີດ WhatsApp ພ້ອມຂໍ້ຄວາມແລ້ວ — ກົດສົ່ງໃນແອັບ WhatsApp ຂອງ Admin ໄດ້ເລີຍ.'
                : 'WhatsApp opened with the pre-filled message — tap Send in your Admin WhatsApp.'}
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-neutral-200 bg-[#FCFCFA] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-neutral-200 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 transition-colors"
          >
            {launched
              ? isLo
                ? 'ສຳເລັດ'
                : 'Done'
              : isLo
                ? 'ຂ້າມໄປກ່ອນ'
                : 'Not Now'}
          </button>

          <a
            href={payload.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setLaunched(true)}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors shadow-xs whitespace-nowrap"
          >
            <MessageCircle className="h-4 w-4 shrink-0" />
            <span>
              {payload.hasRecipientPhone
                ? isLo
                  ? 'ເປີດ WhatsApp & ສົ່ງຂໍ້ຄວາມ'
                  : 'Send WhatsApp Message'
                : isLo
                  ? 'ເປີດ WhatsApp (ເລືອກຜູ້ຮັບ)'
                  : 'Open WhatsApp (Pick Contact)'}
            </span>
            <ExternalLink className="h-3.5 w-3.5 opacity-85 shrink-0" />
          </a>
        </div>
      </div>
    </div>
  );
};
