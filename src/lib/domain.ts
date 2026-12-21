export type LanguageCode = 'en' | 'hi' | 'gu';

export type ScanType =
  | 'url'
  | 'sms'
  | 'email'
  | 'qr'
  | 'upi'
  | 'phone'
  | 'file'
  | 'device'
  | 'job'
  | 'investment'
  | 'social';

export type RiskLevel = 'low' | 'moderate' | 'high' | 'critical' | 'insufficient_evidence';

export type PlanCode = 'FREE' | 'PERSONAL_PRO' | 'BUSINESS' | 'ENTERPRISE';

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  audience: string;
  priceInrMonthly: number | null;
  priceUsdMonthly: number | null;
  monthlyScanLimit: number;
  features: string[];
  limits: {
    workspaces: string;
    teamMembers: string;
    apiAccess: string;
    reports: string;
    assistantLanguages: string;
  };
}

export const PLAN_CATALOG: PlanDefinition[] = [
  {
    code: 'FREE',
    name: 'Basic',
    audience: 'For individuals checking daily callers, SMS, emails & links',
    priceInrMonthly: 0,
    priceUsdMonthly: 0,
    monthlyScanLimit: 25,
    features: [
      '25 full scans per month across URL, SMS, QR, and email',
      'Instant Caller ID, SMS Spam, Email & Link Identifier',
      'Community spam reporting & TRAI 140/160 series lookup',
      'Multilingual AI assistant (English, Hindi, Gujarati)',
    ],
    limits: {
      workspaces: '1 personal workspace',
      teamMembers: '1 seat',
      apiAccess: 'Not included',
      reports: 'Standard summary',
      assistantLanguages: 'EN, HI, GU',
    },
  },
  {
    code: 'PERSONAL_PRO',
    name: 'Pro',
    audience: 'Full Truecaller-style spam protection for individuals & families',
    priceInrMonthly: 49,
    priceUsdMonthly: 1,
    monthlyScanLimit: 300,
    features: [
      '300 scans per month with priority AI analysis',
      'Truecaller-style SMS, Email, Link & Incoming Call Identifier',
      'Downloadable spam blocklist (JSON/CSV) & PDF reports',
      'UPI, job offer, investment, QR & device folder audits',
    ],
    limits: {
      workspaces: '1 personal workspace',
      teamMembers: '1 seat',
      apiAccess: 'Not included',
      reports: 'Full PDF reports',
      assistantLanguages: 'EN, HI, GU',
    },
  },
  {
    code: 'BUSINESS',
    name: 'Business',
    audience: 'For SMEs, e-commerce teams, and schools',
    priceInrMonthly: 1499,
    priceUsdMonthly: 24,
    monthlyScanLimit: 2500,
    features: [
      '2,500 shared organization scans per month',
      'Multi-member workspaces with role permissions',
      'Shared reports, audit logs, and team alerts',
      'REST API key provisioning & usage tracking',
    ],
    limits: {
      workspaces: 'Up to 5 workspaces',
      teamMembers: 'Up to 25 seats',
      apiAccess: 'Included (hashed keys)',
      reports: 'PDF + audit exports',
      assistantLanguages: 'EN, HI, GU',
    },
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    audience: 'For banks, fintechs, and large institutions',
    priceInrMonthly: null,
    priceUsdMonthly: null,
    monthlyScanLimit: 25000,
    features: [
      'Custom scan quotas and dedicated SLAs',
      'Custom threat intelligence feed connectors',
      'Organization-wide security governance controls',
      'Dedicated onboarding and compliance reporting',
    ],
    limits: {
      workspaces: 'Unlimited',
      teamMembers: 'Custom',
      apiAccess: 'High-volume custom',
      reports: 'Custom executive PDF',
      assistantLanguages: 'EN, HI, GU + custom',
    },
  },
];

