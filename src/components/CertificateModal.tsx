import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Lock,
  MessageCircle,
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
  buildCertificateApprovedWhatsAppPayload,
  getCertificateTypeLabel,
  getModeLabel,
  getRoleLabel,
  getSpokenLangLabel,
  normalizeCertificateNameKey,
  ProjectCertificateReleaseStatus,
} from '../utils/shiftHelpers.ts';

import {
  CERT_ARTWORK_DEFAULT_PERIOD,
  CERT_CANVAS_HEIGHT,
  CERT_CANVAS_WIDTH,
  getCertificateCoverP1Url,
  getCertificateOverrideCitationText,
  getCertificatePageP2Url,
  hasCustomCertificatePeriodOverride,
  loadHtmlImage,
} from '../utils/certificateTemplates.ts';

interface CertificateModalProps {
  open: boolean;
  lang: UILanguage;
  summary: VolunteerCertificateSummary | null;
  currentUser?: VolunteerUser | null;
  canVerify?: boolean;
  canLeaderVerify?: boolean;
  projectReleaseStatus?: ProjectCertificateReleaseStatus;
  onVerifyChange?: (payload: {
    fullName: string;
    certificateType: CertificateType;
    periodLabel: string;
    verified: boolean;
    note?: string;
    source: 'shift' | 'manual';
  }) => Promise<void>;
  onLeaderVerifyChange?: (payload: {
    fullName: string;
    leaderVerified: boolean;
    note?: string;
    periodLabel?: string;
    certificateType?: CertificateType;
  }) => Promise<void>;
  onRequestEarlyCertificate?: (payload?: {
    note?: string;
    periodLabel?: string;
  }) => Promise<void>;
  onGoToProfile?: (
    summary: VolunteerCertificateSummary,
    matchedProfile: VolunteerUser | null,
  ) => void;
  onApprovedNotifyWhatsApp?: (target: {
    volunteerName: string;
    volunteerPhone?: string;
  }) => void;
  onClose: () => void;
}

type PreviewPageMode = 'both' | 'page1' | 'page2';

function drawOverrideCitationCanvas(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  certificateType: CertificateType,
  periodLabel: string,
) {
  const fullText = getCertificateOverrideCitationText(
    certificateType,
    periodLabel,
  );
  const words = fullText.split(/\s+/).filter(Boolean);

  ctx.font = '400 39px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#433A2E';

  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);

  const blockStartY =
    lines.length <= 2 ? startY + Math.round(lineHeight * 0.42) : startY;
  lines.forEach((line, idx) => {
    ctx.fillText(line, centerX, blockStartY + idx * lineHeight);
  });
}

interface CertificateCanvasPayload {
  fullName: string;
  certificateType: CertificateType;
  periodOverride?: string;
}

async function renderCertificateCanvases(
  input: CertificateCanvasPayload,
): Promise<{ page1: HTMLCanvasElement; page2: HTMLCanvasElement }> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const { fullName, certificateType, periodOverride } = input;
  const coverUrl = getCertificateCoverP1Url();
  const page2Url = getCertificatePageP2Url(certificateType);

  const [coverImg, page2Img] = await Promise.all([
    loadHtmlImage(coverUrl),
    loadHtmlImage(page2Url),
  ]);

  // Page 1: Official Thank You Cover (A4 landscape, clean artwork only)
  const page1 = document.createElement('canvas');
  page1.width = CERT_CANVAS_WIDTH;
  page1.height = CERT_CANVAS_HEIGHT;
  const ctx1 = page1.getContext('2d');
  if (ctx1) {
    ctx1.imageSmoothingEnabled = true;
    ctx1.imageSmoothingQuality = 'high';
    ctx1.fillStyle = '#FFFFFF';
    ctx1.fillRect(0, 0, page1.width, page1.height);
    if (coverImg) {
      ctx1.drawImage(coverImg, 0, 0, page1.width, page1.height);
    }
  }

  // Page 2: Official Certificate of Appreciation (A4 landscape matched by CertificateType)
  const page2 = document.createElement('canvas');
  page2.width = CERT_CANVAS_WIDTH;
  page2.height = CERT_CANVAS_HEIGHT;
  const ctx = page2.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, page2.width, page2.height);

    if (page2Img) {
      ctx.drawImage(page2Img, 0, 0, page2.width, page2.height);
    }

    // Dynamic Full Name centered cleanly over the gold script placeholder line
    const cleanName = fullName.trim();
    if (cleanName) {
      let scriptSize = 144;
      ctx.font = `400 ${scriptSize}px "Alex Brush", cursive`;
      while (ctx.measureText(cleanName).width > 1340 && scriptSize > 72) {
        scriptSize -= 4;
        ctx.font = `400 ${scriptSize}px "Alex Brush", cursive`;
      }
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#C69D42';
      ctx.shadowColor = 'rgba(115, 86, 28, 0.24)';
      ctx.shadowBlur = 3;
      ctx.shadowOffsetX = 1.5;
      ctx.shadowOffsetY = 2;
      ctx.fillText(cleanName, page2.width / 2, 640);
      ctx.restore();
    }

    // Optional Month/Year override: only replace the citation band when an explicit override is entered
    if (hasCustomCertificatePeriodOverride(periodOverride)) {
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(220, 746, page2.width - 440, 188);
      drawOverrideCitationCanvas(
        ctx,
        page2.width / 2,
        804,
        1420,
        54,
        certificateType,
        periodOverride!.trim(),
      );
      ctx.restore();
    }
  }

  return { page1, page2 };
}

