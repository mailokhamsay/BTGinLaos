import { CertificateType } from '../types/volunteer.ts';
import { resolvePublicAssetUrl } from './hospitalMap.ts';

/**
 * Single source of truth for End-of-Project Certificate artwork assets.
 * All 5 clean A4 landscape (2000x1414) artwork files live in public/certificates/:
 *   - public/certificates/cover-p1.jpg
 *   - public/certificates/cert-volunteer-leader.jpg
 *   - public/certificates/cert-volunteer.jpg
 *   - public/certificates/cert-donation.jpg
 *   - public/certificates/cert-fundraising.jpg
 *
 * Uses import.meta.env.BASE_URL via resolvePublicAssetUrl so assets resolve
 * reliably locally and under /BTGinLaos/ on GitHub Pages.
 */

export const CERT_COVER_P1_PATH = 'certificates/cover-p1.jpg';

export const CERT_TYPE_TEMPLATE_PATHS: Record<CertificateType, string> = {
  volunteer_leader: 'certificates/cert-volunteer-leader.jpg',
  volunteer: 'certificates/cert-volunteer.jpg',
  donation: 'certificates/cert-donation.jpg',
  fundraising: 'certificates/cert-fundraising.jpg',
};

export const CERT_TEMPLATE_CACHE_VERSION = '2026-12-canva-v2';
export const CERT_ARTWORK_DEFAULT_PERIOD = 'January 2027';
export const CERT_CANVAS_WIDTH = 2000;
export const CERT_CANVAS_HEIGHT = 1414;

export function getCertificateCoverP1Url(): string {
  return resolvePublicAssetUrl(CERT_COVER_P1_PATH, CERT_TEMPLATE_CACHE_VERSION);
}

export function getCertificatePageP2Url(
  certificateType: CertificateType,
): string {
  const relPath =
    CERT_TYPE_TEMPLATE_PATHS[certificateType] ||
    CERT_TYPE_TEMPLATE_PATHS.volunteer;
  return resolvePublicAssetUrl(relPath, CERT_TEMPLATE_CACHE_VERSION);
}

/**
 * Returns true when an explicit Month/Year date override differs from the
 * "January 2027" text baked into the artwork templates.
 * Blank values or "January 2027" (case/whitespace-insensitive) return false
 * so no duplicate date overlay is drawn over the artwork.
 */
export function hasCustomCertificatePeriodOverride(
  periodOverride?: string | null,
): boolean {
  const normalized = (periodOverride || '').trim().replace(/\s+/g, ' ');
  if (!normalized) return false;
  return normalized.toLowerCase() !== CERT_ARTWORK_DEFAULT_PERIOD.toLowerCase();
}

export interface CertificateOverrideCitationParts {
  beforePeriod: string;
  period: string;
  afterPeriod: string;
}

export type CertificateCitationSpanStyle = 'normal' | 'bold' | 'bold_gold';

export interface CertificateCitationSpan {
  text: string;
  style: CertificateCitationSpanStyle;
}

/**
 * Splits the exact artwork citation wording into styled spans so Preview,
 * Save PDF, Download PNG, and Print render "Bridge the Gap in Laos",
 * Certificate Type, and the overridden Month / Year in bold cleanly.
 */
export function getCertificateOverrideCitationSegments(
  certificateType: CertificateType,
  periodLabel: string,
): CertificateCitationSpan[] {
  const period =
    periodLabel.trim().replace(/\s+/g, ' ') || CERT_ARTWORK_DEFAULT_PERIOD;
  switch (certificateType) {
    case 'volunteer_leader':
      return [
        {
          text: 'For your excellent and generous contribution to ',
          style: 'normal',
        },
        { text: 'Bridge the Gap in Laos', style: 'bold' },
        { text: ' as a ', style: 'normal' },
        { text: 'Volunteer Leader', style: 'bold' },
        { text: ' in ', style: 'normal' },
        { text: period, style: 'bold_gold' },
        {
          text: '. Today, we would like to thank you for your kindness and collaboration.',
          style: 'normal',
        },
      ];
    case 'donation':
      return [
        { text: 'For your ', style: 'normal' },
        { text: 'generous donation', style: 'bold' },
        { text: ' to ', style: 'normal' },
        { text: 'Bridge the Gap in Laos', style: 'bold' },
        { text: ' in ', style: 'normal' },
        { text: period, style: 'bold_gold' },
        {
          text: '. Today, we would like to thank you for your kindness and generosity.',
          style: 'normal',
        },
      ];
    case 'fundraising':
      return [
        { text: 'For your excellent ', style: 'normal' },
        { text: 'fundraising activity', style: 'bold' },
        { text: ' and generous donations to ', style: 'normal' },
        { text: 'Bridge the Gap in Laos', style: 'bold' },
        { text: ' in ', style: 'normal' },
        { text: period, style: 'bold_gold' },
        {
          text: '. Today, we would like to thank you for your kindness and collaboration.',
          style: 'normal',
        },
      ];
    case 'volunteer':
    default:
      return [
        {
          text: 'For your excellent and generous contribution to ',
          style: 'normal',
        },
        { text: 'Bridge the Gap in Laos', style: 'bold' },
        { text: ' as a ', style: 'normal' },
        { text: 'Volunteer', style: 'bold' },
        { text: ' in ', style: 'normal' },
        { text: period, style: 'bold_gold' },
        {
          text: '. Today, we would like to thank you for your kindness and collaboration.',
          style: 'normal',
        },
      ];
  }
}

/**
 * Splits the exact artwork citation wording around the overridden Month/Year
 * so Preview, Save PDF, Download PNG, and Print can style the overridden date
 * harmoniously in the certificate's gold & dark charcoal serif palette.
 */
export function getCertificateOverrideCitationParts(
  certificateType: CertificateType,
  periodLabel: string,
): CertificateOverrideCitationParts {
  const period =
    periodLabel.trim().replace(/\s+/g, ' ') || CERT_ARTWORK_DEFAULT_PERIOD;
  switch (certificateType) {
    case 'volunteer_leader':
      return {
        beforePeriod:
          'For your excellent and generous contribution to Bridge the Gap in Laos as a Volunteer Leader in ',
        period,
        afterPeriod:
          '. Today, we would like to thank you for your kindness and collaboration.',
      };
    case 'donation':
      return {
        beforePeriod:
          'For your generous donation to Bridge the Gap in Laos in ',
        period,
        afterPeriod:
          '. Today, we would like to thank you for your kindness and generosity.',
      };
    case 'fundraising':
      return {
        beforePeriod:
          'For your excellent fundraising activity and generous donations to Bridge the Gap in Laos in ',
        period,
        afterPeriod:
          '. Today, we would like to thank you for your kindness and collaboration.',
      };
    case 'volunteer':
    default:
      return {
        beforePeriod:
          'For your excellent and generous contribution to Bridge the Gap in Laos as a Volunteer in ',
        period,
        afterPeriod:
          '. Today, we would like to thank you for your kindness and collaboration.',
      };
  }
}

export function getCertificateOverrideCitationText(
  certificateType: CertificateType,
  periodLabel: string,
): string {
  const parts = getCertificateOverrideCitationParts(
    certificateType,
    periodLabel,
  );
  return `${parts.beforePeriod}${parts.period}${parts.afterPeriod}`;
}

export function loadHtmlImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () =>
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
