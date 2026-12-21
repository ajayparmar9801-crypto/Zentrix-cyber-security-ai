import { createSafeTargetLabel, redactSensitiveTokens, sha256 } from './sanitize.ts';

export type IdentifyKind = 'sms' | 'email' | 'link';

export interface IdentifySignal {
  name: string;
  status: 'pass' | 'warning' | 'risk' | 'info';
  detail: string;
}

export interface InstantIdentifyAnalysis {
  kind: IdentifyKind;
  indicatorHash: string;
  displayMask: string;
  heuristicScore: number;
  category: string;
  signals: IdentifySignal[];
  extractedUrls: string[];
  identityLabel: string;
  subLabel: string;
}

const URL_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'is.gd',
  'shorturl.at',
  'cutt.ly',
  'ow.ly',
  'buff.ly',
  'goo.gl',
  'rebrand.ly',
  'tiny.cc',
  's.id',
]);

const SUSPICIOUS_TLDS = new Set([
  'xyz',
  'top',
  'click',
  'zip',
  'mov',
  'loan',
  'support',
  'cam',
  'gq',
  'tk',
  'ml',
  'cf',
  'work',
  'rest',
  'shop',
  'icu',
  'buzz',
  'monster',
  'cfd',
]);

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'yahoo.in',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'rediffmail.com',
  'proton.me',
  'protonmail.com',
  'icloud.com',
  'aol.com',
]);

const BRAND_KEYWORDS = [
  'sbi',
  'hdfc',
  'icici',
  'axis',
  'kotak',
  'pnb',
  'bob',
  'canara',
  'paytm',
  'phonepe',
  'gpay',
  'upi',
  'npci',
  'rbi',
  'paypal',
  'amazon',
  'flipkart',
  'microsoft',
  'google',
  'apple',
  'netflix',
  'income-tax',
  'incometax',
  'aadhaar',
  'epfo',
  'indiapost',
  'fedex',
  'dhl',
  'bluedart',
  'kyc',
];

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s"'<>)]+/gi) || [];
  const cleaned = matches.map((u) => u.replace(/[.,;!?]+$/, ''));
  return Array.from(new Set(cleaned)).slice(0, 8);
}