export const TRAINING_MODULES = [
  {
    id: 'upi-collect-vs-pay',
    title: 'UPI Collect Requests vs. Receiving Money',
    category: 'Payment Fraud',
    duration: '4 min',
    question: 'A buyer on a classifieds site sends a QR code and asks you to scan it and enter your UPI PIN to receive ₹8,500. What should you do?',
    options: [
      'Scan the QR code and enter your PIN to confirm receipt',
      'Decline immediately—entering a UPI PIN always sends money out, never receives it',
      'Scan with half the amount first to test the buyer',
    ],
    correctIndex: 1,
    explanation: 'You never need to enter a UPI PIN or scan a QR code to receive money. Fraudsters abuse UPI collect requests and payment QRs to drain accounts.',
  },
  {
    id: 'lookalike-domains',
    title: 'Spotting Lookalike Phishing Domains',
    category: 'Web Phishing',
    duration: '5 min',
    question: 'Which URL is most suspicious when claiming to be a major bank KYC verification portal?',
    options: [
      'https://netbanking.example-bank.com/login',
      'https://example-bank-kyc-update-alert.xyz/verify',
      'https://www.example-bank.com/security',
    ],
    correctIndex: 1,
    explanation: 'Phishing sites often insert brand names as subdomains or hyphenated prefixes on cheap, newly registered TLDs like .xyz, .top, or .click.',
  },
  {
    id: 'job-offer-task-scams',
    title: 'Fake Job & Prepaid Task Scams',
    category: 'Social Engineering',
    duration: '4 min',
    question: 'A WhatsApp recruiter offers ₹5,000/day for liking videos, pays ₹150 initially, then asks for a ₹3,000 "refundable task deposit." What is happening?',
    options: [
      'A legitimate employer payroll verification deposit',
      'A classic prepaid task scam using small early payouts to build false trust',
      'A standard platform onboarding fee',
    ],
    correctIndex: 1,
    explanation: 'Legitimate employers never ask candidates to send money to unlock jobs, commissions, or salary releases. Early small payouts are bait.',
  },
  {
    id: 'email-reply-to-mismatch',
    title: 'Email Header & Reply-To Mismatch',
    category: 'Email Security',
    duration: '5 min',
    question: 'An urgent invoice email displays "CEO Office" as the sender name, but the Reply-To address points to an unrelated free webmail domain. What is the safest step?',
    options: [
      'Process the wire transfer quickly before the deadline',
      'Verify directly through an independent known phone number or internal chat',
      'Reply to the email asking if it is genuine',
    ],
    correctIndex: 1,
    explanation: 'Business Email Compromise (BEC) relies on display-name spoofing and artificial urgency. Always confirm payment changes out-of-band.',
  },
  {
    id: 'qr-tampering-public',
    title: 'Public QR Code Overlays & Tampering',
    category: 'QR Safety',
    duration: '3 min',
    question: 'Before paying at a parking kiosk or shop, you notice a sticker QR pasted loosely over the printed board. What should you do?',
    options: [
      'Pay anyway if the app opens cleanly',
      'Inspect the payee name with the merchant and verify the sticker wasn’t placed fraudulently',
      'Scan it twice to compare hashes',
    ],
    correctIndex: 1,
    explanation: 'Attackers paste fraudulent QR stickers over legitimate merchant codes to divert payments. Always confirm the displayed recipient name before authorizing.',
  },
];

export const ROADMAP_PHASES = [
  {
    phase: 'Phase 1',
    title: 'MVP Core Protection',
    status: 'Live',
    items: [
      'Responsive landing page and dark command UI',
      'URL, SMS/WhatsApp, Email, QR, UPI, and Phone scanners',
      'AI risk scoring (0–100) with transparent evidence',
      'Persistent scan history and alerts in PostgreSQL',
    ],
  },
  {
    phase: 'Phase 2',
    title: 'AI Intelligence & Reports',
    status: 'Live',
    items: [
      'Multilingual AI Security Assistant (EN, HI, GU)',
      'Downloadable branded PDF security reports',
      'Optional Google Safe Browsing & VirusTotal hooks',
      'Safe client-side file hash inspection',
    ],
  },
  {
    phase: 'Phase 3',
    title: 'Business SaaS & Governance',
    status: 'Live',
    items: [
      'Multi-member workspaces with role permissions',
      'Hashed business API keys and audit logs',
      'Employee phishing awareness training module',
      'Restricted super-admin governance dashboard',
    ],
  },
  {
    phase: 'Phase 4',
    title: 'Monetization & Billing',
    status: 'Gateway Ready',
    items: [
      'Subscription tier architecture & monthly scan quotas',
      'Razorpay (India) server-side verification hook',
      'Stripe (International) server-side verification hook',
      'Automated invoice history upon verified payment',
    ],
  },
  {
    phase: 'Phase 5',
    title: 'Global Expansion',
    status: 'Planned',
    items: [
      'Browser protection extension (real-time link guard)',
      'Native Android & iOS companion apps',
      'Regional threat intelligence feed partnerships',
      'Additional regional and international languages',
    ],
  },
];

export function getRiskLabel(level: string): string {
  switch (level) {
    case 'critical':
      return 'Critical Risk';
    case 'high':
      return 'High Risk';
    case 'moderate':
      return 'Moderate Risk';
    case 'low':
      return 'Low Observed Risk';
    case 'insufficient_evidence':
      return 'Insufficient Evidence';
    default:
      return 'Pending Review';
  }
}

export function getRiskColorClasses(level: string): {
  text: string;
  bar: string;
  surface: string;
  border: string;
} {
  switch (level) {
    case 'critical':
      return {
        text: 'text-red-400',
        bar: 'bg-red-500',
        surface: 'bg-red-950/35',
        border: 'border-red-500/30',
      };
    case 'high':
      return {
        text: 'text-orange-400',
        bar: 'bg-orange-500',
        surface: 'bg-orange-950/30',
        border: 'border-orange-500/30',
      };
    case 'moderate':
      return {
        text: 'text-amber-400',
        bar: 'bg-amber-500',
        surface: 'bg-amber-950/30',
        border: 'border-amber-500/30',
      };
    case 'low':
      return {
        text: 'text-emerald-400',
        bar: 'bg-emerald-500',
        surface: 'bg-emerald-950/25',
        border: 'border-emerald-500/30',
      };
    default:
      return {
        text: 'text-cyan-300',
        bar: 'bg-cyan-500',
        surface: 'bg-cyan-950/25',
        border: 'border-cyan-500/30',
      };
  }
}