async function triggerHiddenIframePrint(
  page1DataUrl: string,
  page2DataUrl: string,
  documentTitle: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const cleanup = () => {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    };

    try {
      const iframeDoc =
        iframe.contentDocument || iframe.contentWindow?.document;
      const iframeWin = iframe.contentWindow;
      if (!iframeDoc || !iframeWin) {
        cleanup();
        resolve(false);
        return;
      }

      iframeDoc.open();
      iframeDoc.write(
        '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:0}html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}.sheet{width:297mm;height:210mm;margin:0;padding:0;overflow:hidden;page-break-after:always;break-after:page}.sheet:last-child{page-break-after:auto;break-after:auto}.sheet img{display:block;width:100%;height:100%;object-fit:contain}</style></head><body></body></html>',
      );
      iframeDoc.close();
      iframeDoc.title = documentTitle;

      const pages = [page1DataUrl, page2DataUrl];
      const imgs: HTMLImageElement[] = [];

      pages.forEach((src, index) => {
        const sheet = iframeDoc.createElement('div');
        sheet.className = 'sheet';
        const img = iframeDoc.createElement('img');
        img.alt =
          index === 0 ? 'Thank You Cover' : 'Certificate of Appreciation';
        img.src = src;
        sheet.appendChild(img);
        iframeDoc.body.appendChild(sheet);
        imgs.push(img);
      });

      const waitForImages = Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((res) => {
              if (img.complete && img.naturalWidth > 0) {
                res();
                return;
              }
              img.onload = () => res();
              img.onerror = () => res();
            }),
        ),
      );

      waitForImages.then(() => {
        let beforePrintFired = false;
        const onBeforePrint = () => {
          beforePrintFired = true;
        };
        const onAfterPrint = () => {
          iframeWin.removeEventListener('beforeprint', onBeforePrint);
          iframeWin.removeEventListener('afterprint', onAfterPrint);
          cleanup();
        };

        iframeWin.addEventListener('beforeprint', onBeforePrint);
        iframeWin.addEventListener('afterprint', onAfterPrint);

        window.requestAnimationFrame(() => {
          const startedAt = Date.now();
          try {
            iframeWin.focus();
            iframeWin.print();
          } catch {
            cleanup();
            resolve(false);
            return;
          }
          const elapsed = Date.now() - startedAt;
          const opened = beforePrintFired || elapsed > 120;
          if (!opened) {
            iframeWin.removeEventListener('beforeprint', onBeforePrint);
            iframeWin.removeEventListener('afterprint', onAfterPrint);
            cleanup();
          }
          resolve(opened);
        });
      });
    } catch {
      cleanup();
      resolve(false);
    }
  });
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  open,
  lang,
  summary,
  currentUser,
  canVerify = false,
  canLeaderVerify = false,
  projectReleaseStatus,
  onVerifyChange,
  onLeaderVerifyChange,
  onRequestEarlyCertificate,
  onGoToProfile,
  onApprovedNotifyWhatsApp,
  onClose,
}) => {
  const copy = UI_COPY[lang];
  const isLo = lang === 'lo';
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [savingPdf, setSavingPdf] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const [savingVerify, setSavingVerify] = useState(false);
  const [savingLeaderVerify, setSavingLeaderVerify] = useState(false);
  const [submittingEarlyReq, setSubmittingEarlyReq] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<PreviewPageMode>('page2');
  const [selectedType, setSelectedType] =
    useState<CertificateType>('volunteer');
  const [periodInput, setPeriodInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [leaderNoteInput, setLeaderNoteInput] = useState('');
  const [earlyNoteInput, setEarlyNoteInput] = useState('');
  const [matchedProfile, setMatchedProfile] = useState<VolunteerUser | null>(
    null,
  );
  const [loadingProfile, setLoadingProfile] = useState(false);

  useEffect(() => {
    if (summary) {
      setSelectedType(summary.certificateType);
      // Keep periodInput empty by default so the pristine "January 2027" artwork text stays untouched
      // unless an explicit custom date override was saved or entered.
      const savedOverride =
        summary.verified &&
        hasCustomCertificatePeriodOverride(summary.periodLabel)
          ? summary.periodLabel.trim()
          : '';
      setPeriodInput(savedOverride);
      setNoteInput(summary.verificationNote || '');
      setLeaderNoteInput(summary.leaderVerificationNote || '');
      setEarlyNoteInput(summary.earlyRequestNote || '');
      setVerifyError(null);
      setVerifyFeedback(null);
      setExportError(null);
      setPrintNotice(null);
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

  const isSelfSummary = Boolean(
    currentUser &&
      (normalizeCertificateNameKey(currentUser.fullName) === summary.key ||
        (matchedProfile && matchedProfile.id === currentUser.id)),
  );
  const resolvedProfile =
    matchedProfile || (isSelfSummary ? currentUser ?? null : null);

  // Immediately unlocks Save PDF, Download PNG, and Print once Admin approves
  const isVerified = Boolean(summary.verified);
  const canDownloadOrPrint = isVerified;
  const activeType = canVerify ? selectedType : summary.certificateType;
  const savedPeriodOverride =
    isVerified && hasCustomCertificatePeriodOverride(summary.periodLabel)
      ? summary.periodLabel.trim()
      : '';
  const activePeriodOverride = canVerify
    ? periodInput.trim()
    : savedPeriodOverride;
  const hasPeriodOverride =
    hasCustomCertificatePeriodOverride(activePeriodOverride);
  const displayPeriod = hasPeriodOverride
    ? activePeriodOverride
    : CERT_ARTWORK_DEFAULT_PERIOD;
  const coverP1Url = getCertificateCoverP1Url();
  const pageP2Url = getCertificatePageP2Url(activeType);

  const safeFileName =
    summary.fullName
      .trim()
      .replace(/[^a-zA-Z0-9\u0E80-\u0EFF]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Volunteer';

  const handleToggleVerify = async (verified: boolean) => {
    if (!onVerifyChange || !canVerify) return;
    setSavingVerify(true);
    setVerifyError(null);
    setVerifyFeedback(null);
    try {
      const wasVerifiedBefore = isVerified;
      await onVerifyChange({
        fullName: summary.fullName,
        certificateType: selectedType,
        periodLabel: periodInput.trim() || CERT_ARTWORK_DEFAULT_PERIOD,
        verified,
        note: noteInput.trim() || undefined,
        source: summary.source,
      });
      setVerifyFeedback(
        verified
          ? isLo
            ? 'ອະນຸມັດແລ້ວ — ຜູ້ໃຊ້ສາມາດບັນທຶກ PDF ແລະ ພິມໃບຢັ້ງຢືນໄດ້ທັນທີ.'
            : 'Approved — Save PDF and Print are now unlocked for this user.'
          : isLo
            ? 'ຍົກເລີກການອະນຸມັດແລ້ວ.'
            : 'Approval revoked.',
      );
      if (verified && !wasVerifiedBefore) {
        onApprovedNotifyWhatsApp?.({
          volunteerName: summary.fullName,
          volunteerPhone: resolvedProfile?.phone || summary.phones?.[0],
        });
      }
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດບັນທຶກການຢືນຢັນໄດ້.'
            : 'Failed to update verification.',
      );
    } finally {
      setSavingVerify(false);
    }
  };

  const handleToggleLeaderVerify = async (leaderVerified: boolean) => {
    if (!onLeaderVerifyChange || (!canLeaderVerify && !canVerify)) return;
    setSavingLeaderVerify(true);
    setVerifyError(null);
    setVerifyFeedback(null);
    try {
      await onLeaderVerifyChange({
        fullName: summary.fullName,
        leaderVerified,
        note: leaderNoteInput.trim() || undefined,
        periodLabel: displayPeriod,
        certificateType: summary.certificateType,
      });
      setVerifyFeedback(
        leaderVerified
          ? isLo
            ? 'ຂັ້ນຕອນທີ 1 ສຳເລັດ: ກວດສອບຂໍ້ມູນ ແລະ ການເຂົ້າຮ່ວມແລ້ວ — ພ້ອມສົ່ງຕໍ່ໃຫ້ Admin ອະນຸມັດ.'
            : 'Step 1 complete: Volunteer record & attendance verified — ready for Admin final approval.'
          : isLo
            ? 'ຍົກເລີກການຢືນຢັນຂັ້ນຕອນທີ 1 ແລ້ວ.'
            : 'Step 1 leader verification cleared.',
      );
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດຢືນຢັນຂໍ້ມູນໄດ້.'
            : 'Failed to verify volunteer record.',
      );
    } finally {
      setSavingLeaderVerify(false);
    }
  };

  const handleSubmitEarlyRequest = async () => {
    if (!onRequestEarlyCertificate || !isSelfSummary) return;
    setSubmittingEarlyReq(true);
    setVerifyError(null);
    setVerifyFeedback(null);
    try {
      await onRequestEarlyCertificate({
        note: earlyNoteInput.trim() || undefined,
        periodLabel: displayPeriod,
      });
      setVerifyFeedback(
        isLo
          ? 'ສົ່ງຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າແລ້ວ — ລະບົບໄດ້ແຈ້ງຜູ້ນຳອາສາ ແລະ Admin ແລ້ວ.'
          : 'Early certificate request submitted — Volunteer Leader and Admin have been notified.',
      );
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດສົ່ງຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າໄດ້.'
            : 'Failed to submit early certificate request.',
      );
    } finally {
      setSubmittingEarlyReq(false);
    }
  };

  const buildCertificatePdfDocument = async (
    page1Data: string,
    page2Data: string,
    autoPrint = false,
  ) => {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    pdf.addImage(page1Data, 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
    pdf.addPage('a4', 'landscape');
    pdf.addImage(page2Data, 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
    if (autoPrint) {
      pdf.autoPrint();
    }
    return pdf;
  };

  const buildCurrentCanvasInput = (): CertificateCanvasPayload => ({
    fullName: summary.fullName,
    certificateType: activeType,
    periodOverride: hasPeriodOverride ? activePeriodOverride : undefined,
  });

  const handleSaveCertificatePdf = async () => {
    if (!canDownloadOrPrint || savingPdf) return;
    setSavingPdf(true);
    setExportError(null);
    setPrintNotice(null);

    try {
      const { page1, page2 } = await renderCertificateCanvases(
        buildCurrentCanvasInput(),
      );
      const page1Data = page1.toDataURL('image/jpeg', 0.96);
      const page2Data = page2.toDataURL('image/jpeg', 0.96);
      const pdf = await buildCertificatePdfDocument(page1Data, page2Data, false);
      const fileName = `BtG-Certificate-${safeFileName}.pdf`;
      pdf.save(fileName);
    } catch {
      setExportError(
        isLo
          ? 'ບໍ່ສາມາດບັນທຶກໄຟລ໌ PDF ໄດ້.'
          : 'Could not save the certificate PDF.',
      );
    } finally {
      setSavingPdf(false);
    }
  };

  const handlePrintCertificate = async () => {
    if (!canDownloadOrPrint || printing) return;
    setPrinting(true);
    setExportError(null);
    setPrintNotice(null);

    try {
      const { page1, page2 } = await renderCertificateCanvases(
        buildCurrentCanvasInput(),
      );
      const page1Data = page1.toDataURL('image/jpeg', 0.95);
      const page2Data = page2.toDataURL('image/jpeg', 0.96);

      // 1. Primary path: clean 2-page A4 hidden print iframe (avoids modal/scroll clipping)
      const iframePrinted = await triggerHiddenIframePrint(
        page1Data,
        page2Data,
        `Bridge the Gap Certificate - ${summary.fullName.trim()}`,
      );
      if (iframePrinted) {
        return;
      }

      // 2. Secondary path: direct window.print() if browser blocked child iframe print
      let windowPrintFired = false;
      const onWinBeforePrint = () => {
        windowPrintFired = true;
      };
      window.addEventListener('beforeprint', onWinBeforePrint);
      document.body.removeAttribute('data-print-target');
      const startedAt = Date.now();
      try {
        window.print();
      } catch {
        // Fall through to print-ready PDF fallback
      } finally {
        window.removeEventListener('beforeprint', onWinBeforePrint);
      }

      if (windowPrintFired || Date.now() - startedAt > 120) {
        return;
      }

      // 3. Sandboxed iframe fallback: download a print-ready 2-page A4 PDF with autoPrint
      const pdf = await buildCertificatePdfDocument(page1Data, page2Data, true);
      const printFileName = `BtG-Certificate-${safeFileName}.pdf`;
      pdf.save(printFileName);
      setPrintNotice(
        isLo
          ? `ດາວໂຫຼດໄຟລ໌ PDF 2 ໜ້າ A4 (${printFileName}) ແລ້ວ — ເປີດໄຟລ໌ເພື່ອພິມ ຫຼື ບັນທຶກໄດ້ທັນທີ.`
          : `Downloaded print-ready 2-page A4 PDF (${printFileName}) — open the file to print or keep your copy.`,
      );
    } catch {
      setExportError(
        isLo
          ? 'ບໍ່ສາມາດກະກຽມໜ້າພິມ / PDF ໄດ້.'
          : 'Could not prepare the certificate for Print/PDF.',
      );
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadCertificatePng = async () => {
    if (!canDownloadOrPrint || downloadingPng) return;
    setDownloadingPng(true);
    setExportError(null);
    try {
      const { page2 } = await renderCertificateCanvases(
        buildCurrentCanvasInput(),
      );
      const fileName = `BtG-Certificate-${safeFileName}.png`;
      await new Promise<void>((resolve) => {
        page2.toBlob((blob) => {
          if (blob) {
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
          } else {
            const url = page2.toDataURL('image/png');
            const link = document.createElement('a');
            link.href = url;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
          }
          resolve();
        }, 'image/png');
      });
    } catch {
      setExportError(
        isLo
          ? 'ບໍ່ສາມາດດາວໂຫຼດຮູບ PNG ໄດ້.'
          : 'Could not download the PNG image.',
      );
    } finally {
      setDownloadingPng(false);
    }
  };

  const cleanDisplayName = summary.fullName.trim();
  const scriptFontSizeCqw =
    cleanDisplayName.length > 34
      ? '4.4cqw'
      : cleanDisplayName.length > 26
        ? '5.4cqw'
        : cleanDisplayName.length > 18
          ? '6.4cqw'
          : '7.2cqw';

  const hasShiftRecord =
    summary.completedCount >= 1 ||
    (summary.pendingLeaderVerifyCount || 0) >= 1 ||
    summary.totalJoinedCount >= 1;
  const hasLeaderVerification = Boolean(summary.leaderVerified || isVerified);
  const canSubmitEarlyRequest = Boolean(
    isSelfSummary &&
      onRequestEarlyCertificate &&
      !isVerified &&
      !summary.earlyRequest &&
      summary.remainingScheduledCount === 0 &&
      (summary.completedCount >= 1 ||
        (summary.pendingLeaderVerifyCount || 0) >= 1),
  );
  const approvedSnapshotCount =
    isVerified && typeof summary.approvedCompletedCount === 'number'
      ? summary.approvedCompletedCount
      : null;
  const hasExtraShiftsAfterApproval =
    approvedSnapshotCount !== null &&
    summary.completedCount > approvedSnapshotCount;
  const approvalStatusBadgeText = isVerified
    ? isLo
      ? 'Admin ອະນຸມັດແລ້ວ'
      : 'Admin Approved'
    : hasLeaderVerification
      ? isLo
        ? 'ຜູ້ນຳກວດແລ້ວ · ລໍຖ້າ Admin ອະນຸມັດ'
        : 'Leader Verified · Pending Admin Approval'
      : summary.earlyRequest
        ? isLo
          ? 'ຄຳຂໍລ່ວງໜ້າ · ລໍຖ້າກວດສອບ'
          : 'Early Request · Pending Verification'
        : isLo
          ? 'ຕົວຢ່າງເທົ່ານັ້ນ · ລໍຖ້າອະນຸມັດ'
          : 'Preview Only · Pending Approval';

  return (
    <div
      className="certificate-modal-overlay fixed inset-0 z-50 flex items-start justify-center bg-black/65 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
      role="dialog"
      aria-modal="true"
      aria-labelledby="certificate-modal-title"
    >
      <div className="certificate-modal-dialog my-auto w-full max-w-5xl rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden text-[#111111] print:my-0 print:max-w-none print:rounded-none print:border-0 print:shadow-none print:overflow-visible">
        {/* 1. Modal Header & Document Export Toolbar */}
        <div className="no-print relative flex flex-wrap items-center justify-between gap-4 border-b border-[#E04D05] px-5 sm:px-6 pr-14 sm:pr-16 py-4 bg-[#FB5A0A] text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white ring-1 ring-white/25">
              <Award className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="certificate-modal-title"
                className="text-base font-bold text-white truncate"
              >
                {copy.certificates.title}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/85">
                <span className="font-semibold text-white">
                  {getCertificateTypeLabel(activeType, lang)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{displayPeriod}</span>
              </div>
            </div>
          </div>

          {!canDownloadOrPrint && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/30 bg-white/15 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap">
                <Lock className="h-3.5 w-3.5 text-white shrink-0" />
                {approvalStatusBadgeText}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-white/90 transition-colors hover:bg-white/20 hover:text-white"
            aria-label={
              isLo ? 'ປິດຕົວຢ່າງໃບຢັ້ງຢືນ' : 'Close certificate preview'
            }
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 2. Admin Approval & Certificate Details Panel */}
        {canVerify && onVerifyChange && (
          <div className="no-print border-b border-neutral-200 bg-[#FCFCFA] px-5 sm:px-6 py-4 space-y-4">
            {/* Band A: Header & Profile Recheck Link */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                  <ShieldCheck className="h-4 w-4 text-[#FB5A0A]" />
                  <span>
                    {isLo
                      ? 'ຂັ້ນຕອນທີ 2: ການອະນຸມັດໂດຍຜູ້ດູແລລະບົບ (Admin)'
                      : 'Step 2: Admin Final Certificate Approval'}
                  </span>
                </div>
                <span className="text-neutral-300" aria-hidden="true">
                  |
                </span>
                {isVerified ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isLo
                      ? `ອະນຸມັດແລ້ວ${summary.verifiedBy ? ` ໂດຍ ${summary.verifiedBy}` : ''} · ພ້ອມບັນທຶກ PDF ແລະ ພິມ`
                      : `Approved${summary.verifiedBy ? ` by ${summary.verifiedBy}` : ''} · PDF & Print Unlocked`}
                  </span>
                ) : hasLeaderVerification ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isLo
                      ? `ຂັ້ນຕອນທີ 1 ກວດສອບແລ້ວ${summary.leaderVerifiedBy ? ` ໂດຍ ${summary.leaderVerifiedBy}` : ''} · ລໍຖ້າ Admin ອະນຸມັດ`
                      : `Step 1 Verified${summary.leaderVerifiedBy ? ` by ${summary.leaderVerifiedBy}` : ''} · Ready for Admin Approval`}
                  </span>
                ) : summary.hasUnassignedLeaderShift ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {isLo
                      ? 'ບໍ່ມີຜູ້ນຳອາສາປະຈຳຮອບ — Admin ສາມາດກວດສອບ ແລະ ອະນຸມັດໂດຍກົງໄດ້'
                      : 'No Volunteer Leader assigned — Admin may verify & approve directly'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                    <Lock className="h-3.5 w-3.5" />
                    {isLo
                      ? 'ຍັງບໍ່ທັນອະນຸມັດ — ຜູ້ໃຊ້ເບິ່ງໄດ້ແຕ່ຕົວຢ່າງ (ລັອກ PDF / ພິມ)'
                      : 'Preview only for volunteer — Save, Download & Print locked until Admin approves'}
                  </span>
                )}
              </div>

              {onGoToProfile && (
                <button
                  type="button"
                  onClick={() => onGoToProfile(summary, resolvedProfile)}
                  className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] transition-colors hover:border-[#FB5A0A] hover:text-[#FB5A0A] whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#FB5A0A]" />
                  {isLo
                    ? isSelfSummary
                      ? 'ໄປທີ່ບັນຊີຂອງຂ້ອຍ'
                      : 'ກວດສອບຂໍ້ມູນ ແລະ ຮອບອາສາ'
                    : isSelfSummary
                      ? 'My Profile'
                      : 'View Profile & Shifts'}
                </button>
              )}
            </div>

            {summary.earlyRequest && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>
                    {isLo ? 'ຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າ (Early Request):' : 'Early Certificate Request:'}
                  </strong>{' '}
                  {isLo
                    ? `ຍື່ນຄຳຂໍແລ້ວ (ບໍ່ມີຮອບທີ່ຈອງໄວ້ເຫຼືອ)${summary.earlyRequestNote ? ` · "${summary.earlyRequestNote}"` : ''}. ໃບຢັ້ງຢືນຈະນັບສະເພາະຮອບທີ່ກວດສອບ ແລະ ອະນຸມັດໃນເວລາອະນຸມັດເທົ່ານັ້ນ.`
                    : `Submitted with 0 remaining scheduled shifts${summary.earlyRequestNote ? ` · "${summary.earlyRequestNote}"` : ''}. Certificate counts only shifts verified & approved at approval time.`}
                </span>
              </div>
            )}

            {/* Band B: Clean Hairline-Divided Volunteer Record Summary */}
            <div className="border-t border-neutral-200/80 pt-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-700">
                  <UserCheck className="h-3.5 w-3.5 text-[#FB5A0A]" />
                  {isLo
                    ? 'ຂໍ້ມູນຜູ້ຮັບໃບຢັ້ງຢືນ'
                    : 'Recipient Record'}
                </span>
                <span>
                  {loadingProfile
                    ? isLo
                      ? 'ກຳລັງກວດສອບບັນຊີ...'
                      : 'Checking account...'
                    : resolvedProfile
                      ? isLo
                        ? 'ກົງກັບບັນຊີທີ່ລົງທະບຽນແລ້ວ'
                        : 'Matched registered account'
                      : isLo
                        ? 'ຂໍ້ມູນຈາກຕາຕະລາງຮອບອາສາ'
                        : 'From shift roster record'}
                </span>
              </div>

              <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                <div>
                  <dt className="text-[11px] text-neutral-500">
                    {isLo
                      ? 'ຊື່ເຕັມເທິງໃບຢັ້ງຢືນ'
                      : 'Certificate Full Name'}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#111111]">
                    {resolvedProfile?.fullName || summary.fullName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-neutral-500">
                    {isLo ? 'ເບີໂທ / WhatsApp' : 'Phone / WhatsApp'}
                  </dt>
                  <dd className="mt-0.5 font-mono-tabular font-semibold text-[#111111]">
                    {resolvedProfile?.phone ||
                      (summary.phones && summary.phones.length > 0
                        ? summary.phones.join(', ')
                        : isLo
                          ? 'ບໍ່ໄດ້ລະບຸ'
                          : 'Not listed')}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-neutral-500">
                    {isLo ? 'ອີເມວ' : 'Email'}
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#111111] truncate">
                    {resolvedProfile?.email ||
                      (summary.emails && summary.emails.length > 0
                        ? summary.emails.join(', ')
                        : isLo
                          ? 'ບໍ່ໄດ້ລະບຸ'
                          : 'Not listed')}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-neutral-500">
                    {isLo ? 'ບົດບາດ ແລະ ຮູບແບບ' : 'Role & Mode'}
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#111111]">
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
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-neutral-500">
                    {isLo ? 'ພາສາ' : 'Languages'}
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#111111]">
                    {getSpokenLangLabel(
                      resolvedProfile?.languages || summary.languages,
                      lang,
                    )}
                  </dd>
                </div>
              </dl>

              {resolvedProfile &&
                resolvedProfile.fullName.trim().toLowerCase() !==
                  summary.fullName.trim().toLowerCase() && (
                  <p className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    {isLo
                      ? `ແຈ້ງເຕືອນ: ຊື່ເທິງໃບຢັ້ງຢືນ (${summary.fullName}) ຕ່າງຈາກຊື່ໃນບັນຊີ (${resolvedProfile.fullName}). ກະລຸນາກວດສອບຕົວສະກົດກ່ອນອະນຸມັດ.`
                      : `Notice: Certificate name (${summary.fullName}) differs from Profile name (${resolvedProfile.fullName}). Recheck spelling before approving.`}
                  </p>
                )}
            </div>

            {/* Band C: Certificate Configuration & Approval Actions */}
            <div className="border-t border-neutral-200/80 pt-3.5 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                    {isLo ? 'ປະເພດໃບຢັ້ງຢືນ' : 'Certificate Type'}
                  </label>
                  <select
                    value={selectedType}
                    onChange={(e) =>
                      setSelectedType(e.target.value as CertificateType)
                    }
                    className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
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

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                    {isLo
                      ? 'ເດືອນ / ປີ (ປ່ຽນແທນຄ່າເລີ່ມຕົ້ນ - ບໍ່ບັງຄັບ)'
                      : 'Month / Year (Optional Override)'}
                  </label>
                  <input
                    type="text"
                    value={periodInput}
                    onChange={(e) => setPeriodInput(e.target.value)}
                    placeholder="January 2027 (Artwork default)"
                    className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                    {isLo
                      ? 'ໝາຍເຫດການຢືນຢັນ'
                      : 'Attendance / Verification Note'}
                  </label>
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder={
                      isLo
                        ? 'ບໍ່ບັງຄັບ (ຕົວຢ່າງ: ເຂົ້າຮ່ວມ 2027-01-10)'
                        : 'Optional (e.g. Attended 2027-01-10)'
                    }
                    className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                <div className="min-w-0 text-xs">
                  {verifyError ? (
                    <p className="font-medium text-rose-700">{verifyError}</p>
                  ) : verifyFeedback ? (
                    <p className="font-medium text-emerald-700">
                      {verifyFeedback}
                    </p>
                  ) : (
                    <p className="text-neutral-500">
                      {isVerified
                        ? isLo
                          ? 'ຜູ້ຮັບສາມາດບັນທຶກ PDF, ດາວໂຫຼດ PNG ແລະ ພິມໃບຢັ້ງຢືນທັງ 2 ໜ້າໄດ້ແລ້ວ.'
                          : 'Recipient can now Save PDF, Download PNG, and Print both pages.'
                        : isLo
                          ? 'ເມື່ອ Admin ອະນຸມັດແລ້ວ ຜູ້ຮັບຈະສາມາດບັນທຶກ PDF ແລະ ພິມໃບຢັ້ງຢືນໄດ້ທັນທີ.'
                          : 'Admin approval freezes the verified shift snapshot and unlocks Save PDF, Download PNG, and Print.'}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isVerified ? (
                    <button
                      type="button"
                      disabled={savingVerify}
                      onClick={() => handleToggleVerify(true)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {savingVerify
                        ? isLo
                          ? 'ກຳລັງບັນທຶກ...'
                          : 'Approving...'
                        : summary.hasUnassignedLeaderShift && !hasLeaderVerification
                          ? isLo
                            ? 'ຢືນຢັນ & ອະນຸມັດໂດຍກົງ (Admin)'
                            : 'Verify & Approve Directly (Admin)'
                          : isLo
                            ? 'ອະນຸມັດ ແລະ ເປີດໃຫ້ບັນທຶກ PDF / ພິມ'
                            : 'Approve & Unlock PDF / Print'}
                    </button>
                  ) : (
                    <>
                      <a
                        href={
                          buildCertificateApprovedWhatsAppPayload({
                            volunteerName: summary.fullName,
                            volunteerPhone:
                              resolvedProfile?.phone || summary.phones?.[0],
                            adminName: currentUser?.fullName,
                            adminPhone: currentUser?.phone,
                          }).whatsappUrl
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        {isLo ? 'ສົ່ງ WhatsApp' : 'Send WhatsApp'}
                      </a>
                      <button
                        type="button"
                        disabled={savingVerify}
                        onClick={() => handleToggleVerify(true)}
                        className="min-h-[38px] rounded-lg bg-[#111111] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-neutral-800 disabled:opacity-60 whitespace-nowrap"
                      >
                        {savingVerify
                          ? isLo
                            ? 'ກຳລັງບັນທຶກ...'
                            : 'Saving...'
                          : isLo
                            ? 'ບັນທຶກການແກ້ໄຂ'
                            : 'Save Details'}
                      </button>
                      <button
                        type="button"
                        disabled={savingVerify}
                        onClick={() => handleToggleVerify(false)}
                        className="min-h-[38px] rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-60 whitespace-nowrap"
                      >
                        {isLo ? 'ຍົກເລີກການອະນຸມັດ' : 'Revoke Approval'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2B. Volunteer Leader Step 1 Record Verification Panel */}
        {!canVerify && canLeaderVerify && onLeaderVerifyChange && (
          <div className="no-print border-b border-neutral-200 bg-[#FCFCFA] px-5 sm:px-6 py-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                  <UserCheck className="h-4 w-4 text-[#FB5A0A]" />
                  <span>
                    {isLo
                      ? 'ຂັ້ນຕອນທີ 1: ຜູ້ນຳອາສາກວດສອບຂໍ້ມູນ ແລະ ການເຂົ້າຮ່ວມ'
                      : 'Step 1: Volunteer Leader Record Verification'}
                  </span>
                </div>
                <span className="text-neutral-300" aria-hidden="true">
                  |
                </span>
                {isVerified ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isLo ? 'Admin ອະນຸມັດແລ້ວ' : 'Approved by Admin'}
                  </span>
                ) : summary.leaderVerified ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isLo
                      ? `ຢືນຢັນຂັ້ນຕອນທີ 1 ແລ້ວ${summary.leaderVerifiedBy ? ` ໂດຍ ${summary.leaderVerifiedBy}` : ''} · ລໍຖ້າ Admin ອະນຸມັດ`
                      : `Verified${summary.leaderVerifiedBy ? ` by ${summary.leaderVerifiedBy}` : ''} · Pending Admin Final Approval`}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-amber-800">
                    {isLo
                      ? 'ລໍຖ້າຜູ້ນຳອາສາກວດສອບກ່ອນສົ່ງໃຫ້ Admin'
                      : 'Pending Volunteer Leader check before Admin approval'}
                  </span>
                )}
              </div>
            </div>

            {!isVerified && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <input
                  type="text"
                  value={leaderNoteInput}
                  onChange={(e) => setLeaderNoteInput(e.target.value)}
                  placeholder={
                    isLo
                      ? 'ໝາຍເຫດການກວດສອບຂອງຜູ້ນຳອາສາ (ບໍ່ບັງຄັບ)...'
                      : 'Leader verification note (optional)...'
                  }
                  className="flex-1 min-w-[220px] min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
                <div className="flex items-center gap-2 shrink-0">
                  {!summary.leaderVerified ? (
                    <button
                      type="button"
                      disabled={savingLeaderVerify}
                      onClick={() => handleToggleLeaderVerify(true)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#E04D05] disabled:opacity-60 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {savingLeaderVerify
                        ? isLo
                          ? 'ກຳລັງຢືນຢັນ...'
                          : 'Verifying...'
                        : isLo
                          ? 'ຢືນຢັນຂໍ້ມູນອາສາ (ຂັ້ນຕອນທີ 1)'
                          : 'Verify Record (Step 1)'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={savingLeaderVerify}
                      onClick={() => handleToggleLeaderVerify(false)}
                      className="min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 transition-colors hover:bg-neutral-100 disabled:opacity-60 whitespace-nowrap"
                    >
                      {isLo ? 'ຍົກເລີກການຢືນຢັນຂັ້ນຕອນທີ 1' : 'Undo Step 1 Verify'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {verifyError && (
              <p className="text-xs font-medium text-rose-700">{verifyError}</p>
            )}
            {verifyFeedback && (
              <p className="text-xs font-medium text-emerald-700">
                {verifyFeedback}
              </p>
            )}
          </div>
        )}

        {/* 3. Document Page Switcher & Print Spec Bar (Always visible so volunteers can preview both pages) */}
        <div className="no-print flex flex-col gap-3 border-b border-neutral-200 bg-white px-4 sm:px-6 py-3 text-xs md:flex-row md:items-center md:justify-between md:gap-4">
          {/* Page Switcher Segmented Control */}
          <div
            className="grid grid-cols-3 w-full md:inline-flex md:w-auto items-center rounded-lg bg-neutral-100 p-1 gap-0.5"
            role="tablist"
            aria-label={isLo ? 'ເລືອກໜ້າຕົວຢ່າງ' : 'Certificate page view'}
          >
            <button
              type="button"
              role="tab"
              aria-selected={previewMode === 'page2'}
              onClick={() => setPreviewMode('page2')}
              className={`min-h-[36px] md:min-h-[32px] rounded-md px-2 sm:px-3 py-1.5 text-center font-semibold transition-colors whitespace-nowrap truncate ${
                previewMode === 'page2'
                  ? 'bg-[#FB5A0A] text-white shadow-xs'
                  : 'text-neutral-600 hover:text-[#111111]'
              }`}
            >
              <span className="sm:hidden">
                {isLo ? 'ໜ້າ 2 · ໃບຢັ້ງຢືນ' : 'Page 2'}
              </span>
              <span className="hidden sm:inline">
                {isLo ? 'ໜ້າ 2: ໃບຢັ້ງຢືນ' : 'Certificate (P2)'}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={previewMode === 'page1'}
              onClick={() => setPreviewMode('page1')}
              className={`min-h-[36px] md:min-h-[32px] rounded-md px-2 sm:px-3 py-1.5 text-center font-semibold transition-colors whitespace-nowrap truncate ${
                previewMode === 'page1'
                  ? 'bg-[#FB5A0A] text-white shadow-xs'
                  : 'text-neutral-600 hover:text-[#111111]'
              }`}
            >
              <span className="sm:hidden">
                {isLo ? 'ໜ້າ 1 · ໜ້າປົກ' : 'Page 1'}
              </span>
              <span className="hidden sm:inline">
                {isLo ? 'ໜ້າ 1: ໜ້າປົກ' : 'Cover (P1)'}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={previewMode === 'both'}
              onClick={() => setPreviewMode('both')}
              className={`min-h-[36px] md:min-h-[32px] rounded-md px-2 sm:px-3 py-1.5 text-center font-semibold transition-colors whitespace-nowrap truncate ${
                previewMode === 'both'
                  ? 'bg-[#FB5A0A] text-white shadow-xs'
                  : 'text-neutral-600 hover:text-[#111111]'
              }`}
            >
              {isLo ? 'ທັງ 2 ໜ້າ' : 'Both Pages'}
            </button>
          </div>

          {/* Print Spec & Export Actions (Locked until Admin approves) */}
          <div className="flex flex-col gap-2.5 border-t border-neutral-100 pt-2.5 sm:flex-row sm:items-center sm:justify-between md:border-t-0 md:pt-0 md:justify-end md:gap-3 shrink-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-500">
              {canDownloadOrPrint ? (
                <FileText className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
              )}
              <span className="truncate">
                {canDownloadOrPrint
                  ? isLo
                    ? 'A4 ແນວນອນ · 2 ໜ້າ'
                    : 'A4 Landscape · 2 Pages'
                  : isLo
                    ? 'ຕົວຢ່າງເພື່ອກວດສອບ · ລັອກບັນທຶກ/ດາວໂຫຼດ/ພິມ ຈົນກວ່າ Admin ອະນຸມັດ'
                    : 'Preview to verify details · Save, Download & Print locked until Admin approval'}
              </span>
            </div>

            {canDownloadOrPrint ? (
              <>
                <span
                  className="hidden md:block h-4 w-px bg-neutral-200 shrink-0"
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={handleSaveCertificatePdf}
                    disabled={savingPdf || printing}
                    className="min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#E04D05] disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0" />
                    {savingPdf
                      ? isLo
                        ? 'ກຳລັງບັນທຶກ...'
                        : 'Saving PDF...'
                      : isLo
                        ? 'ບັນທຶກ PDF'
                        : 'Save PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCertificatePng}
                    disabled={downloadingPng}
                    className="min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-[#FCFCFA] px-3 py-1.5 text-xs font-semibold text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-[#111111] disabled:opacity-60 whitespace-nowrap shrink-0"
                    title={copy.certificates.downloadPngBtn}
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    {downloadingPng
                      ? isLo
                        ? 'ກຳລັງບັນທຶກ...'
                        : 'Saving...'
                      : isLo
                        ? 'ດາວໂຫຼດ PNG'
                        : 'Download PNG'}
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintCertificate}
                    disabled={printing || savingPdf}
                    className="min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-neutral-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5 shrink-0" />
                    {printing
                      ? isLo
                        ? 'ກຳລັງພິມ...'
                        : 'Printing...'
                      : isLo
                        ? 'ພິມ'
                        : 'Print'}
                  </button>
                </div>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-900 whitespace-nowrap shrink-0">
                <Lock className="h-3 w-3 shrink-0" />
                {isLo ? 'ລັອກ Save PDF / PNG / ພິມ' : 'Save PDF, PNG & Print Locked'}
              </span>
            )}
          </div>
        </div>

        {/* 4. Certificate Gallery Preview Stage (Volunteers always preview; Save/Download/Print stay locked until Admin approval) */}
        <div className="certificate-modal-body bg-[#F2F0EC] px-4 sm:px-8 py-6 sm:py-8 max-h-[72vh] overflow-y-auto print:bg-white print:p-0 print:max-h-none print:overflow-visible">
          {exportError && (
            <div className="no-print mb-4 mx-auto max-w-2xl rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
              {exportError}
            </div>
          )}
          {printNotice && (
            <div className="no-print mb-4 mx-auto max-w-2xl flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
              <span>{printNotice}</span>
              <button
                type="button"
                onClick={() => setPrintNotice(null)}
                className="shrink-0 text-emerald-700 hover:text-emerald-950"
                aria-label={isLo ? 'ປິດຂໍ້ຄວາມ' : 'Dismiss notice'}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Approval Status & Early Request Card for Volunteers (or Unapproved Non-Admin View) */}
          {!canVerify && (!canDownloadOrPrint || hasExtraShiftsAfterApproval) && (
            <div className="no-print mb-6 mx-auto max-w-2xl rounded-2xl bg-white border border-neutral-200 shadow-xs p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[#111111]">
                    {isVerified
                      ? isLo
                        ? 'ອະນຸມັດໃບຢັ້ງຢືນແລ້ວ — ພ້ອມບັນທຶກ PDF ແລະ ພິມ'
                        : 'Certificate Approved — Save PDF & Print Unlocked'
                      : isLo
                        ? 'ໂໝດເບິ່ງຕົວຢ່າງ (ກວດສອບຊື່ ແລະ ຂໍ້ມູນໃຫ້ຖືກຕ້ອງ)'
                        : 'Certificate Preview — Verify Your Details'}
                  </p>
                  <p className="mt-0.5 text-xs text-neutral-600 leading-relaxed">
                    {isVerified
                      ? isLo
                        ? `ໃບຢັ້ງຢືນນີ້ນັບສະເພາະ ${approvedSnapshotCount} ຮອບທີ່ກວດສອບ ແລະ ອະນຸມັດໃນເວລາອະນຸມັດ.`
                        : `This certificate counts only the ${approvedSnapshotCount} shift${approvedSnapshotCount === 1 ? '' : 's'} verified and approved at approval time.`
                      : isLo
                        ? 'ທ່ານສາມາດກວດສອບຊື່ເຕັມພາສາອັງກິດ ແລະ ລາຍລະອຽດໃນຕົວຢ່າງຂ້າງລຸ່ມໄດ້. ປຸ່ມບັນທຶກ PDF, ດາວໂຫຼດ PNG ແລະ ພິມຈະເປີດໃຊ້ງານເມື່ອ Admin ອະນຸມັດແລ້ວເທົ່ານັ້ນ.'
                        : 'Check that your English full name and details below are accurate. Saving, downloading, and printing remain locked until Admin gives final approval.'}
                  </p>
                </div>
                {onGoToProfile && isSelfSummary && !isVerified && (
                  <button
                    type="button"
                    onClick={() => onGoToProfile(summary, resolvedProfile)}
                    className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] transition-colors hover:border-[#FB5A0A] hover:text-[#FB5A0A] whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {isLo ? 'ແກ້ໄຂຊື່ໃນໂປຣໄຟລ໌' : 'Edit Profile Name'}
                  </button>
                )}
              </div>

              {!isVerified && (
                <>
                  {/* 3-Step Approval Progress */}
                  <ol className="grid gap-3 sm:grid-cols-3 border-y border-neutral-200 py-3.5 text-xs">
                    <li className="flex items-start gap-2">
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          hasShiftRecord
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-neutral-100 text-neutral-500'
                        }`}
                      >
                        1
                      </span>
                      <div>
                        <p className="font-semibold text-[#111111]">
                          {isLo ? 'ສຳເລັດຮອບອາສາ' : 'Shift Completed'}
                        </p>
                        <p className="text-[11px] text-neutral-500">
                          {summary.completedCount > 0
                            ? isLo
                              ? `ຢືນຢັນແລ້ວ ${summary.completedCount} ຮອບ`
                              : `${summary.completedCount} confirmed`
                            : (summary.pendingLeaderVerifyCount || 0) > 0
                              ? isLo
                                ? 'ລໍຖ້າຜູ້ນຳຢືນຢັນຮອບ'
                                : 'Awaiting daily confirm'
                              : isLo
                                ? 'ລໍຖ້າສຳເລັດຮອບ'
                                : 'Pending shift'}
                        </p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2">
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          hasLeaderVerification
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        2
                      </span>
                      <div>
                        <p className="font-semibold text-[#111111]">
                          {summary.hasUnassignedLeaderShift
                            ? isLo
                              ? 'ກວດສອບໂດຍ Admin'
                              : 'Admin Direct Check'
                            : isLo
                              ? 'ຜູ້ນຳອາສາກວດສອບ'
                              : 'Leader Verified'}
                        </p>
                        <p className="text-[11px] text-neutral-500">
                          {hasLeaderVerification
                            ? isLo
                              ? `ກວດແລ້ວ${summary.leaderVerifiedBy ? ` (${summary.leaderVerifiedBy})` : ''}`
                              : `Verified${summary.leaderVerifiedBy ? ` (${summary.leaderVerifiedBy})` : ''}`
                            : isLo
                              ? 'ລໍຖ້າກວດສອບ'
                              : 'Pending review'}
                        </p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 text-[11px] font-bold">
                        3
                      </span>
                      <div>
                        <p className="font-semibold text-[#111111]">
                          {isLo ? 'Admin ອະນຸມັດສຸດທ້າຍ' : 'Admin Approval'}
                        </p>
                        <p className="text-[11px] text-amber-800 font-medium">
                          {isLo
                            ? 'ປົດລັອກ Save PDF & ພິມ'
                            : 'Unlocks Save PDF & Print'}
                        </p>
                      </div>
                    </li>
                  </ol>

                  {/* Standard 1-week Timeline & Early Request Section */}
                  <div className="space-y-2.5 text-xs">
                    {projectReleaseStatus && (
                      <p className="text-[11px] text-neutral-600">
                        {isLo
                          ? `ກຳນົດການປົກກະຕິ: ການກວດສອບ ແລະ ອະນຸມັດເປີດຫຼັງຈາກມື້ສຸດທ້າຍຂອງໂຄງການ 1 ອາທິດ (${projectReleaseStatus.releaseDateLabel}).`
                          : `Standard timeline: Verification & approval open 1 week after the last scheduled project day (${projectReleaseStatus.releaseDateLabel}).`}
                      </p>
                    )}

                    {summary.earlyRequest ? (
                      <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                        <span className="font-semibold">
                          {isLo
                            ? 'ສົ່ງຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າແລ້ວ'
                            : 'Early Certificate Request Submitted'}
                        </span>
                        {' — '}
                        {isLo
                          ? 'ທ່ານຍັງສາມາດເຂົ້າຮ່ວມຮອບອາສາໃນອະນາຄົດໄດ້, ແຕ່ໃບຢັ້ງຢືນນີ້ຈະນັບສະເພາະຮອບທີ່ກວດສອບ ແລະ ອະນຸມັດໃນເວລາອະນຸມັດເທົ່ານັ້ນ.'
                          : 'You may still join future shifts, but this Certificate will only count shifts verified & approved at approval time.'}
                      </div>
                    ) : canSubmitEarlyRequest ? (
                      <div className="rounded-xl border border-neutral-200 bg-[#FCFCFA] p-3 space-y-2.5">
                        <p className="text-xs text-neutral-700">
                          <strong className="text-[#111111]">
                            {isLo
                              ? 'ຕ້ອງການໃບຢັ້ງຢືນກ່ອນກຳນົດ 1 ອາທິດບໍ?'
                              : 'Need your certificate before the 1-week mark?'}
                          </strong>{' '}
                          {isLo
                            ? 'ທ່ານບໍ່ມີຮອບອາສາທີ່ຈອງໄວ້ເຫຼືອແລ້ວ — ສາມາດສົ່ງຄຳຂໍລ່ວງໜ້າໄດ້ (ໃບຢັ້ງຢືນຈະນັບສະເພາະຮອບທີ່ຢືນຢັນໃນເວລາອະນຸມັດ).'
                            : 'You have 0 remaining scheduled shifts, so you can submit an early request (certificate will count only shifts verified at approval time).'}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={earlyNoteInput}
                            onChange={(e) => setEarlyNoteInput(e.target.value)}
                            placeholder={
                              isLo
                                ? 'ເຫດຜົນ / ໝາຍເຫດ (ບໍ່ບັງຄັບ)...'
                                : 'Optional note (e.g. university submission deadline)...'
                            }
                            className="flex-1 min-w-[200px] min-h-[36px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={submittingEarlyReq}
                            onClick={handleSubmitEarlyRequest}
                            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#E04D05] disabled:opacity-60 whitespace-nowrap"
                          >
                            {submittingEarlyReq
                              ? isLo
                                ? 'ກຳລັງສົ່ງ...'
                                : 'Submitting...'
                              : isLo
                                ? 'ສົ່ງຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າ'
                                : 'Request Certificate Early'}
                          </button>
                        </div>
                      </div>
                    ) : isSelfSummary && summary.remainingScheduledCount > 0 ? (
                      <p className="text-[11px] text-neutral-500">
                        {isLo
                          ? `ທ່ານຍັງມີ ${summary.remainingScheduledCount} ຮອບທີ່ຈອງໄວ້ — ຄຳຂໍລ່ວງໜ້າຈະເປີດໃຫ້ໃຊ້ເມື່ອບໍ່ມີຮອບທີ່ຈອງໄວ້ເຫຼືອ.`
                          : `You still have ${summary.remainingScheduledCount} upcoming scheduled shift${summary.remainingScheduledCount === 1 ? '' : 's'} — early certificate requests unlock once no scheduled shifts remain.`}
                      </p>
                    ) : null}

                    {verifyError && (
                      <p className="text-xs font-medium text-rose-700">
                        {verifyError}
                      </p>
                    )}
                    {verifyFeedback && (
                      <p className="text-xs font-medium text-emerald-700">
                        {verifyFeedback}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <div
            className={`${
              canDownloadOrPrint ? 'print-certificate-stack' : 'no-print'
            } ${
              previewMode === 'both'
                ? 'grid grid-cols-1 xl:grid-cols-2 gap-6 max-w-[1320px] mx-auto items-start print:block print:max-w-none print:gap-0'
                : 'flex flex-col items-center gap-6 print:block print:gap-0'
            }`}
          >
            {/* PAGE 1: Official Thank You Cover (Clean A4 Landscape Artwork) */}
            <div
              className={`w-full flex flex-col items-center print:block ${
                previewMode === 'page2' ? 'hidden print:block' : ''
              }`}
            >
              <p className="no-print mb-2 text-[11px] font-medium tracking-wide text-neutral-500">
                {isLo
                  ? 'ໜ້າ 1 ຈາກ 2 · ໜ້າປົກຂອບໃຈ'
                  : 'Page 1 of 2 · Official Thank You Cover'}
              </p>
              <div
                className={`${
                  canDownloadOrPrint ? 'print-cert-page print-cert-page-first' : ''
                } relative w-full max-w-[780px] aspect-[2000/1414] bg-white shadow-[0_12px_36px_rgba(17,17,17,0.12)] ring-1 ring-black/5 overflow-hidden print:max-w-none print:shadow-none print:ring-0`}
              >
                <img
                  src={coverP1Url}
                  alt="Bridge the Gap Laos Thank You Cover"
                  className="h-full w-full object-cover select-none"
                />
                {!canDownloadOrPrint && (
                  <div className="no-print pointer-events-none absolute inset-0 flex items-center justify-center bg-white/30">
                    <span className="rounded-xl border-2 border-[#FB5A0A] bg-white/95 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#111111] shadow-sm text-center">
                      {isLo
                        ? 'ຕົວຢ່າງເທົ່ານັ້ນ — ລໍຖ້າ Admin ອະນຸມັດກ່ອນບັນທຶກ / ພິມ'
                        : 'PREVIEW ONLY — PENDING ADMIN APPROVAL'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* PAGE 2: Official Certificate of Appreciation (Type-Matched A4 Landscape Artwork + Full Name Overlay) */}
            <div
              className={`w-full flex flex-col items-center print:block ${
                previewMode === 'page1' ? 'hidden print:block' : ''
              }`}
            >
              <p className="no-print mb-2 text-[11px] font-medium tracking-wide text-neutral-500">
                {isLo
                  ? 'ໜ້າ 2 ຈາກ 2 · ໃບຢັ້ງຢືນການຂອບໃຈ'
                  : 'Page 2 of 2 · Certificate of Appreciation'}
              </p>
              <div
                className={`${
                  canDownloadOrPrint ? 'print-cert-page' : ''
                } relative w-full max-w-[780px] aspect-[2000/1414] bg-white shadow-[0_12px_36px_rgba(17,17,17,0.12)] ring-1 ring-black/5 overflow-hidden select-none print:max-w-none print:shadow-none print:ring-0`}
                style={{ containerType: 'inline-size' }}
              >
                <img
                  src={pageP2Url}
                  alt={`${getCertificateTypeLabel(activeType, 'en')} Certificate of Appreciation`}
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                />

                {!canDownloadOrPrint && (
                  <>
                    <div className="no-print pointer-events-none absolute top-3.5 right-3.5 z-20 rounded-lg border border-[#FB5A0A] bg-white/95 px-3 py-1 text-[11px] font-bold text-[#111111] shadow-xs">
                      {isLo
                        ? 'ຕົວຢ່າງ · ລັອກບັນທຶກ / ພິມ'
                        : 'PREVIEW ONLY — PENDING ADMIN APPROVAL'}
                    </div>
                    <div className="no-print pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                      <span className="-rotate-12 rounded-xl border-2 border-[#FB5A0A]/75 bg-white/80 px-4 py-1.5 text-[11px] sm:text-xs font-extrabold uppercase tracking-widest text-[#FB5A0A] shadow-xs backdrop-blur-[1px]">
                        {isLo
                          ? 'ຕົວຢ່າງເທົ່ານັ້ນ — ລໍຖ້າ ADMIN ອະນຸມັດ'
                          : 'PREVIEW ONLY — PENDING ADMIN APPROVAL'}
                      </span>
                    </div>
                  </>
                )}

                {/* Dynamic Full Name positioned directly over the gold script placeholder line */}
                <div
                  className="pointer-events-none absolute z-10 flex items-end justify-center text-center"
                  style={{
                    top: '35.2%',
                    height: '12.6%',
                    left: '11%',
                    right: '11%',
                    paddingBottom: '1.1%',
                  }}
                >
                  <p
                    className="font-cert-script text-[#C69D42] leading-[1.05] px-2 max-w-full truncate"
                    style={{
                      fontSize: scriptFontSizeCqw,
                      textShadow: '0.09cqw 0.13cqw 0.16cqw rgba(115, 86, 28, 0.24)',
                    }}
                  >
                    {cleanDisplayName}
                  </p>
                </div>

                {/* Optional Month/Year Date Override (only shown when Admin enters a custom date) */}
                {hasPeriodOverride && (
                  <div
                    className="pointer-events-none absolute z-10 flex items-center justify-center bg-white px-[3.5%] text-center"
                    style={{
                      top: '52.8%',
                      height: '13.2%',
                      left: '11%',
                      right: '11%',
                    }}
                  >
                    <p
                      className="text-[#433A2E] leading-[1.4]"
                      style={{
                        fontFamily: 'Georgia, "Times New Roman", serif',
                        fontSize: '1.96cqw',
                      }}
                    >
                      {getCertificateOverrideCitationText(
                        activeType,
                        activePeriodOverride,
                      )}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
