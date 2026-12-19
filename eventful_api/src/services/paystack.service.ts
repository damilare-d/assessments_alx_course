import crypto from 'crypto';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';

/**
 * Thin wrapper around the Paystack REST API.
 * Docs: https://paystack.com/docs/api/transaction/
 * Paystack amounts are in the lowest currency unit (kobo for NGN).
 */
export interface InitializeInput {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
}

export interface VerifyResult {
  status: string; // 'success' | 'failed' | 'abandoned' | 'ongoing' | ...
  amountKobo: number;
  currency: string;
  paidAt?: string;
  channel?: string;
  gatewayResponse?: string;
}

interface PaystackResponse<T> {
  status: boolean;
  message: string;
  data: T;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!env.paystack.secretKey) {
    throw new AppError(503, 'Payments are not configured (missing PAYSTACK_SECRET_KEY)');
  }
  let res: Response;
  try {
    res = await fetch(`${env.paystack.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${env.paystack.secretKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new AppError(502, 'Could not reach Paystack, please try again');
  }
  const body = (await res.json().catch(() => null)) as PaystackResponse<T> | null;
  if (!res.ok || !body?.status) {
    throw new AppError(502, `Paystack error: ${body?.message ?? res.statusText}`);
  }
  return body.data;
}

export const paystack = {
  async initializeTransaction(input: InitializeInput) {
    const data = await request<{ authorization_url: string; access_code: string; reference: string }>(
      '/transaction/initialize',
      {
        method: 'POST',
        body: JSON.stringify({
          email: input.email,
          amount: input.amountKobo,
          currency: 'NGN',
          reference: input.reference,
          callback_url: input.callbackUrl,
          metadata: input.metadata,
        }),
      },
    );
    return { authorizationUrl: data.authorization_url, accessCode: data.access_code, reference: data.reference };
  },

  async verifyTransaction(reference: string): Promise<VerifyResult> {
    const data = await request<{
      status: string;
      amount: number;
      currency: string;
      paid_at?: string;
      channel?: string;
      gateway_response?: string;
    }>(`/transaction/verify/${encodeURIComponent(reference)}`);
    return {
      status: data.status,
      amountKobo: data.amount,
      currency: data.currency,
      paidAt: data.paid_at,
      channel: data.channel,
      gatewayResponse: data.gateway_response,
    };
  },

  /** Full refund of a transaction. https://paystack.com/docs/api/refund/ */
  async refundTransaction(reference: string): Promise<{ status: string }> {
    const data = await request<{ status: string }>('/refund', {
      method: 'POST',
      body: JSON.stringify({ transaction: reference }),
    });
    return { status: data.status };
  },

  /** Paystack signs webhooks with HMAC-SHA512 of the raw body using the secret key. */
  verifyWebhookSignature(rawBody: Buffer | string | undefined, signature: string | undefined): boolean {
    if (!rawBody || !signature || !env.paystack.secretKey) return false;
    const expected = crypto.createHmac('sha512', env.paystack.secretKey).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },
};
