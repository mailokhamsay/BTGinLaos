import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Printer,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CertificateType,
  UILanguage,
  VolunteerCertificateSummary,
  VolunteerUser,
} from '../types/volunteer.ts';
import { apiService } from '../services/apiService.ts';
import { UI_COPY } from '../data/translations.ts';
import {
  getCertificateCitationParts,
  getCertificateTypeLabel,
  getModeLabel,
  getProjectCertificateReleaseStatus,
  getRoleLabel,
  getSpokenLangLabel,
  inferProjectPeriodLabel,
  normalizeCertificateNameKey,
  ProjectCertificateReleaseStatus,
} from '../utils/shiftHelpers.ts';

interface CertificateModalProps {
  open: boolean;
  lang: UILanguage;
  summary: VolunteerCertificateSummary | null;
  currentUser?: VolunteerUser | null;
  canVerify?: boolean;
  projectReleaseStatus?: ProjectCertificateReleaseStatus;
  onVerifyChange?: (payload: {
    fullName: string;
    certificateType: CertificateType;
    periodLabel: string;
    verified: boolean;
    note?: string;
    source: 'shift' | 'manual';
  }) => Promise<void>;
  onGoToProfile?: (
    summary: VolunteerCertificateSummary,
    matchedProfile: VolunteerUser | null,
  ) => void;
  onClose: () => void;
}

const COVER_TEMPLATE_SRC = './assets/aistudio/1_3b30d4b1.png';

type PreviewPageMode = 'both' | 'page1' | 'page2';

