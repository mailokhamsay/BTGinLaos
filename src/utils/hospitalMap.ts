/**
 * Single source of truth for the Mahosot Hospital visual map asset & public download.
 * Uses import.meta.env.BASE_URL so paths resolve cleanly both locally (./) and on
 * GitHub Pages (/BTGinLaos/).
 */

export const MAHOSOT_MAP_RELATIVE_PATH = 'maps/mahosot-hospital-map.png';
export const MAHOSOT_MAP_PDF_RELATIVE_PATH = 'maps/mahosot-hospital-map.pdf';
export const MAHOSOT_MAP_DOWNLOAD_FILENAME = 'Mahosot-Hospital-Map-BTG-Laos.png';
export const MAHOSOT_MAP_PDF_DOWNLOAD_FILENAME =
  'Mahosot-Hospital-Map-BTG-Laos.pdf';
export const MAHOSOT_MAP_CACHE_VERSION = '2026-12-v2';

export function resolvePublicAssetUrl(
  relativePath: string,
  cacheVersion?: string,
): string {
  const rawBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = rawBase.replace(/\/+$/, '');
  const cleanPath = relativePath.replace(/^\/+/, '');
  const fullPath = normalizedBase
    ? `${normalizedBase}/${cleanPath}`
    : `./${cleanPath}`;
  return cacheVersion
    ? `${fullPath}?v=${encodeURIComponent(cacheVersion)}`
    : fullPath;
}

export function getMahosotMapImageUrl(): string {
  return resolvePublicAssetUrl(
    MAHOSOT_MAP_RELATIVE_PATH,
    MAHOSOT_MAP_CACHE_VERSION,
  );
}

export function getMahosotMapPdfUrl(): string {
  return resolvePublicAssetUrl(
    MAHOSOT_MAP_PDF_RELATIVE_PATH,
    MAHOSOT_MAP_CACHE_VERSION,
  );
}

let cachedPdfAvailable: boolean | null = null;
let pdfCheckPromise: Promise<boolean> | null = null;

/**
 * Checks whether an optional printable PDF (public/maps/mahosot-hospital-map.pdf)
 * has been added to the repo. Validates Content-Type so SPA 404 HTML fallbacks on
 * GitHub Pages do not produce false positives.
 */
export async function checkHospitalMapPdfAvailable(): Promise<boolean> {
  if (cachedPdfAvailable !== null) return cachedPdfAvailable;
  if (pdfCheckPromise) return pdfCheckPromise;

  pdfCheckPromise = (async () => {
    try {
      const res = await fetch(getMahosotMapPdfUrl(), {
        method: 'HEAD',
        cache: 'no-cache',
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      cachedPdfAvailable = Boolean(res.ok && contentType.includes('pdf'));
      return cachedPdfAvailable;
    } catch {
      cachedPdfAvailable = false;
      return false;
    } finally {
      pdfCheckPromise = null;
    }
  })();

  return pdfCheckPromise;
}

function triggerDirectAnchorDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
  }, 150);
}

/**
 * Public, zero-auth file download helper.
 * Fetches the asset as a Blob first so mobile browsers and GitHub Pages download
 * the file cleanly with the exact target filename instead of opening a new tab,
 * falling back to a direct <a download> click if Blob fetch fails.
 */
export async function downloadHospitalMapAsset(options?: {
  format?: 'png' | 'pdf';
}): Promise<boolean> {
  const format = options?.format === 'pdf' ? 'pdf' : 'png';
  const url =
    format === 'pdf' ? getMahosotMapPdfUrl() : getMahosotMapImageUrl();
  const filename =
    format === 'pdf'
      ? MAHOSOT_MAP_PDF_DOWNLOAD_FILENAME
      : MAHOSOT_MAP_DOWNLOAD_FILENAME;

  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const expectedMimePrefix =
      format === 'pdf' ? 'application/pdf' : 'image/';
    if (
      blob.size === 0 ||
      (blob.type &&
        !blob.type.toLowerCase().startsWith(expectedMimePrefix) &&
        blob.type.toLowerCase() !== 'application/octet-stream')
    ) {
      throw new Error('Unexpected file content type');
    }
    const blobUrl = URL.createObjectURL(blob);
    try {
      triggerDirectAnchorDownload(blobUrl, filename);
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    }
    return true;
  } catch {
    triggerDirectAnchorDownload(url, filename);
    return false;
  }
}
