import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';

export interface TlsInspectionResult {
  checked: boolean;
  valid: boolean | null;
  protocol: string | null;
  issuer: string | null;
  subject: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  error: string | null;
}

export interface UrlInspectionEvidence {
  normalizedUrl: string;
  hostname: string;
  protocol: string;
  port: number;
  resolvedIps: string[];
  heuristics: Array<{ name: string; status: 'pass' | 'warning' | 'risk' | 'info'; detail: string }>;
  tls: TlsInspectionResult;
  httpStatus: number | null;
  redirectChain: string[];
  securityHeaders: Record<string, string | null>;
  fetchError: string | null;
  ssrfBlocked: boolean;
  ssrfReason: string | null;
}

const SUSPICIOUS_TLDS = new Set([
  'xyz', 'top', 'click', 'link', 'work', 'gq', 'ml', 'cf', 'tk', 'ga', 'buzz',
  'icu', 'rest', 'cam', 'monster', 'loan', 'zip', 'mov', 'support', 'help', 'live',
]);

const BRAND_KEYWORDS = [
  'sbi', 'hdfc', 'icici', 'axis', 'paytm', 'phonepe', 'gpay', 'google', 'amazon',
  'flipkart', 'apple', 'microsoft', 'paypal', 'netflix', 'whatsapp', 'instagram',
  'aadhaar', 'uidai', 'incometax', 'epfo', 'rbi', 'npci', 'upi', 'kyc', 'binance',
];

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // Current network
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
  if (a === 127) return true; // Loopback
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    const v4 = lower.slice('::ffff:'.length);
    if (net.isIPv4(v4)) return isPrivateOrReservedIpv4(v4);
    return true;
  }
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // Link-local
  }
  if (lower.startsWith('ff')) return true; // Multicast
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local') || lower.endsWith('.internal')) {
    return true;
  }
  if (lower === 'metadata.google.internal' || lower === 'metadata') {
    return true;
  }
  return false;
}

async function resolveAndValidateHost(hostname: string): Promise<{ allowed: boolean; ips: string[]; reason?: string }> {
  if (isBlockedHostname(hostname)) {
    return { allowed: false, ips: [], reason: 'Access to internal or loopback hostnames is blocked for safety.' };
  }
  const literalType = net.isIP(hostname.replace(/^\[|\]$/g, ''));
  if (literalType !== 0) {
    const clean = hostname.replace(/^\[|\]$/g, '');
    if (isBlockedIp(clean)) {
      return { allowed: false, ips: [clean], reason: 'Private, loopback, or cloud metadata IP addresses are blocked.' };
    }
    return { allowed: true, ips: [clean] };
  }
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    const ips = records.map((r) => r.address);
    if (ips.length === 0) {
      return { allowed: false, ips: [], reason: 'Domain did not resolve to any public IP address.' };
    }
    for (const ip of ips) {
      if (isBlockedIp(ip)) {
        return {
          allowed: false,
          ips,
          reason: `Domain resolved to a restricted network address (${ip}) and was blocked.`,
        };
      }
    }
    return { allowed: true, ips };
  } catch {
    return { allowed: false, ips: [], reason: 'DNS resolution failed or domain does not exist.' };
  }
}