function getHostnameSafe(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function analyzeSmsSpam(message: string, sender = ''): InstantIdentifyAnalysis {
  const sanitized = redactSensitiveTokens(message.trim());
  const cleanSender = redactSensitiveTokens(sender.trim());
  const lower = sanitized.toLowerCase();
  const extractedUrls = extractUrls(sanitized);
  const signals: IdentifySignal[] = [];

  let score = 8;
  let category = 'Unclassified SMS';

  // Sender pattern check (India DLT header vs random personal mobile number)
  const isDltHeader = /^[A-Z]{2}-[A-Z0-9]{4,8}$/i.test(cleanSender);
  const isPlainMobile = /^\+?91[\s-]?[6-9]\d{9}$|^[6-9]\d{9}$/.test(cleanSender.replace(/\s+/g, ''));

  if (cleanSender) {
    if (isDltHeader) {
      signals.push({
        name: 'Sender Header Format',
        status: 'info',
        detail: `Matches registered DLT-style SMS header (${cleanSender.toUpperCase()}). Still verify links and never share OTPs.`,
      });
    } else if (isPlainMobile) {
      score += 18;
      signals.push({
        name: 'Personal Mobile Sender',
        status: 'warning',
        detail: 'Message arrived from a standard 10-digit mobile number. Banks and utilities rarely send official alerts from personal numbers.',
      });
    }
  }

  // Bank / KYC / Electricity / PAN / Account-block lures
  if (/(kyc|pan\s*card|account\s*(will\s*be\s*)?(blocked|suspended|deactivated|frozen)|electricity\s*(power|bill|disconnect)|sim\s*(block|expire|kyc)|credit\s*card\s*(reward|points\s*expire|block))/i.test(lower)) {
    score += 34;
    category = 'Bank / KYC Scam SMS';
    signals.push({
      name: 'Account Threat / KYC Lure',
      status: 'risk',
      detail: 'Threatens account blockage, utility disconnection, or urgent KYC/PAN expiry—a hallmark of smishing scams.',
    });
  }

  // Digital arrest / courier / customs / police threats
  if (/(customs|parcel\s*seized|narcotics|digital\s*arrest|police\s*case|fir\s*registered|court\s*summon|challan\s*pending)/i.test(lower)) {
    score += 34;
    category = 'Impersonation / Threat Scam';
    signals.push({
      name: 'Legal or Courier Scare Tactic',
      status: 'risk',
      detail: 'Uses fear of legal action, fines, or seized parcels to pressure immediate clicks or calls.',
    });
  }

  // Job / task / lottery / investment scams
  if (/(work\s*from\s*home|part[\s-]?time\s*job|daily\s*(income|earning|payout)|like\s*(youtube\s*)?videos|telegram|won\s*(rs|inr|₹|\$|lottery|prize|jackpot)|guaranteed\s*return|double\s*your\s*money|instant\s*loan|approved\s*loan)/i.test(lower)) {
    score += 32;
    category = 'Scam Promo / Fake Job / Lottery';
    signals.push({
      name: 'High-Reward / Task Scam Keywords',
      status: 'risk',
      detail: 'Promises easy daily earnings, lottery prizes, or instant loans frequently used in prepaid task scams.',
    });
  }

  // OTP / UPI / Remote access app lures
  if (/(share\s*(your\s*)?otp|enter\s*(your\s*)?upi\s*pin|to\s*receive\s*(money|rs|₹|cashback)|collect\s*request|anydesk|teamviewer|rustdesk|quicksupport|apk\s*download|\.apk\b)/i.test(lower)) {
    score += 42;
    category = 'Financial / Remote-Access Fraud';
    signals.push({
      name: 'Credential / Remote-App Trap',
      status: 'risk',
      detail: 'References OTP/PIN sharing, fake cashback receipt, remote-control apps, or APK installs.',
    });
  }

  // Urgency wording
  if (/(urgent|immediately|last\s*chance|within\s*\d+\s*(hour|hr|min)|expires?\s*today|act\s*now|click\s*here)/i.test(lower)) {
    score += 14;
    signals.push({
      name: 'Artificial Urgency',
      status: 'warning',
      detail: 'Creates time pressure to stop you from verifying through official channels.',
    });
  }

  // Embedded links & shorteners
  if (extractedUrls.length > 0) {
    let hasShortener = false;
    let hasSuspiciousTld = false;
    let hasHttpOnly = false;
    for (const u of extractedUrls) {
      const host = getHostnameSafe(u);
      if (URL_SHORTENERS.has(host)) hasShortener = true;
      const tld = host.split('.').pop() || '';
      if (SUSPICIOUS_TLDS.has(tld)) hasSuspiciousTld = true;
      if (u.toLowerCase().startsWith('http://')) hasHttpOnly = true;
    }

    if (hasShortener) {
      score += 22;
      signals.push({
        name: 'Shortened Link Detected',
        status: 'risk',
        detail: 'Uses a URL shortener that hides the true destination website.',
      });
    }
    if (hasSuspiciousTld) {
      score += 24;
      signals.push({
        name: 'Suspicious Link Domain',
        status: 'risk',
        detail: 'Contains a high-risk top-level domain commonly abused for phishing.',
      });
    }
    if (hasHttpOnly) {
      score += 10;
      signals.push({
        name: 'Unencrypted HTTP Link',
        status: 'warning',
        detail: 'Link does not use HTTPS encryption.',
      });
    }
    if (!hasShortener && !hasSuspiciousTld) {
      score += 8;
      signals.push({
        name: 'Embedded Link Present',
        status: 'info',
        detail: `Found ${extractedUrls.length} link(s). Inspect them separately using Link Identifier before tapping.`,
      });
    }
  }

  if (signals.length === 0) {
    signals.push({
      name: 'No Strong Scam Patterns',
      status: 'pass',
      detail: 'No common SMS phishing phrases or risky shortened URLs matched automatically. Still stay cautious with unexpected requests.',
    });
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const indicatorKey = cleanSender ? `sms:${cleanSender.toLowerCase()}` : `sms:${sanitized.toLowerCase().slice(0, 180)}`;
  return {
    kind: 'sms',
    indicatorHash: sha256(indicatorKey),
    displayMask: createSafeTargetLabel('sms', cleanSender ? `${cleanSender}: ${sanitized}` : sanitized),
    heuristicScore: finalScore,
    category: finalScore >= 60 && category === 'Unclassified SMS' ? 'Spam SMS' : finalScore < 35 ? 'Standard / Low Risk' : category,
    signals,
    extractedUrls,
    identityLabel: cleanSender ? `SMS Sender: ${cleanSender}` : 'SMS Message Text',
    subLabel: extractedUrls.length > 0 ? `${extractedUrls.length} embedded link(s) extracted` : 'OTP & sensitive digits automatically redacted',
  };
}

export function analyzeEmailIdentity(params: {
  sender: string;
  replyTo?: string;
  subject?: string;
  body?: string;
}): InstantIdentifyAnalysis {
  const senderRaw = redactSensitiveTokens(params.sender.trim());
  const replyRaw = redactSensitiveTokens((params.replyTo || '').trim());
  const subjectRaw = redactSensitiveTokens((params.subject || '').trim());
  const bodyRaw = redactSensitiveTokens((params.body || '').trim());
  const signals: IdentifySignal[] = [];

  const senderEmailMatch = senderRaw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const senderEmail = senderEmailMatch ? senderEmailMatch[0].toLowerCase() : senderRaw.toLowerCase();
  const senderDomain = senderEmail.includes('@') ? senderEmail.split('@')[1] : senderEmail.replace(/[^a-z0-9.-]/g, '');
  const displayNamePart = senderRaw.replace(/<[^>]+>/, '').replace(senderEmailMatch?.[0] || '', '').trim().toLowerCase();

  const replyMatch = replyRaw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const replyDomain = replyMatch ? replyMatch[0].split('@')[1].toLowerCase() : '';

  const extractedUrls = extractUrls(`${subjectRaw} ${bodyRaw}`);
  let score = 8;
  let category = 'Email Sender Check';

  if (!senderDomain || !senderDomain.includes('.')) {
    signals.push({
      name: 'Invalid / Incomplete Sender Address',
      status: 'warning',
      detail: 'Could not extract a full sender email domain. Provide the full From email address for best accuracy.',
    });
    score += 12;
  } else {
    const tld = senderDomain.split('.').pop() || '';
    if (senderDomain.includes('xn--')) {
      score += 42;
      category = 'Lookalike Homograph Phishing';
      signals.push({
        name: 'Punycode / Lookalike Domain',
        status: 'risk',
        detail: `Domain (${senderDomain}) uses internationalized punycode encoding often used to impersonate trusted brands.`,
      });
    }
    if (SUSPICIOUS_TLDS.has(tld)) {
      score += 28;
      category = 'Suspicious Email Domain';
      signals.push({
        name: 'High-Risk Domain Extension',
        status: 'risk',
        detail: `Sender uses .${tld}, a TLD frequently associated with spam and phishing campaigns.`,
      });
    }
    if ((senderDomain.match(/-/g) || []).length >= 2) {
      score += 16;
      signals.push({
        name: 'Hyphenated Domain Pattern',
        status: 'warning',
        detail: `Multiple hyphens in "${senderDomain}" can indicate a spoofed lookalike domain.`,
      });
    }
    if (FREE_EMAIL_DOMAINS.has(senderDomain)) {
      const claimsBrand = BRAND_KEYWORDS.some(
        (b) => displayNamePart.includes(b) || subjectRaw.toLowerCase().includes(b),
      ) || /\b(ceo|hr|billing|support|security|admin|helpdesk|payroll|bank|government)\b/i.test(`${displayNamePart} ${subjectRaw}`);
      if (claimsBrand) {
        score += 36;
        category = 'Brand / Executive Spoofing';
        signals.push({
          name: 'Free Webmail Impersonation',
          status: 'risk',
          detail: `Claims official/brand identity while sending from free webmail (${senderDomain}).`,
        });
      } else {
        signals.push({
          name: 'Free Webmail Provider',
          status: 'info',
          detail: `Sent from ${senderDomain}. Verify corporate or financial requests independently.`,
        });
      }
    } else {
      signals.push({
        name: 'Sender Domain Extracted',
        status: 'info',
        detail: `Inspecting domain: ${senderDomain}.`,
      });
    }
  }

  if (replyDomain && senderDomain && replyDomain !== senderDomain) {
    score += 38;
    category = 'Reply-To Spoofing / BEC';
    signals.push({
      name: 'Reply-To Domain Mismatch',
      status: 'risk',
      detail: `From (${senderDomain}) differs from Reply-To (${replyDomain}). Replies would go to a different organization.`,
    });
  } else if (replyDomain && senderDomain && replyDomain === senderDomain) {
    signals.push({
      name: 'Reply-To Alignment',
      status: 'pass',
      detail: `From and Reply-To both use ${senderDomain}.`,
    });
  }

  const combinedText = `${subjectRaw} ${bodyRaw}`.toLowerCase();
  if (/(verify\s*(your\s*)?(account|password|kyc)|password\s*(expir|reset)|wire\s*transfer|urgent\s*invoice|gift\s*card|suspended|unusual\s*sign[\s-]?in|click\s*immediately)/i.test(combinedText)) {
    score += 24;
    if (category === 'Email Sender Check') category = 'Phishing Email Pattern';
    signals.push({
      name: 'Phishing Subject / Body Cues',
      status: 'risk',
      detail: 'Contains credential-reset, urgent invoice, or account-suspension language commonly used in email phishing.',
    });
  }

  if (extractedUrls.length > 0) {
    signals.push({
      name: 'Embedded Links Found',
      status: 'warning',
      detail: `Detected ${extractedUrls.length} link(s) inside the email. Check them safely in Link Identifier.`,
    });
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const hashKey = `email:${senderDomain || senderEmail}`;
  return {
    kind: 'email',
    indicatorHash: sha256(hashKey),
    displayMask: senderDomain ? senderEmail.replace(/^([^@]{2})[^@]*(@)/, '$1•••$2') : createSafeTargetLabel('email', senderRaw),
    heuristicScore: finalScore,
    category: finalScore < 35 ? 'Standard / Low Risk' : category,
    signals,
    extractedUrls,
    identityLabel: senderDomain ? `Email: ${senderDomain}` : 'Email Sender Check',
    subLabel: replyDomain ? `Reply-To domain: ${replyDomain}` : 'Header, spoofing & domain checks',
  };
}

export function analyzeLinkIdentity(rawUrlInput: string): InstantIdentifyAnalysis {
  let candidate = rawUrlInput.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  const signals: IdentifySignal[] = [];
  let score = 6;
  let category = 'Website Link Check';
  let parsed: URL;

  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Please enter a valid URL or domain name (e.g., https://example.com).');
  }

  const hostname = parsed.hostname.toLowerCase();
  const fullPath = `${parsed.pathname}${parsed.search}`.toLowerCase();
  const tld = hostname.split('.').pop() || '';
  const hasExplicitHttp = rawUrlInput.trim().toLowerCase().startsWith('http://');

  if (hasExplicitHttp) {
    score += 20;
    signals.push({
      name: 'Unencrypted HTTP Scheme',
      status: 'warning',
      detail: 'URL uses http:// without TLS encryption. Avoid entering logins or payments.',
    });
  } else {
    signals.push({
      name: 'HTTPS Scheme',
      status: 'pass',
      detail: 'Uses https:// scheme (note: phishing sites can also use HTTPS certificates).',
    });
  }

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
    score += 45;
    category = 'IP-Address Phishing Link';
    signals.push({
      name: 'Raw IP Address Hostname',
      status: 'risk',
      detail: `Points directly to IP address (${hostname}) instead of a recognizable domain name.`,
    });
  }

  if (rawUrlInput.includes('@')) {
    score += 42;
    category = 'URL Obfuscation Attack';
    signals.push({
      name: '@ Symbol Trick',
      status: 'risk',
      detail: 'Contains "@" inside the URL to disguise the true destination domain after the @ sign.',
    });
  }

  if (hostname.includes('xn--')) {
    score += 44;
    category = 'Lookalike Homograph Domain';
    signals.push({
      name: 'Punycode / Homograph Domain',
      status: 'risk',
      detail: `Hostname (${hostname}) uses xn-- encoding that can mimic legitimate letters.`,
    });
  }

  if (URL_SHORTENERS.has(hostname)) {
    score += 26;
    category = 'Masked Shortened Link';
    signals.push({
      name: 'URL Shortener Service',
      status: 'warning',
      detail: `${hostname} hides the final landing domain. Use Deep URL Scan to inspect redirects safely.`,
    });
  }

  if (SUSPICIOUS_TLDS.has(tld)) {
    score += 26;
    if (category === 'Website Link Check') category = 'High-Risk Domain Link';
    signals.push({
      name: 'Suspicious Top-Level Domain',
      status: 'risk',
      detail: `Uses .${tld}, a domain extension heavily abused by disposable scam sites.`,
    });
  }

  const labelParts = hostname.split('.');
  if (labelParts.length >= 4 && !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    score += 18;
    signals.push({
      name: 'Deep Subdomain Nesting',
      status: 'warning',
      detail: `Contains ${labelParts.length} domain levels (${hostname}), often used to hide the true root domain.`,
    });
  }

  const rootDomain = labelParts.length >= 2 ? labelParts.slice(-2).join('.') : hostname;
  const brandInSubOrPath = BRAND_KEYWORDS.find((b) => {
    const inSub = hostname.replace(rootDomain, '').includes(b);
    const inHyphenated = rootDomain.includes(`${b}-`) || rootDomain.includes(`-${b}`);
    return inSub || inHyphenated;
  });
  if (brandInSubOrPath) {
    score += 36;
    category = 'Brand Impersonation Phishing';
    signals.push({
      name: 'Possible Brand Lookalike',
      status: 'risk',
      detail: `Keyword "${brandInSubOrPath}" appears in a subdomain or hyphenated root (${hostname}). Verify on the brand's official domain.`,
    });
  }

  if (/\.(apk|exe|bat|cmd|scr|msi|ps1|zip|rar)(\?|$)/i.test(fullPath)) {
    score += 34;
    category = 'Suspicious Download Link';
    signals.push({
      name: 'Direct Executable / APK Download',
      status: 'risk',
      detail: 'Link points directly to an installer or archive file. Do not install APKs or executables from unknown links.',
    });
  }

  if (/\/(login|signin|verify|kyc|update|refund|otp|upi|claim|reward|bank|secure)/i.test(fullPath)) {
    score += 14;
    signals.push({
      name: 'Sensitive Action Path',
      status: 'warning',
      detail: 'URL path references login, verification, KYC, refund, or payment actions.',
    });
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const normalizedForHash = `${hostname}${parsed.pathname}`.toLowerCase();
  return {
    kind: 'link',
    indicatorHash: sha256(`url:${normalizedForHash}`),
    displayMask: createSafeTargetLabel('url', parsed.href),
    heuristicScore: finalScore,
    category: finalScore < 30 ? 'No Obvious Structural Risk' : category,
    signals,
    extractedUrls: [parsed.href],
    identityLabel: hostname,
    subLabel: parsed.pathname && parsed.pathname !== '/' ? `Path: ${parsed.pathname.slice(0, 60)}` : `Root domain: ${rootDomain}`,
  };
}
