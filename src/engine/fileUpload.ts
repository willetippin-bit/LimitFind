export type UploadedFileKind = 'document' | 'image' | 'text';

export interface UploadedSourceFile {
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: UploadedFileKind;
  /** Base64 payload (without data URL prefix) for binary PDF / image uploads. */
  dataBase64?: string;
  /** Data URL preview for uploaded images only (never arbitrary HTML/SVG). */
  previewDataUrl?: string;
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB for PDF / image
export const MAX_TEXT_FILE_BYTES = 512 * 1024; // 512 KB for text files
export const MAX_REPORT_TEXT_CHARS = 120_000;

export const ACCEPTED_FILE_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.txt',
  '.md',
  '.csv',
  '.tsv',
  '.json',
] as const;

export const FILE_INPUT_ACCEPT = ACCEPTED_FILE_EXTENSIONS.join(',');

const BINARY_MIME_TO_KIND: Record<string, 'document' | 'image'> = {
  'application/pdf': 'document',
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
};

const EXT_TO_CANONICAL_MIME: Record<string, { mimeType: string; kind: UploadedFileKind }> = {
  '.pdf': { mimeType: 'application/pdf', kind: 'document' },
  '.png': { mimeType: 'image/png', kind: 'image' },
  '.jpg': { mimeType: 'image/jpeg', kind: 'image' },
  '.jpeg': { mimeType: 'image/jpeg', kind: 'image' },
  '.webp': { mimeType: 'image/webp', kind: 'image' },
  '.txt': { mimeType: 'text/plain', kind: 'text' },
  '.md': { mimeType: 'text/markdown', kind: 'text' },
  '.csv': { mimeType: 'text/csv', kind: 'text' },
  '.tsv': { mimeType: 'text/tab-separated-values', kind: 'text' },
  '.json': { mimeType: 'application/json', kind: 'text' },
};

const TEXT_MIME_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/tab-separated-values',
  'application/json',
]);

export function sanitizeFilename(rawName: string): string {
  const base = rawName.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
  if (!base) return 'uploaded-report';
  return base.slice(0, 120);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0) return '';
  return name.slice(idx).toLowerCase();
}

export interface FileValidationResult {
  ok: true;
  name: string;
  mimeType: string;
  kind: UploadedFileKind;
}

export interface FileValidationError {
  ok: false;
  error: string;
}

/**
 * Validates file metadata against strict extension + MIME allowlists and size caps.
 */
export function validateUploadCandidate(file: {
  name: string;
  type: string;
  size: number;
}): FileValidationResult | FileValidationError {
  const safeName = sanitizeFilename(file.name);
  const ext = getFileExtension(safeName);
  const normalizedMime = (file.type || '').trim().toLowerCase();

  if (file.size <= 0) {
    return { ok: false, error: `File "${safeName}" is empty.` };
  }

  const extMatch = EXT_TO_CANONICAL_MIME[ext];
  if (!extMatch) {
    return {
      ok: false,
      error: `Unsupported file type "${ext || normalizedMime || 'unknown'}". Upload a PDF, PNG/JPG/WebP scan, or TXT/MD/CSV/JSON report.`,
    };
  }

  // If browser supplied a MIME type, make sure it does not contradict the extension (blocks disguised HTML/JS/ZIP)
  if (normalizedMime && normalizedMime !== 'application/octet-stream') {
    if (extMatch.kind === 'text') {
      const isAllowedTextMime =
        TEXT_MIME_TYPES.has(normalizedMime) ||
        normalizedMime === 'application/vnd.ms-excel'; // Windows browsers sometimes report .csv as ms-excel
      if (!isAllowedTextMime) {
        return {
          ok: false,
          error: `File "${safeName}" has mismatched MIME type (${normalizedMime}).`,
        };
      }
    } else if (BINARY_MIME_TO_KIND[normalizedMime] !== extMatch.kind) {
      return {
        ok: false,
        error: `File "${safeName}" has mismatched MIME type (${normalizedMime}) for ${ext}.`,
      };
    }
  }

  const maxBytes = extMatch.kind === 'text' ? MAX_TEXT_FILE_BYTES : MAX_UPLOAD_BYTES;
  if (file.size > maxBytes) {
    return {
      ok: false,
      error: `File "${safeName}" (${formatFileSize(file.size)}) exceeds the ${formatFileSize(maxBytes)} limit.`,
    };
  }

  return {
    ok: true,
    name: safeName,
    mimeType: extMatch.mimeType,
    kind: extMatch.kind,
  };
}

export function stripDataUrlPrefix(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1).trim() : dataUrl.trim();
}

/**
 * Reads a validated browser File into either extracted text (for text reports)
 * or base64 attachment payload (for PDFs and scanned datasheet images).
 */
export async function readUploadedFile(file: File): Promise<{
  uploadedFile: UploadedSourceFile;
  extractedText?: string;
}> {
  const validation = validateUploadCandidate(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  if (validation.kind === 'text') {
    const rawText = await file.text();
    const cleaned = rawText.replace(/\u0000/g, '').slice(0, MAX_REPORT_TEXT_CHARS);
    if (cleaned.trim().length < 25) {
      throw new Error(
        `File "${validation.name}" contains fewer than 25 characters of readable technical text.`,
      );
    }
    return {
      uploadedFile: {
        name: validation.name,
        mimeType: validation.mimeType,
        sizeBytes: file.size,
        kind: 'text',
      },
      extractedText: cleaned,
    };
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(`Unable to read "${validation.name}".`));
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read "${validation.name}".`));
    reader.readAsDataURL(file);
  });

  const dataBase64 = stripDataUrlPrefix(dataUrl);
  return {
    uploadedFile: {
      name: validation.name,
      mimeType: validation.mimeType,
      sizeBytes: file.size,
      kind: validation.kind,
      dataBase64,
      previewDataUrl: validation.kind === 'image' ? dataUrl : undefined,
    },
  };
}
