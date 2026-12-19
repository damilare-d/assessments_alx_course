import crypto from 'crypto';
import QRCode from 'qrcode';
import { cache, cacheKeys } from '../config/cache';

const PREFIX = 'EVENTFUL-';

/** 128 random bits, hex encoded: impossible to guess, so a QR cannot be forged. */
export function generateTicketCode(): string {
  return crypto.randomBytes(16).toString('hex');
}

/** The text stored in the QR image. */
export function qrPayload(code: string): string {
  return `${PREFIX}${code}`;
}

/** Accepts either the scanned QR text ("EVENTFUL-abc...") or the bare code. */
export function extractTicketCode(scanned: string): string {
  const value = scanned.trim();
  return value.startsWith(PREFIX) ? value.slice(PREFIX.length) : value;
}

/** QR as a data URL (for JSON responses). Cached, since a ticket's QR never changes. */
export async function qrDataUrl(ticketId: string, code: string): Promise<string> {
  const { data } = await cache.wrap(cacheKeys.ticketQr(ticketId), 60 * 60 * 24, () =>
    QRCode.toDataURL(qrPayload(code), { errorCorrectionLevel: 'M', margin: 2, width: 320 }),
  );
  return data;
}

/** QR as a PNG buffer (for the image endpoint). */
export function qrPng(code: string): Promise<Buffer> {
  return QRCode.toBuffer(qrPayload(code), { errorCorrectionLevel: 'M', margin: 2, width: 320 });
}