async function inspectTlsCertificate(hostname: string, ip: string, port: number): Promise<TlsInspectionResult> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: ip,
        port,
        servername: hostname,
        rejectUnauthorized: false,
        timeout: 4500,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const authorized = socket.authorized;
          const protocol = socket.getProtocol() || null;
          socket.end();

          if (!cert || Object.keys(cert).length === 0) {
            resolve({
              checked: true,
              valid: false,
              protocol,
              issuer: null,
              subject: null,
              validFrom: null,
              validTo: null,
              daysRemaining: null,
              error: 'No TLS certificate presented by host.',
            });
            return;
          }

          const validToDate = cert.valid_to ? new Date(cert.valid_to) : null;
          const daysRemaining = validToDate
            ? Math.floor((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : null;
          const pickStr = (val: string | string[] | undefined): string =>
            Array.isArray(val) ? val.join(', ') : val || '';
          const issuerStr = cert.issuer ? pickStr(cert.issuer.O) || pickStr(cert.issuer.CN) : '';
          const subjectStr = cert.subject ? pickStr(cert.subject.CN) || pickStr(cert.subject.O) : '';

          resolve({
            checked: true,
            valid: Boolean(authorized && (daysRemaining === null || daysRemaining >= 0)),
            protocol,
            issuer: issuerStr || null,
            subject: subjectStr || null,
            validFrom: cert.valid_from || null,
            validTo: cert.valid_to || null,
            daysRemaining,
            error: authorized ? null : String(socket.authorizationError || 'Certificate chain not trusted'),
          });
        } catch (err) {
          socket.destroy();
          resolve({
            checked: true,
            valid: null,
            protocol: null,
            issuer: null,
            subject: null,
            validFrom: null,
            validTo: null,
            daysRemaining: null,
            error: err instanceof Error ? err.message : 'TLS inspection error',
          });
        }
      },
    );

    socket.on('timeout', () => {
      socket.destroy();
      resolve({
        checked: true,
        valid: null,
        protocol: null,
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        error: 'TLS connection timed out',
      });
    });

    socket.on('error', (err) => {
      resolve({
        checked: true,
        valid: null,
        protocol: null,
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        error: err.message || 'Could not establish TLS session',
      });
    });
  });
}

export function analyzeUrlHeuristics(parsed: URL): Array<{ name: string; status: 'pass' | 'warning' | 'risk' | 'info'; detail: string }> {
  const results: Array<{ name: string; status: 'pass' | 'warning' | 'risk' | 'info'; detail: string }> = [];
  const hostname = parsed.hostname.toLowerCase();
  const labels = hostname.split('.');
  const tld = labels[labels.length - 1] || '';

  if (parsed.protocol === 'https:') {
    results.push({ name: 'Transport Encryption', status: 'pass', detail: 'Uses HTTPS protocol (encrypted transport).' });
  } else {
    results.push({ name: 'Transport Encryption', status: 'risk', detail: 'Uses unencrypted HTTP protocol; data can be intercepted.' });
  }

  if (parsed.username || parsed.password) {
    results.push({ name: 'Embedded Credentials', status: 'risk', detail: 'URL contains embedded user@host syntax often used to spoof destinations.' });
  }

  if (net.isIP(hostname.replace(/^\[|\]$/g, '')) !== 0) {
    results.push({ name: 'IP-Literal Host', status: 'risk', detail: 'Uses a raw IP address instead of a verified domain name.' });
  }

  if (hostname.includes('xn--')) {
    results.push({ name: 'Punycode / Homograph', status: 'risk', detail: 'Uses internationalized punycode encoding (xn--), commonly abused for lookalike domains.' });
  }

  if (SUSPICIOUS_TLDS.has(tld)) {
    results.push({ name: 'Top-Level Domain', status: 'warning', detail: `Uses a high-abuse TLD (.${tld}) frequently observed in temporary phishing campaigns.` });
  } else {
    results.push({ name: 'Top-Level Domain', status: 'info', detail: `Standard domain suffix (.${tld}).` });
  }

  if (labels.length >= 4) {
    results.push({ name: 'Subdomain Depth', status: 'warning', detail: `Contains ${labels.length} domain labels, which can obscure the true registered domain.` });
  }

  const hyphenCount = (hostname.match(/-/g) || []).length;
  if (hyphenCount >= 3) {
    results.push({ name: 'Hyphenation Pattern', status: 'warning', detail: `Contains ${hyphenCount} hyphens in hostname; typical of impersonation URLs.` });
  }

  const matchedBrands = BRAND_KEYWORDS.filter((kw) => hostname.includes(kw));
  if (matchedBrands.length > 0) {
    results.push({
      name: 'Brand Keyword Presence',
      status: 'warning',
      detail: `Contains sensitive brand/payment keyword(s): ${matchedBrands.join(', ')}. Verify exact official domain ownership.`,
    });
  }

  if (parsed.href.length > 140) {
    results.push({ name: 'URL Length', status: 'warning', detail: `Unusually long URL (${parsed.href.length} chars) which may hide redirects or tracking tokens.` });
  }

  const fullLower = parsed.href.toLowerCase();
  if (/login|signin|kyc|verify|update-account|suspended|unlock|claim-reward|free-gift/.test(fullLower)) {
    results.push({ name: 'Credential / Urgency Path', status: 'warning', detail: 'Path or query includes sensitive account verification or lure keywords.' });
  }

  return results;
}

