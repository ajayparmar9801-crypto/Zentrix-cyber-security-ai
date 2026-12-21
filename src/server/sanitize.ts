import crypto from 'node:crypto';

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Redacts potential OTPs, payment card numbers, CVVs, passwords, and long tokens
 * so sensitive user data is minimized before storage or summary generation.
 */
export function redactSensitiveTokens(raw: string): string {
  return raw
    // Card-like sequences (13-19 digits with optional spaces/hyphens)
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[REDACTED_CARD]')
    // 4-8 digit OTP hints near OTP/code/pin keywords
    .replace(/\b(otp|code|pin|passcode|cvv)\s*[:=-]?\s*(\d{3,8})\b/gi, '$1: [REDACTED]')
    // Password assignments
    .replace(/\b(password|passwd|pwd)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    // Aadhaar-like 12 digit spacing
    .replace(/\b\d{4}\s\d{4}\s\d{4}\b/g, '[REDACTED_ID]');
}

export function createSafeTargetLabel(scanType: string, rawInput: string): string {
  const cleaned = redactSensitiveTokens(rawInput.replace(/\s+/g, ' ').trim());
  if (scanType === 'url') {
    try {
      const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
      const u = new URL(candidate);
      const pathShort = u.pathname.length > 28 ? `${u.pathname.slice(0, 28)}…` : u.pathname;
      return `${u.hostname}${pathShort}`;
    } catch {
      return cleaned.slice(0, 64);
    }
  }
  if (scanType === 'phone') {
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length >= 6) {
      return `${digits.slice(0, 3)}••••${digits.slice(-3)}`;
    }
    return cleaned.slice(0, 32);
  }
  return cleaned.length > 72 ? `${cleaned.slice(0, 72)}…` : cleaned;
}

export function parseUpiUri(raw: string): {
  isUpi: boolean;
  pa: string | null;
  pn: string | null;
  am: string | null;
  cu: string | null;
  mc: string | null;
  tn: string | null;
  mode: string | null;
  warnings: string[];
} {
  const trimmed = raw.trim();
  const warnings: string[] = [];

  if (trimmed.toLowerCase().startsWith('upi://')) {
    try {
      const u = new URL(trimmed);
      const pa = u.searchParams.get('pa');
      const pn = u.searchParams.get('pn');
      const am = u.searchParams.get('am');
      const cu = u.searchParams.get('cu');
      const mc = u.searchParams.get('mc');
      const tn = u.searchParams.get('tn');
      const mode = u.searchParams.get('mode');

      if (!pa) warnings.push('Missing payee VPA (pa) parameter.');
      if (am && Number(am) > 0) {
        warnings.push(`Pre-filled debit amount of ${am} ${cu || 'INR'}. Remember: entering your UPI PIN always sends money out.`);
      }
      if (!mc || mc === '0000') {
        warnings.push('Individual/unverified merchant category code (no verified business merchant code).');
      }
      if (tn && /refund|cashback|receive|lottery|kyc|prize|reward/i.test(tn)) {
        warnings.push(`Suspicious transaction note ("${tn.slice(0, 40)}") referencing refund/reward/KYC lures.`);
      }
      if (pa && /refund|cashback|kyc|support|helpdesk|claim|reward/i.test(pa)) {
        warnings.push('Payee handle contains lure keywords (refund/kyc/support/claim).');
      }
      return { isUpi: true, pa, pn, am, cu, mc, tn, mode, warnings };
    } catch {
      return {
        isUpi: true,
        pa: null,
        pn: null,
        am: null,
        cu: null,
        mc: null,
        tn: null,
        mode: null,
        warnings: ['Malformed UPI URI syntax detected.'],
      };
    }
  }

  // Raw VPA check (example@bank)
  const vpaMatch = trimmed.match(/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/);
  if (vpaMatch) {
    if (/refund|cashback|kyc|support|helpdesk|claim|reward|lottery|customercare/i.test(trimmed)) {
      warnings.push('UPI handle uses impersonation or refund-lure keywords.');
    }
    return {
      isUpi: true,
      pa: trimmed,
      pn: null,
      am: null,
      cu: null,
      mc: null,
      tn: null,
      mode: null,
      warnings,
    };
  }

  return {
    isUpi: false,
    pa: null,
    pn: null,
    am: null,
    cu: null,
    mc: null,
    tn: null,
    mode: null,
    warnings: [],
  };
}

export function generateApiKeyPair(): { rawKey: string; prefix: string; hash: string } {
  const randomPart = crypto.randomBytes(24).toString('base64url');
  const rawKey = `zcs_live_${randomPart}`;
  const prefix = rawKey.slice(0, 16);
  const hash = sha256(rawKey);
  return { rawKey, prefix, hash };
}
