import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { UILanguage } from '../types/volunteer.ts';
import {
  checkHospitalMapPdfAvailable,
  downloadHospitalMapAsset,
  getMahosotMapImageUrl,
  getMahosotMapPdfUrl,
  MAHOSOT_MAP_DOWNLOAD_FILENAME,
  MAHOSOT_MAP_PDF_DOWNLOAD_FILENAME,
} from '../utils/hospitalMap.ts';

interface HospitalMapModalProps {
  open: boolean;
  lang: UILanguage;
  googleMapsUrl?: string;
  onClose: () => void;
}

const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3];

export const HospitalMapModal: React.FC<HospitalMapModalProps> = ({
  open,
  lang,
  googleMapsUrl,
  onClose,
}) => {
  const isLo = lang === 'lo';
  const mapUrl = getMahosotMapImageUrl();
  const pdfUrl = getMahosotMapPdfUrl();

  const [zoom, setZoom] = useState<number>(1);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfAvailable, setPdfAvailable] = useState(false);

  useEffect(() => {
    if (!open) return;
    setZoom(1);
    let active = true;
    void checkHospitalMapPdfAvailable().then((available) => {
      if (active) setPdfAvailable(available);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === '+' || event.key === '=') {
        setZoom((prev) => {
          const next = ZOOM_STEPS.find((z) => z > prev + 0.01);
          return next ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
        });
      } else if (event.key === '-') {
        setZoom((prev) => {
          const lower = [...ZOOM_STEPS].reverse().find((z) => z < prev - 0.01);
          return lower ?? ZOOM_STEPS[0];
        });
      } else if (event.key === '0') {
        setZoom(1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleZoomIn = () => {
    setZoom((prev) => {
      const next = ZOOM_STEPS.find((z) => z > prev + 0.01);
      return next ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
    });
  };

  const handleZoomOut = () => {
    setZoom((prev) => {
      const lower = [...ZOOM_STEPS].reverse().find((z) => z < prev - 0.01);
      return lower ?? ZOOM_STEPS[0];
    });
  };

  const handleToggleQuickZoom = () => {
    setZoom((prev) => (prev > 1.1 ? 1 : 2));
  };

  const handleDownloadPng = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (downloadingPng) return;
    setDownloadingPng(true);
    try {
      await downloadHospitalMapAsset({ format: 'png' });
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleDownloadPdf = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      await downloadHospitalMapAsset({ format: 'pdf' });
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mahosot-map-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden rounded-2xl bg-white border border-neutral-200 shadow-2xl">
        {/* Header & Public Actions */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h3
              id="mahosot-map-modal-title"
              className="text-base sm:text-lg font-bold text-[#111111]"
            >
              {isLo
                ? 'ແຜນທີ່ ໂຮງໝໍ ມະໂຫສົດ (Map of Mahosot Hospital)'
                : 'Map of Mahosot Hospital — ແຜນທີ່ ໂຮງໝໍ ມະໂຫສົດ'}
            </h3>
            <p className="mt-0.5 text-xs text-neutral-600">
              {isLo
                ? 'ໂຊນ A (ຊັ້ນ 4 ຫ້ອງນອນຄົນເຈັບ), ໂຊນ B/D (ລົງທະບຽນ/ຫຼິ້ນກິດຈະກຳ), ໂຊນ C (ກາງແຈ້ງ), ບ່ອນຈອດລົດ (P) ແລະ ລະຫັດ QR ແຜນທີ່ອອນລາຍ.'
                : 'Zone A (4F Patient Area), Zone B & D (Register/PLAY Area), Zone C (Outdoor PLAY), Car/Bike Parking (P), Entrances & Online Map QR.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111111] shrink-0"
            aria-label={isLo ? 'ປິດ' : 'Close'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Toolbar: Zoom Controls + Public Download + Google Maps */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-[#FCFCFA] px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= ZOOM_STEPS[0]}
              className="min-h-[34px] inline-flex items-center justify-center rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-semibold text-[#111111] hover:bg-neutral-50 disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label={isLo ? 'ຫຍໍ້ລົງ' : 'Zoom Out'}
              title={isLo ? 'ຫຍໍ້ລົງ (-)' : 'Zoom Out (-)'}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[48px] text-center font-mono-tabular text-xs font-semibold text-[#111111]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              className="min-h-[34px] inline-flex items-center justify-center rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-semibold text-[#111111] hover:bg-neutral-50 disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label={isLo ? 'ຂະຫຍາຍໃຫຍ່' : 'Zoom In'}
              title={isLo ? 'ຂະຫຍາຍໃຫຍ່ (+)' : 'Zoom In (+)'}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                title={isLo ? 'ຄືນຄ່າເດີມ (0)' : 'Reset zoom (0)'}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {isLo ? 'ຄືນຄ່າ' : 'Reset'}
                </span>
              </button>
            )}
            <span className="hidden md:inline ml-2 text-[11px] text-neutral-500">
              {isLo
                ? 'ຄລິກຮູບເພື່ອຂະຫຍາຍ 2x'
                : 'Click map to toggle 2x zoom'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={mapUrl}
              download={MAHOSOT_MAP_DOWNLOAD_FILENAME}
              onClick={handleDownloadPng}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              {downloadingPng
                ? isLo
                  ? 'ກຳລັງດາວໂຫຼດ...'
                  : 'Downloading...'
                : isLo
                  ? 'ດາວໂຫຼດແຜນທີ່ (PNG)'
                  : 'Download Map'}
            </a>

            {pdfAvailable && (
              <a
                href={pdfUrl}
                download={MAHOSOT_MAP_PDF_DOWNLOAD_FILENAME}
                onClick={handleDownloadPdf}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] hover:bg-neutral-50 whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                {downloadingPdf
                  ? isLo
                    ? 'ກຳລັງດາວໂຫຼດ...'
                    : 'Downloading...'
                  : isLo
                    ? 'ດາວໂຫຼດ PDF'
                    : 'Download PDF'}
              </a>
            )}

            {googleMapsUrl && (
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:bg-neutral-50 whitespace-nowrap shrink-0"
              >
                Google Maps
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            )}
          </div>
        </div>

        {/* Scrollable & Zoomable High-Res Map Canvas */}
        <div className="flex-1 overflow-auto bg-neutral-100 p-2 sm:p-4">
          <div
            className="mx-auto transition-[width] duration-150 ease-out rounded-xl bg-white border border-neutral-200 shadow-sm overflow-hidden"
            style={{
              width: zoom === 1 ? '100%' : `${Math.round(zoom * 100)}%`,
              maxWidth: zoom === 1 ? '920px' : 'none',
            }}
          >
            <img
              src={mapUrl}
              alt={
                isLo
                  ? 'ແຜນທີ່ ໂຮງໝໍ ມະໂຫສົດ — Bridge the Gap in Laos'
                  : 'Map of Mahosot Hospital — Bridge the Gap in Laos'
              }
              onClick={handleToggleQuickZoom}
              draggable={false}
              className={`block w-full h-auto select-none ${
                zoom > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            />
          </div>
        </div>

        {/* Quick Legend Footer matching the updated Mahosot Hospital map */}
        <div className="border-t border-neutral-200 bg-white px-4 py-3 sm:px-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-neutral-800">
            <div className="flex items-start gap-2 rounded-lg bg-[#FCFCFA] border border-neutral-200 px-2.5 py-2">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#B92822] text-[10px] font-bold text-white">
                A
              </span>
              <span className="leading-snug">
                {isLo
                  ? 'ຊັ້ນ 4 (ເຂດຫ້ອງນອນຄົນເຈັບ)'
                  : '4th Floor (Patient Area)'}
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-[#FCFCFA] border border-neutral-200 px-2.5 py-2">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1F81C4] text-[10px] font-bold text-white">
                B
              </span>
              <span className="leading-snug">
                {isLo
                  ? 'ບ່ອນລົງທະບຽນ / ບ່ອນຫຼິ້ນ'
                  : 'Register / PLAY Area'}
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-[#FCFCFA] border border-neutral-200 px-2.5 py-2">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#62A42B] text-[10px] font-bold text-white">
                C
              </span>
              <span className="leading-snug">
                {isLo ? 'ບ່ອນຫຼິ້ນກິດຈະກຳກາງແຈ້ງ' : 'Outdoor PLAY Area'}
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-[#FCFCFA] border border-neutral-200 px-2.5 py-2">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#F57921] text-[10px] font-bold text-white">
                D
              </span>
              <span className="leading-snug">
                {isLo
                  ? 'ຊັ້ນ 2 (ລົງທະບຽນ / ບ່ອນຫຼິ້ນ)'
                  : '2nd Floor (Register/PLAY)'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