export async function safelyInspectUrl(rawInput: string): Promise<UrlInspectionEvidence> {
  let candidate = rawInput.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Please enter a valid web URL (for example, https://example.com).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// web URLs are allowed for inspection.');
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  if (Number.isNaN(port) || port < 1 || port > 65535) {
    throw new Error('Invalid URL port specified.');
  }

  const heuristics = analyzeUrlHeuristics(parsed);
  const dnsCheck = await resolveAndValidateHost(parsed.hostname);

  const emptyTls: TlsInspectionResult = {
    checked: false,
    valid: null,
    protocol: null,
    issuer: null,
    subject: null,
    validFrom: null,
    validTo: null,
    daysRemaining: null,
    error: null,
  };

  if (!dnsCheck.allowed) {
    const isBlocked = Boolean(dnsCheck.reason && /blocked|restricted|private|loopback/i.test(dnsCheck.reason));
    return {
      normalizedUrl: parsed.href,
      hostname: parsed.hostname,
      protocol: parsed.protocol,
      port,
      resolvedIps: dnsCheck.ips,
      heuristics,
      tls: emptyTls,
      httpStatus: null,
      redirectChain: [parsed.href],
      securityHeaders: {},
      fetchError: dnsCheck.reason || 'Host could not be reached safely.',
      ssrfBlocked: isBlocked,
      ssrfReason: isBlocked ? dnsCheck.reason || null : null,
    };
  }

  const tlsResult =
    parsed.protocol === 'https:' && dnsCheck.ips[0]
      ? await inspectTlsCertificate(parsed.hostname, dnsCheck.ips[0], port)
      : emptyTls;

  // Manual redirect-safe HEAD request (max 3 hops, re-checking SSRF rules on every hop)
  const redirectChain: string[] = [parsed.href];
  let currentUrl = parsed;
  let httpStatus: number | null = null;
  let fetchError: string | null = null;
  const securityHeaders: Record<string, string | null> = {};

  for (let hop = 0; hop < 4; hop++) {
    const hopCheck = await resolveAndValidateHost(currentUrl.hostname);
    if (!hopCheck.allowed) {
      fetchError = hopCheck.reason || 'Redirect target blocked by network safety rules.';
      break;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const response = await fetch(currentUrl.href, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'ZentrixCyberShieldInspector/1.0',
        },
      });
      clearTimeout(timer);
      httpStatus = response.status;

      securityHeaders['strict-transport-security'] = response.headers.get('strict-transport-security');
      securityHeaders['content-security-policy'] = response.headers.get('content-security-policy') ? 'present' : null;
      securityHeaders['x-frame-options'] = response.headers.get('x-frame-options');
      securityHeaders['x-content-type-options'] = response.headers.get('x-content-type-options');

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        const nextUrl = new URL(location, currentUrl.href);
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
          fetchError = `Blocked unsafe redirect scheme (${nextUrl.protocol}).`;
          break;
        }
        redirectChain.push(nextUrl.href);
        currentUrl = nextUrl;
        continue;
      }
      break;
    } catch (err) {
      clearTimeout(timer);
      fetchError = err instanceof Error && err.name === 'AbortError'
        ? 'Host timed out during safe header inspection.'
        : 'Could not retrieve HTTP headers from host.';
      break;
    }
  }

  return {
    normalizedUrl: parsed.href,
    hostname: parsed.hostname,
    protocol: parsed.protocol,
    port,
    resolvedIps: dnsCheck.ips,
    heuristics,
    tls: tlsResult,
    httpStatus,
    redirectChain,
    securityHeaders,
    fetchError,
    ssrfBlocked: false,
    ssrfReason: null,
  };
}