function drawStyledCitationCanvas(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  certificateType: CertificateType,
  periodLabel: string,
) {
  const citation = getCertificateCitationParts(certificateType, periodLabel);
  const segments: Array<{ text: string; bold: boolean }> = [
    { text: citation.prefix, bold: false },
    { text: citation.brand, bold: true },
    { text: citation.suffix, bold: false },
  ];

  const tokens: Array<{ word: string; bold: boolean }> = [];
  for (const seg of segments) {
    const parts = seg.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      tokens.push({ word: part, bold: seg.bold });
    }
  }

  const lines: Array<Array<{ word: string; bold: boolean }>> = [];
  let currentLine: Array<{ word: string; bold: boolean }> = [];
  let currentWidth = 0;

  for (const token of tokens) {
    ctx.font = `${token.bold ? '700' : '400'} 34px "Plus Jakarta Sans", sans-serif`;
    const w = ctx.measureText(token.word).width;
    if (
      currentLine.length > 0 &&
      currentWidth + w > maxWidth &&
      token.word.trim().length > 0
    ) {
      while (
        currentLine.length > 0 &&
        currentLine[currentLine.length - 1].word.trim() === ''
      ) {
        currentLine.pop();
      }
      lines.push(currentLine);
      currentLine = [];
      currentWidth = 0;
    }
    if (currentLine.length === 0 && token.word.trim() === '') {
      continue;
    }
    currentLine.push(token);
    currentWidth += w;
  }
  if (currentLine.length > 0) {
    while (
      currentLine.length > 0 &&
      currentLine[currentLine.length - 1].word.trim() === ''
    ) {
      currentLine.pop();
    }
    if (currentLine.length > 0) lines.push(currentLine);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1D3557';

  lines.forEach((lineTokens, idx) => {
    let totalW = 0;
    for (const tok of lineTokens) {
      ctx.font = `${tok.bold ? '700' : '400'} 34px "Plus Jakarta Sans", sans-serif`;
      totalW += ctx.measureText(tok.word).width;
    }
    let cursorX = centerX - totalW / 2;
    const y = startY + idx * lineHeight;
    for (const tok of lineTokens) {
      ctx.font = `${tok.bold ? '700' : '400'} 34px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(tok.word, cursorX, y);
      cursorX += ctx.measureText(tok.word).width;
    }
  });
}

function drawJustaSignatureCanvas(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  baseY: number,
) {
  ctx.save();
  ctx.translate(centerX - 140, baseY - 108);
  ctx.scale(1.15, 1.15);
  ctx.strokeStyle = '#111827';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.2;

  ctx.beginPath();
  ctx.moveTo(22, 18);
  ctx.bezierCurveTo(38, 10, 44, 14, 41, 44);
  ctx.bezierCurveTo(39, 68, 35, 84, 24, 82);
  ctx.bezierCurveTo(14, 80, 14, 52, 27, 46);
  ctx.bezierCurveTo(36, 42, 46, 56, 52, 56);
  ctx.bezierCurveTo(58, 56, 61, 44, 65, 44);
  ctx.bezierCurveTo(68, 44, 69, 57, 74, 57);
  ctx.bezierCurveTo(79, 57, 83, 41, 88, 42);
  ctx.bezierCurveTo(92, 43, 93, 56, 98, 56);
  ctx.bezierCurveTo(103, 56, 107, 25, 110, 25);
  ctx.bezierCurveTo(112, 25, 110, 56, 116, 56);
  ctx.bezierCurveTo(121, 56, 125, 43, 130, 44);
  ctx.bezierCurveTo(135, 45, 135, 56, 142, 56);
  ctx.bezierCurveTo(148, 56, 152, 42, 158, 44);
  ctx.bezierCurveTo(163, 46, 162, 57, 168, 56);
  ctx.bezierCurveTo(175, 55, 182, 24, 189, 26);
  ctx.bezierCurveTo(194, 28, 186, 58, 194, 57);
  ctx.bezierCurveTo(201, 56, 206, 44, 212, 46);
  ctx.bezierCurveTo(217, 48, 216, 57, 224, 56);
  ctx.bezierCurveTo(230, 55, 234, 44, 239, 46);
  ctx.bezierCurveTo(243, 48, 244, 57, 248, 55);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(100, 35);
  ctx.lineTo(123, 33);
  ctx.stroke();
  ctx.restore();
}

function drawPresidentSignatureCanvas(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  baseY: number,
) {
  ctx.save();
  ctx.translate(centerX - 165, baseY - 115);
  ctx.scale(1.18, 1.18);
  ctx.strokeStyle = '#111827';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.0;

  ctx.beginPath();
  ctx.moveTo(22, 88);
  ctx.bezierCurveTo(85, 55, 145, 18, 156, 14);
  ctx.bezierCurveTo(162, 12, 132, 34, 122, 46);
  ctx.bezierCurveTo(108, 62, 118, 66, 136, 56);
  ctx.bezierCurveTo(156, 44, 174, 26, 170, 22);
  ctx.bezierCurveTo(164, 18, 140, 40, 144, 52);
  ctx.bezierCurveTo(148, 62, 184, 38, 222, 18);
  ctx.lineTo(278, 8);
  ctx.bezierCurveTo(244, 24, 130, 74, 78, 84);
  ctx.bezierCurveTo(64, 87, 74, 70, 95, 58);
  ctx.bezierCurveTo(114, 48, 128, 58, 112, 72);
  ctx.stroke();
  ctx.restore();
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  open,
  lang,
  summary,
  currentUser,
  canVerify = false,
  projectReleaseStatus,
  onVerifyChange,
  onGoToProfile,
  onClose,
}) => {
  const copy = UI_COPY[lang];
  const [downloading, setDownloading] = useState(false);
  const [savingVerify, setSavingVerify] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<PreviewPageMode>('page2');
  const [selectedType, setSelectedType] =
    useState<CertificateType>('volunteer');
  const [periodInput, setPeriodInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [matchedProfile, setMatchedProfile] = useState<VolunteerUser | null>(
    null,
  );
  const [loadingProfile, setLoadingProfile] = useState(false);

  useEffect(() => {
    if (summary) {
      setSelectedType(summary.certificateType);
      setPeriodInput(
        summary.periodLabel || inferProjectPeriodLabel(summary.completedDates),
      );
      setNoteInput(summary.verificationNote || '');
      setVerifyError(null);
    }
  }, [summary]);

  useEffect(() => {
    if (!open || !summary || !canVerify) {
      setMatchedProfile(null);
      return;
    }
    let cancelled = false;
    setLoadingProfile(true);
    apiService
      .adminLookupVolunteerProfile({
        name: summary.fullName,
        phone: summary.phones?.[0],
      })
      .then((profile) => {
        if (!cancelled) {
          setMatchedProfile(profile);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMatchedProfile(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingProfile(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, summary, canVerify]);

  if (!open || !summary) return null;

  const defaultPeriod =
    summary.periodLabel || inferProjectPeriodLabel(summary.completedDates);

  const isSelfSummary = Boolean(
    currentUser &&
      (normalizeCertificateNameKey(currentUser.fullName) === summary.key ||
        (matchedProfile && matchedProfile.id === currentUser.id)),
  );
  const resolvedProfile =
    matchedProfile || (isSelfSummary ? currentUser ?? null : null);

  const effectiveReleaseStatus =
    projectReleaseStatus ||
    getProjectCertificateReleaseStatus([], Date.now(), lang);
  const isProjectEnded = effectiveReleaseStatus.projectEnded;
  const isVerified = Boolean(summary.verified);
  const canDownloadOrPrint = isVerified && isProjectEnded;
  const activeType = canVerify ? selectedType : summary.certificateType;
  const activePeriod =
    canVerify && periodInput.trim() ? periodInput.trim() : defaultPeriod;
  const citation = getCertificateCitationParts(activeType, activePeriod);

  const handleToggleVerify = async (verified: boolean) => {
    if (!onVerifyChange || !canVerify) return;
    setSavingVerify(true);
    setVerifyError(null);
    try {
      await onVerifyChange({
        fullName: summary.fullName,
        certificateType: selectedType,
        periodLabel: periodInput.trim() || defaultPeriod,
        verified,
        note: noteInput.trim() || undefined,
        source: summary.source,
      });
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດບັນທຶກການຢືນຢັນໄດ້.'
            : 'Failed to update verification.',
      );
    } finally {
      setSavingVerify(false);
    }
  };

  const handlePrintCertificate = () => {
    if (!canDownloadOrPrint) return;
    document.body.removeAttribute('data-print-target');
    window.print();
  };

  const handleDownloadCertificatePng = async () => {
    if (!canDownloadOrPrint) return;
    setDownloading(true);
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 1414;
      canvas.height = 2000;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = COVER_TEMPLATE_SRC;
      });

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 412, canvas.width, 1134);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#E21836';
      ctx.font = '700 108px "Fredoka", "Plus Jakarta Sans", sans-serif';
      ctx.fillText('CERTIFICATE', canvas.width / 2, 465);

      ctx.font = '700 66px "Fredoka", "Plus Jakarta Sans", sans-serif';
      ctx.fillText('OF APPRECIATION', canvas.width / 2, 560);

      ctx.fillStyle = '#1D3557';
      ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        'THIS CERTIFICATE IS PROUDLY PRESENTED TO:',
        canvas.width / 2,
        645,
      );

      // Official certificate ALWAYS uses English Full Name only (never Nickname)
      const cleanName = summary.fullName.trim();
      let scriptSize = 112;
      ctx.font = `400 ${scriptSize}px "Alex Brush", cursive`;
      while (ctx.measureText(cleanName).width > 1060 && scriptSize > 58) {
        scriptSize -= 4;
        ctx.font = `400 ${scriptSize}px "Alex Brush", cursive`;
      }
      ctx.fillStyle = '#1D3557';
      ctx.fillText(cleanName, canvas.width / 2, 825);

      ctx.strokeStyle = '#DF1E26';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(162, 908);
      ctx.lineTo(canvas.width - 162, 908);
      ctx.stroke();

      drawStyledCitationCanvas(
        ctx,
        canvas.width / 2,
        984,
        1080,
        54,
        activeType,
        activePeriod,
      );

      const leftCenterX = 395;
      const rightCenterX = 1005;
      const sigLineY = 1485;

      drawJustaSignatureCanvas(ctx, leftCenterX, sigLineY);
      drawPresidentSignatureCanvas(ctx, rightCenterX, sigLineY);

      ctx.strokeStyle = '#DF1E26';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(leftCenterX - 205, sigLineY);
      ctx.lineTo(leftCenterX + 205, sigLineY);
      ctx.moveTo(rightCenterX - 235, sigLineY);
      ctx.lineTo(rightCenterX + 235, sigLineY);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#1D3557';
      ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Justa van Slooten', leftCenterX, sigLineY + 56);
      ctx.fillText('Just de Mol van Otterloo', rightCenterX, sigLineY + 56);

      ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('TEAM LEADER', leftCenterX, sigLineY + 102);
      ctx.fillText('& COORDINATOR', leftCenterX, sigLineY + 138);

      ctx.fillText(
        'PRESIDENT OF BRIDGE THE',
        rightCenterX,
        sigLineY + 102,
      );
      ctx.fillText('GAP FOUNDATION', rightCenterX, sigLineY + 138);

      const safeFile = cleanName
        .replace(/[^a-zA-Z0-9\u0E80-\u0EFF]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = url;
      link.download = `BtG-Certificate-${safeFile || 'Volunteer'}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="certificate-modal-title"
    >
      <div className="my-auto w-full max-w-3xl rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden text-[#111111]">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 sm:px-5 py-3.5 bg-[#FCFCFA]">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#FB5A0A] shrink-0" />
            <div>
              <h2
                id="certificate-modal-title"
                className="text-sm font-bold text-[#111111]"
              >
                {copy.certificates.title}
              </h2>
              <p className="text-[11px] text-neutral-600 font-mono-tabular">
                {getCertificateTypeLabel(activeType, lang)} · {activePeriod} ·{' '}
                {lang === 'lo' ? 'ລະຫັດ' : 'ID'}: {summary.certificateId}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canDownloadOrPrint ? (
              <>
                <button
                  type="button"
                  onClick={handleDownloadCertificatePng}
                  disabled={downloading}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-60 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloading
                    ? lang === 'lo'
                      ? 'ກຳລັງກະກຽມ...'
                      : 'Preparing...'
                    : copy.certificates.downloadPngBtn}
                </button>
                <button
                  type="button"
                  onClick={handlePrintCertificate}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {copy.certificates.printPdfBtn}{' '}
                  {lang === 'lo' ? '(2 ໜ້າ)' : '(2 Pages)'}
                </button>
              </>
            ) : isVerified && !isProjectEnded ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-900">
                <Lock className="h-3.5 w-3.5" />
                {lang === 'lo'
                  ? `ຢືນຢັນແລ້ວ · ເປີດດາວໂຫຼດ ${effectiveReleaseStatus.releaseDateLabel}`
                  : `Verified · Releases End of Project (${effectiveReleaseStatus.releaseDateLabel})`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-900">
                <Lock className="h-3.5 w-3.5" />
                {copy.certificates.pendingVerifyLabel}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-200 hover:text-[#111111]"
              aria-label={
                lang === 'lo'
                  ? 'ປິດຕົວຢ່າງໃບຢັ້ງຢືນ'
                  : 'Close certificate preview'
              }
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Admin / Team Lead Verification & Certificate Type Controls */}
        {canVerify && onVerifyChange && (
          <div className="no-print border-b border-neutral-200 bg-[#FB5A0A]/5 px-4 sm:px-5 py-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                <ShieldCheck className="h-4 w-4 text-[#FB5A0A]" />
                <span>
                  {lang === 'lo'
                    ? 'ການອະນຸມັດໂດຍຜູ້ດູແລລະບົບ (Admin) ແລະ ປະເພດໃບຢັ້ງຢືນ'
                    : 'Admin End-of-Project Certificate Approval & Type'}
                </span>
              </div>
              {isVerified && summary.verifiedBy && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {lang === 'lo'
                    ? `ອະນຸມັດໂດຍ Admin: ${summary.verifiedBy}`
                    : `Approved by Admin: ${summary.verifiedBy}`}
                </span>
              )}
            </div>

            {/* Profile & Attendance Recheck Card + Link to Profile before Verify & Unlock */}
            <div className="rounded-xl border border-[#FB5A0A]/25 bg-white px-3.5 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                    <UserCheck className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {lang === 'lo'
                      ? 'ກວດສອບຂໍ້ມູນສ່ວນຕົວ ແລະ ການເຂົ້າຮ່ວມຮອບ'
                      : 'Profile & Shift Info Recheck'}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      resolvedProfile
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-neutral-100 text-neutral-700 border border-neutral-200'
                    }`}
                  >
                    {loadingProfile
                      ? lang === 'lo'
                        ? 'ກຳລັງກວດສອບຂໍ້ມູນ...'
                        : 'Checking Profile...'
                      : resolvedProfile
                        ? lang === 'lo'
                          ? 'ກົງກັບບັນຊີທີ່ລົງທະບຽນແລ້ວ'
                          : 'Registered Profile Matched'
                        : lang === 'lo'
                          ? 'ຂໍ້ມູນຈາກຕາຕະລາງຮອບອາສາ'
                          : 'Shift / Roster Record'}
                  </span>
                </div>

                {onGoToProfile && (
                  <button
                    type="button"
                    onClick={() => onGoToProfile(summary, resolvedProfile)}
                    className="min-h-[30px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#FB5A0A]/20 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3 w-3 text-[#FB5A0A]" />
                    {lang === 'lo'
                      ? isSelfSummary
                        ? 'ໄປທີ່ບັນຊີຂອງຂ້ອຍ (ແກ້ໄຂ / ກວດສອບ)'
                        : 'ໄປກວດສອບຂໍ້ມູນ ແລະ ຮອບອາສາ'
                      : isSelfSummary
                        ? 'Go to My Profile (Edit / Recheck)'
                        : 'Go to Profile & Shift Check'}
                  </button>
                )}
              </div>

              <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3 text-[11px]">
                <div>
                  <span className="text-neutral-600">
                    {lang === 'lo'
                      ? 'ຊື່ເຕັມສຳລັບໃບຢັ້ງຢືນ: '
                      : 'Certificate Full Name: '}
                  </span>
                  <span className="font-semibold text-[#111111]">
                    {resolvedProfile?.fullName || summary.fullName}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-600">
                    {lang === 'lo' ? 'ເບີໂທ / WhatsApp: ' : 'Phone / WhatsApp: '}
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    {resolvedProfile?.phone ||
                      (summary.phones && summary.phones.length > 0
                        ? summary.phones.join(', ')
                        : lang === 'lo'
                          ? 'ບໍ່ໄດ້ລະບຸ'
                          : 'Not listed')}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-600">
                    {lang === 'lo' ? 'ອີເມວ: ' : 'Email: '}
                  </span>
                  <span className="font-semibold text-[#111111]">
                    {resolvedProfile?.email ||
                      (summary.emails && summary.emails.length > 0
                        ? summary.emails.join(', ')
                        : lang === 'lo'
                          ? 'ບໍ່ໄດ້ລະບຸ'
                          : 'Not listed')}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-600">
                    {lang === 'lo' ? 'ບົດບາດ ແລະ ຮູບແບບ: ' : 'Role & Mode: '}
                  </span>
                  <span className="font-semibold text-[#111111]">
                    {resolvedProfile?.preferredRole
                      ? getRoleLabel(resolvedProfile.preferredRole, lang)
                      : summary.roles.length > 0
                        ? summary.roles
                            .map((r) => getRoleLabel(r, lang))
                            .join(', ')
                        : getRoleLabel('Volunteer', lang)}{' '}
                    ·{' '}
                    {resolvedProfile?.participationMode
                      ? getModeLabel(resolvedProfile.participationMode, lang)
                      : summary.participationTypes.length > 0
                        ? summary.participationTypes
                            .map((m) => getModeLabel(m, lang))
                            .join(', ')
                        : getModeLabel('onsite', lang)}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-600">
                    {lang === 'lo' ? 'ພາສາ: ' : 'Languages: '}
                  </span>
                  <span className="font-semibold text-[#111111]">
                    {getSpokenLangLabel(
                      resolvedProfile?.languages || summary.languages,
                      lang,
                    )}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-600">
                    {lang === 'lo' ? 'ຮອບທີ່ສຳເລັດ: ' : 'Completed Shifts: '}
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#111111]">
                    {summary.completedCount} / {summary.totalJoinedCount}
                    {summary.completedDates.length > 0
                      ? ` (${summary.completedDates.join(', ')})`
                      : ''}
                  </span>
                </div>
              </div>

              {resolvedProfile &&
                resolvedProfile.fullName.trim().toLowerCase() !==
                  summary.fullName.trim().toLowerCase() && (
                  <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
                    {lang === 'lo'
                      ? `ແຈ້ງເຕືອນ: ຊື່ເທິງໃບຢັ້ງຢືນ (${summary.fullName}) ຕ່າງຈາກຊື່ໃນບັນຊີ (${resolvedProfile.fullName}). ກະລຸນາກວດສອບຕົວສະກົດກ່ອນຢືນຢັນ.`
                      : `Notice: Certificate name (${summary.fullName}) differs from Profile name (${resolvedProfile.fullName}). Click "Go to Profile" to verify spelling before verifying.`}
                  </p>
                )}
            </div>

            {verifyError && (
              <p className="text-xs text-rose-700 font-medium">{verifyError}</p>
            )}

            <div className="grid gap-2 sm:grid-cols-12 items-end">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                  {lang === 'lo' ? 'ປະເພດໃບຢັ້ງຢືນ' : 'Certificate Type'}
                </label>
                <select
                  value={selectedType}
                  onChange={(e) =>
                    setSelectedType(e.target.value as CertificateType)
                  }
                  className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                >
                  <option value="volunteer">
                    {getCertificateTypeLabel('volunteer', lang)}
                  </option>
                  <option value="volunteer_leader">
                    {getCertificateTypeLabel('volunteer_leader', lang)}
                  </option>
                  <option value="fundraising">
                    {getCertificateTypeLabel('fundraising', lang)}
                  </option>
                  <option value="donation">
                    {getCertificateTypeLabel('donation', lang)}
                  </option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                  {lang === 'lo' ? 'ເດືອນ / ປີ (ພາສາອັງກິດ)' : 'Month / Year'}
                </label>
                <input
                  type="text"
                  value={periodInput}
                  onChange={(e) => setPeriodInput(e.target.value)}
                  placeholder="January 2027"
                  className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                  {lang === 'lo'
                    ? 'ໝາຍເຫດການເຂົ້າຮ່ວມ'
                    : 'Attendance / Verification Note'}
                </label>
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={
                    lang === 'lo'
                      ? 'ບໍ່ບັງຄັບ (ຕົວຢ່າງ: ເຂົ້າຮ່ວມ 2027-01-10)'
                      : 'Optional (e.g. Attended 2027-01-10)'
                  }
                  className="w-full min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 flex gap-1.5">
                {!isVerified ? (
                  <button
                    type="button"
                    disabled={savingVerify}
                    onClick={() => handleToggleVerify(true)}
                    className="w-full min-h-[36px] rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    {savingVerify
                      ? lang === 'lo'
                        ? 'ກຳລັງບັນທຶກ...'
                        : 'Saving...'
                      : isProjectEnded
                        ? lang === 'lo'
                          ? 'ອະນຸມັດ ແລະ ເປີດໃຊ້'
                          : 'Approve & Unlock'
                        : lang === 'lo'
                          ? 'ອະນຸມັດລ່ວງໜ້າ'
                          : 'Pre-Approve'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={savingVerify}
                      onClick={() => handleToggleVerify(true)}
                      className="flex-1 min-h-[36px] rounded-lg bg-[#111111] px-2.5 py-1 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-60 whitespace-nowrap"
                      title={
                        lang === 'lo'
                          ? 'ບັນທຶກປະເພດໃບຢັ້ງຢືນ ຫຼື ເດືອນ/ປີ'
                          : 'Save updated certificate type or period'
                      }
                    >
                      {lang === 'lo' ? 'ບັນທຶກ' : 'Save'}
                    </button>
                    <button
                      type="button"
                      disabled={savingVerify}
                      onClick={() => handleToggleVerify(false)}
                      className="min-h-[36px] rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 whitespace-nowrap"
                    >
                      {lang === 'lo' ? 'ຍົກເລີກ' : 'Revoke'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Page Switcher Bar */}
        {(isVerified || canVerify) && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-white px-4 sm:px-5 py-2.5 text-xs">
            <div className="inline-flex rounded-lg bg-neutral-100 p-1">
              <button
                type="button"
                onClick={() => setPreviewMode('page2')}
                className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                  previewMode === 'page2'
                    ? 'bg-white text-[#111111] shadow-xs ring-1 ring-neutral-200'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {lang === 'lo' ? 'ໜ້າ 2: ໃບຢັ້ງຢືນ' : 'Page 2: Certificate'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('page1')}
                className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                  previewMode === 'page1'
                    ? 'bg-white text-[#111111] shadow-xs ring-1 ring-neutral-200'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {lang === 'lo' ? 'ໜ້າ 1: ໜ້າປົກຂອບໃຈ' : 'Page 1: Thank You Cover'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('both')}
                className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                  previewMode === 'both'
                    ? 'bg-white text-[#111111] shadow-xs ring-1 ring-neutral-200'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {lang === 'lo' ? 'ທັງ 2 ໜ້າ' : 'Both Pages'}
              </button>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-neutral-600">
              <FileText className="h-3.5 w-3.5 text-[#FB5A0A]" />
              {canDownloadOrPrint
                ? lang === 'lo'
                  ? 'ພິມ / ບັນທຶກ PDF ຈະສົ່ງອອກໜ້າ 1 + ໜ້າ 2 ຂະໜາດ A4 ແນວຕັ້ງ'
                  : 'Print / Save PDF exports Page 1 + Page 2 in A4 Portrait'
                : isVerified
                  ? lang === 'lo'
                    ? `ຕົວຢ່າງທີ່ຢືນຢັນລ່ວງໜ້າ · ເປີດດາວໂຫຼດ ແລະ ພິມຫຼັງຈົບໂຄງການ (${effectiveReleaseStatus.releaseDateLabel})`
                    : `Pre-verified preview · Download & Print unlock at end of project (${effectiveReleaseStatus.releaseDateLabel})`
                  : lang === 'lo'
                    ? 'ຕົວຢ່າງເທົ່ານັ້ນ — ຕ້ອງລໍຖ້າການຢືນຢັນຈາກຜູ້ດູແລລະບົບ ແລະ ການປິດໂຄງການ'
                    : 'Preview only — requires Admin verification & end-of-project release'}
            </span>
          </div>
        )}

        {/* Certificate Content or Locked Verification Notice */}
        <div className="p-3 sm:p-6 bg-[#FCFCFA] max-h-[80vh] overflow-y-auto">
          {!canDownloadOrPrint && !canVerify ? (
            <div className="no-print rounded-xl bg-white border border-amber-200 p-8 text-center space-y-3">
              <Lock className="h-8 w-8 text-[#FB5A0A] mx-auto" />
              <h3 className="text-lg font-bold text-[#111111]">
                {summary.fullName}
              </h3>
              <p className="text-sm font-semibold text-amber-900">
                {isVerified && !isProjectEnded
                  ? lang === 'lo'
                    ? `ຢືນຢັນແລ້ວ · ໃບຢັ້ງຢືນຈະອອກໃຫ້ຫຼັງຈົບໂຄງການ (${effectiveReleaseStatus.releaseDateLabel})`
                    : `Attendance Verified · Releases at End of Project (${effectiveReleaseStatus.releaseDateLabel})`
                  : copy.certificates.pendingVerifyLabel}
              </p>
              <p className="text-xs text-neutral-700 max-w-md mx-auto">
                {lang === 'lo' ? (
                  <>
                    ບົດບາດ:{' '}
                    <span className="font-semibold text-[#111111]">
                      {summary.roles.length > 0
                        ? summary.roles
                            .map((r) => getRoleLabel(r, lang))
                            .join(', ')
                        : getRoleLabel('Volunteer', lang)}
                    </span>{' '}
                    · ພາສາ:{' '}
                    <span className="font-semibold text-[#111111]">
                      {getSpokenLangLabel(summary.languages, lang)}
                    </span>{' '}
                    · ຮອບອາສາທີ່ສຳເລັດ:{' '}
                    <span className="font-mono-tabular font-bold text-[#111111]">
                      {summary.completedCount}
                    </span>{' '}
                    (ລົງພື້ນທີ່ {summary.onsiteCompletedCount} · ອອນລາຍ{' '}
                    {summary.onlineCompletedCount}).
                  </>
                ) : (
                  <>
                    Role:{' '}
                    <span className="font-semibold text-[#111111]">
                      {summary.roles.join(', ') || 'Volunteer'}
                    </span>{' '}
                    · Languages:{' '}
                    <span className="font-semibold text-[#111111]">
                      {summary.languages}
                    </span>{' '}
                    · Completed shifts recorded:{' '}
                    <span className="font-mono-tabular font-bold text-[#111111]">
                      {summary.completedCount}
                    </span>{' '}
                    ({summary.onsiteCompletedCount} on-site ·{' '}
                    {summary.onlineCompletedCount} online).
                  </>
                )}
              </p>
              <p className="text-xs text-neutral-600 max-w-md mx-auto">
                {lang === 'lo'
                  ? `ນະໂຍບາຍໃບຢັ້ງຢືນ: 1 ຄົນຈະໄດ້ຮັບພຽງ 1 ໃບເທົ່ານັ້ນ. ອາສາສະໝັກຢືນຢັນສຳເລັດຮອບ → ຜູ້ນຳອາສາກວດສອບ → ຜູ້ດູແລລະບົບ (Admin) ອະນຸມັດ ແລະ ເປີດໃຫ້ດາວໂຫຼດ PNG / ພິມ PDF ຫຼັງຈົບໂຄງການ (${effectiveReleaseStatus.releaseDateLabel}).`
                  : `Certificate Policy: Strictly 1 official certificate per person. Volunteer confirms Completed → Volunteer Leader verifies shift → Admin approves End-of-Project Certificate. Official PNG download and PDF printing unlock on ${effectiveReleaseStatus.releaseDateLabel}.`}
              </p>
              {onGoToProfile && isSelfSummary && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onGoToProfile(summary, resolvedProfile)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-4 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#FB5A0A]/20"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {lang === 'lo'
                      ? 'ໄປທີ່ບັນຊີເພື່ອກວດສອບຊື່ ແລະ ຂໍ້ມູນສ່ວນຕົວ'
                      : 'Go to Profile to Recheck Name & Info'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className={`${
                canDownloadOrPrint ? 'print-certificate-stack' : 'no-print'
              } flex flex-col items-center gap-6`}
            >
              {/* PAGE 1: Official Thank You Cover */}
              <div
                className={`${
                  canDownloadOrPrint ? 'print-cert-page' : ''
                } relative w-full max-w-[640px] aspect-[1414/2000] bg-white shadow-lg overflow-hidden ${
                  previewMode === 'page2' ? 'hidden print:block' : 'block'
                }`}
              >
                <img
                  src={COVER_TEMPLATE_SRC}
                  alt="Bridge the Gap Laos Thank You Cover"
                  className="h-full w-full object-cover select-none"
                />
                {!canDownloadOrPrint && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/40">
                    <span className="rounded-xl border-2 border-[#FB5A0A] bg-white/95 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#111111] shadow-sm text-center">
                      {!isVerified
                        ? lang === 'lo'
                          ? 'ຕົວຢ່າງສຳລັບຜູ້ດູແລລະບົບ — ຍັງບໍ່ທັນຢືນຢັນ'
                          : 'Unverified Admin Preview — Print Locked'
                        : lang === 'lo'
                          ? `ຢືນຢັນລ່ວງໜ້າ · ເປີດໃຊ້ຫຼັງຈົບໂຄງການ (${effectiveReleaseStatus.releaseDateLabel})`
                          : `Pre-Verified Preview · Unlocks End of Project (${effectiveReleaseStatus.releaseDateLabel})`}
                    </span>
                  </div>
                )}
              </div>

              {/* PAGE 2: Official Certificate of Appreciation (English Only, Full Name Only) */}
              <div
                className={`${
                  canDownloadOrPrint ? 'print-cert-page' : ''
                } relative w-full max-w-[640px] aspect-[1414/2000] bg-white shadow-lg overflow-hidden select-none ${
                  previewMode === 'page1' ? 'hidden print:block' : 'block'
                }`}
              >
                <img
                  src={COVER_TEMPLATE_SRC}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                />

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bg-white"
                  style={{ top: '20.6%', bottom: '22.7%' }}
                />

                {!canDownloadOrPrint && (
                  <div className="pointer-events-none absolute top-4 right-4 z-20 rounded-lg border border-[#FB5A0A] bg-white/95 px-3 py-1 text-[11px] font-bold text-[#111111] shadow-xs">
                    {!isVerified
                      ? lang === 'lo'
                        ? 'ຕົວຢ່າງຜູ້ດູແລລະບົບ · ຍັງບໍ່ທັນຢືນຢັນ'
                        : 'ADMIN PREVIEW · NOT YET VERIFIED'
                      : lang === 'lo'
                        ? `ຢືນຢັນລ່ວງໜ້າ · ເປີດໃຫ້ດາວໂຫຼດ ${effectiveReleaseStatus.releaseDateLabel}`
                        : `PRE-VERIFIED · RELEASES ${effectiveReleaseStatus.releaseDateLabel.toUpperCase()}`}
                  </div>
                )}

                <div className="relative z-10 flex h-full w-full flex-col items-center text-center px-[10%]">
                  <div style={{ marginTop: '24.5%' }}>
                    <h3
                      className="font-cert-display font-bold uppercase text-[#E21836] leading-[1.02] tracking-[0.05em]"
                      style={{ fontSize: 'clamp(1.75rem, 5.2vw, 3.05rem)' }}
                    >
                      CERTIFICATE
                    </h3>
                    <p
                      className="font-cert-display font-bold uppercase text-[#E21836] tracking-[0.04em] mt-1"
                      style={{ fontSize: 'clamp(1.05rem, 3.1vw, 1.85rem)' }}
                    >
                      OF APPRECIATION
                    </p>
                  </div>

                  <p
                    className="mt-[3.4%] font-bold uppercase text-[#1D3557] tracking-[0.07em]"
                    style={{ fontSize: 'clamp(0.65rem, 1.5vw, 0.92rem)' }}
                  >
                    THIS CERTIFICATE IS PROUDLY PRESENTED TO:
                  </p>

                  <div className="mt-[4.8%] w-full flex items-center justify-center min-h-[10%]">
                    <p
                      className="font-cert-script text-[#1D3557] leading-none px-2 break-words"
                      style={{
                        fontSize:
                          summary.fullName.trim().length > 24
                            ? 'clamp(1.6rem, 4.4vw, 2.55rem)'
                            : 'clamp(2.1rem, 5.6vw, 3.3rem)',
                      }}
                    >
                      {summary.fullName.trim()}
                    </p>
                  </div>

                  <div className="mt-[2.8%] h-[2px] w-[92%] bg-[#DF1E26]" />

                  <p
                    className="mt-[4.2%] max-w-[94%] text-[#1D3557] leading-[1.58]"
                    style={{ fontSize: 'clamp(0.72rem, 1.65vw, 1.0rem)' }}
                  >
                    {citation.prefix}
                    <strong className="font-bold">{citation.brand}</strong>
                    {citation.suffix}
                  </p>

                  <div className="mt-auto mb-[16.5%] grid w-full grid-cols-2 gap-6 sm:gap-10 items-end">
                    <div className="flex flex-col items-center">
                      <svg
                        viewBox="0 0 265 95"
                        className="h-12 sm:h-16 w-auto text-slate-900 mb-1"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M22 18 C38 10, 44 14, 41 44 C39 68, 35 84, 24 82 C14 80, 14 52, 27 46 C36 42, 46 56, 52 56 C58 56, 61 44, 65 44 C68 44, 69 57, 74 57 C79 57, 83 41, 88 42 C92 43, 93 56, 98 56 C103 56, 107 25, 110 25 C112 25, 110 56, 116 56 C121 56, 125 43, 130 44 C135 45, 135 56, 142 56 C148 56, 152 42, 158 44 C163 46, 162 57, 168 56 C175 55, 182 24, 189 26 C194 28, 186 58, 194 57 C201 56, 206 44, 212 46 C217 48, 216 57, 224 56 C230 55, 234 44, 239 46 C243 48, 244 57, 248 55"
                          stroke="currentColor"
                          strokeWidth="3.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M100 35 L123 33"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                      </svg>
                      <div className="w-[88%] border-t-[1.5px] border-[#DF1E26] pt-2">
                        <p
                          className="font-bold text-[#1D3557]"
                          style={{ fontSize: 'clamp(0.72rem, 1.65vw, 0.98rem)' }}
                        >
                          Justa van Slooten
                        </p>
                        <p
                          className="mt-0.5 uppercase tracking-[0.03em] text-[#1D3557] leading-tight"
                          style={{ fontSize: 'clamp(0.54rem, 1.25vw, 0.76rem)' }}
                        >
                          TEAM LEADER
                          <br />
                          &amp; COORDINATOR
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-center">
                      <svg
                        viewBox="0 0 295 95"
                        className="h-12 sm:h-16 w-auto text-slate-900 mb-1"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M22 88 C85 55, 145 18, 156 14 C162 12, 132 34, 122 46 C108 62, 118, 66, 136, 56 C156, 44, 174, 26, 170, 22 C164, 18, 140, 40, 144, 52 C148, 62, 184, 38, 222, 18 L278 8 C244 24, 130 74, 78 84 C64 87, 74 70, 95 58 C114 48, 128 58, 112 72"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <div className="w-[96%] border-t-[1.5px] border-[#DF1E26] pt-2">
                        <p
                          className="font-bold text-[#1D3557]"
                          style={{ fontSize: 'clamp(0.72rem, 1.65vw, 0.98rem)' }}
                        >
                          Just de Mol van Otterloo
                        </p>
                        <p
                          className="mt-0.5 uppercase tracking-[0.03em] text-[#1D3557] leading-tight"
                          style={{ fontSize: 'clamp(0.54rem, 1.25vw, 0.76rem)' }}
                        >
                          PRESIDENT OF BRIDGE THE
                          <br />
                          GAP FOUNDATION
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
