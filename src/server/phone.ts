import { sha256 } from './sanitize.ts';

export const CALLER_CATEGORIES = [
  'bank_kyc_scam',
  'telemarketer',
  'robocall',
  'courier_scam',
  'loan_harassment',
  'job_scam',
  'verified_business',
  'personal',
  'unknown',
] as const;

export type CallerCategory = (typeof CALLER_CATEGORIES)[number];

export interface NormalizedPhoneInfo {
  normalizedE164: string;
  phoneHash: string;
  maskedNumber: string;
  last4: string;
  countryCode: string;
  carrierHint: string;
  prefixRiskBaseline: number;
  prefixSignals: string[];
}

export function normalizeAndAnalyzePhone(rawInput: string, defaultCountry = 'IN'): NormalizedPhoneInfo {
  const trimmed = rawInput.trim();
  const hasPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');

  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    throw new Error('Please enter a valid phone number (7 to 15 digits).');
  }

  let countryCode = defaultCountry.toUpperCase();
  let normalizedDigits = digitsOnly;

  if (hasPlus) {
    if (digitsOnly.startsWith('91') && digitsOnly.length === 12) {
      countryCode = 'IN';
    } else if (digitsOnly.startsWith('1') && digitsOnly.length === 11) {
      countryCode = 'US';
    } else if (digitsOnly.startsWith('44') && digitsOnly.length >= 11) {
      countryCode = 'UK';
    } else {
      countryCode = 'INTL';
    }
  } else {
    if (defaultCountry === 'IN' && digitsOnly.length === 10) {
      normalizedDigits = `91${digitsOnly}`;
      countryCode = 'IN';
    } else if (defaultCountry === 'IN' && digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
      normalizedDigits = `91${digitsOnly.slice(1)}`;
      countryCode = 'IN';
    } else if (defaultCountry === 'IN' && (digitsOnly.startsWith('1800') || digitsOnly.startsWith('1860') || digitsOnly.startsWith('140') || digitsOnly.startsWith('160'))) {
      normalizedDigits = `91${digitsOnly}`;
      countryCode = 'IN';
    } else if (defaultCountry === 'US' && digitsOnly.length === 10) {
      normalizedDigits = `1${digitsOnly}`;
      countryCode = 'US';
    } else if (defaultCountry === 'UK' && digitsOnly.length === 10) {
      normalizedDigits = `44${digitsOnly}`;
      countryCode = 'UK';
    }
  }

  const normalizedE164 = `+${normalizedDigits}`;
  const phoneHash = sha256(`caller:${normalizedE164}`);
  const last4 = normalizedDigits.slice(-4);

  // Privacy-safe masked representation (+91 98••••4321)
  let maskedNumber = normalizedE164;
  if (normalizedDigits.startsWith('91') && normalizedDigits.length >= 10) {
    const local = normalizedDigits.slice(2);
    maskedNumber = `+91 ${local.slice(0, 2)}${'•'.repeat(Math.max(2, local.length - 6))}${local.slice(-4)}`;
  } else if (normalizedDigits.length >= 8) {
    maskedNumber = `+${normalizedDigits.slice(0, 3)} ${'•'.repeat(Math.max(2, normalizedDigits.length - 7))}${last4}`;
  }

  // Structural / numbering-plan heuristic inspection (no fabricated carrier ownership!)
  const prefixSignals: string[] = [];
  let carrierHint = 'Standard Numbering Plan';
  let prefixRiskBaseline = 10;

  if (normalizedDigits.startsWith('91140')) {
    carrierHint = 'TRAI 140 Series · Promotional Telemarketer';
    prefixRiskBaseline = 52;
    prefixSignals.push('Matches India TRAI 140 numbering series reserved for promotional telemarketing calls.');
  } else if (normalizedDigits.startsWith('91160')) {
    carrierHint = 'TRAI 160 Series · Transactional / BFSI';
    prefixRiskBaseline = 15;
    prefixSignals.push('Matches India TRAI 160 series designated for transactional bank, insurance, and government calls.');
  } else if (normalizedDigits.startsWith('911800') || normalizedDigits.startsWith('911860')) {
    carrierHint = 'India Toll-Free / Shared-Cost Helpline';
    prefixRiskBaseline = 18;
    prefixSignals.push('Toll-free/helpline prefix. Still verify official helpline numbers directly on bank or company websites.');
  } else if (normalizedDigits.startsWith('91') && normalizedDigits.length === 12) {
    const mobileFirst = normalizedDigits[2];
    if (['6', '7', '8', '9'].includes(mobileFirst)) {
      carrierHint = 'India Mobile Number Series';
      prefixRiskBaseline = 20;
      prefixSignals.push('Standard 10-digit Indian mobile format. Legitimate banks generally do not demand OTPs or KYC updates from personal mobile numbers.');
    } else {
      carrierHint = 'India Landline / Special Series';
      prefixRiskBaseline = 22;
    }
  } else if (/^(1800|1888|1877|1866|1855)/.test(normalizedDigits.replace(/^1/, '')) && countryCode === 'US') {
    carrierHint = 'North America Toll-Free Series';
    prefixRiskBaseline = 20;
    prefixSignals.push('Toll-free prefix; frequently spoofed by automated robocallers—verify caller identity independently.');
  } else {
    carrierHint = 'International Numbering Plan';
    prefixRiskBaseline = 32;
    prefixSignals.push('Unexpected international calls claiming to be local police, customs, or banks are a common impersonation scam pattern.');
  }

  // Repeated digit / synthetic pattern check
  if (/(\d)\1{5,}/.test(normalizedDigits)) {
    prefixRiskBaseline = Math.min(85, prefixRiskBaseline + 25);
    prefixSignals.push('Unusual repeating-digit pattern commonly seen in spoofed caller IDs.');
  }

  return {
    normalizedE164,
    phoneHash,
    maskedNumber,
    last4,
    countryCode,
    carrierHint,
    prefixRiskBaseline,
    prefixSignals,
  };
}

export function computeCallerSpamScore(params: {
  spamVotes: number;
  safeVotes: number;
  verified: boolean;
  prefixRiskBaseline: number;
}): number {
  const total = params.spamVotes + params.safeVotes;
  if (params.verified && params.spamVotes <= params.safeVotes) {
    return Math.max(0, Math.min(20, Math.round(params.spamVotes * 2)));
  }
  if (total === 0) {
    return params.prefixRiskBaseline;
  }
  const spamRatio = params.spamVotes / total;
  const confidenceWeight = Math.min(1, total / 5); // Ramp community weight quickly over first 5 votes
  const blended = params.prefixRiskBaseline * (1 - confidenceWeight) + spamRatio * 100 * confidenceWeight;
  return Math.max(0, Math.min(100, Math.round(blended)));
}

export function getCallerLabel(category: string): string {
  switch (category) {
    case 'bank_kyc_scam':
      return 'Bank / KYC Scam';
    case 'telemarketer':
      return 'Telemarketer';
    case 'robocall':
      return 'Robocall / Auto-Dialer';
    case 'courier_scam':
      return 'Courier / Parcel Scam';
    case 'loan_harassment':
      return 'Loan App Harassment';
    case 'job_scam':
      return 'Fake Job / Task Scam';
    case 'verified_business':
      return 'Verified Business';
    case 'personal':
      return 'Personal / Safe';
    default:
      return 'Unknown Caller';
  }
}
