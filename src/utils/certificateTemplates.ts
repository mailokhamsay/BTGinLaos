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
 */
export function hasCustomCertificatePeriodOverride(
  periodOverride?: string | null,
): boolean {
  const trimmed = (periodOverride || '').trim();
  if (!trimmed) return false;
  return trimmed.toLowerCase() !== CERT_ARTWORK_DEFAULT_PERIOD.toLowerCase();
}

/**
 * Matches the exact baked citation wording of each certificate template when
 * an Admin enters a custom Month/Year date override.
 */
export function getCertificateOverrideCitationText(
  certificateType: CertificateType,
  periodLabel: string,
): string {
  const period = periodLabel.trim() || CERT_ARTWORK_DEFAULT_PERIOD;
  switch (certificateType) {
    case 'volunteer_leader':
      return `For your excellent and generous contribution to Bridge the Gap in Laos as a Volunteer Leader in ${period}. Today, we would like to thank you for your kindness and collaboration.`;
    case 'donation':
      return `For your generous donation to Bridge the Gap in Laos in ${period}. Today, we would like to thank you for your kindness and generosity.`;
    case 'fundraising':
      return `For your excellent fundraising activity and generous donations to Bridge the Gap in Laos in ${period}. Today, we would like to thank you for your kindness and collaboration.`;
    case 'volunteer':
    default:
      return `For your excellent and generous contribution to Bridge the Gap in Laos as a Volunteer in ${period}. Today, we would like to thank you for your kindness and collaboration.`;
  }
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
