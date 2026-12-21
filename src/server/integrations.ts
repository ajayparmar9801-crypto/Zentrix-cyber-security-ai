export interface ExternalSourceCheck {
  provider: string;
  status: 'checked_clean' | 'checked_flagged' | 'not_configured' | 'error';
  note: string;
}

export async function checkGoogleSafeBrowsing(url: string): Promise<ExternalSourceCheck> {
  const apiKey = process.env['GOOGLE_SAFE_BROWSING_API_KEY'];
  if (!apiKey) {
    return {
      provider: 'Google Safe Browsing',
      status: 'not_configured',
      note: 'API key not configured on server; skipped external lookup.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          client: { clientId: 'zentrix-cybershield-ai', clientVersion: '1.0.0' },
          threatInfo: {
            threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
            platformTypes: ['ANY_PLATFORM'],
            threatEntryTypes: ['URL'],
            threatEntries: [{ url }],
          },
        }),
      },
    );
    clearTimeout(timer);
    if (!resp.ok) {
      return {
        provider: 'Google Safe Browsing',
        status: 'error',
        note: `Lookup returned HTTP ${resp.status}.`,
      };
    }
    const data = (await resp.json()) as { matches?: Array<{ threatType?: string }> };
    if (data.matches && data.matches.length > 0) {
      const types = data.matches.map((m) => m.threatType || 'THREAT').join(', ');
      return {
        provider: 'Google Safe Browsing',
        status: 'checked_flagged',
        note: `Flagged for: ${types}.`,
      };
    }
    return {
      provider: 'Google Safe Browsing',
      status: 'checked_clean',
      note: 'No active threat matches returned at inspection time.',
    };
  } catch {
    return {
      provider: 'Google Safe Browsing',
      status: 'error',
      note: 'External threat lookup timed out or failed.',
    };
  }
}

export async function checkVirusTotalHash(sha256Hash: string): Promise<ExternalSourceCheck> {
  const apiKey = process.env['VIRUSTOTAL_API_KEY'];
  if (!apiKey) {
    return {
      provider: 'VirusTotal',
      status: 'not_configured',
      note: 'API key not configured on server; skipped external hash lookup.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(`https://www.virustotal.com/api/v3/files/${encodeURIComponent(sha256Hash)}`, {
      method: 'GET',
      headers: { 'x-apikey': apiKey },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.status === 404) {
      return {
        provider: 'VirusTotal',
        status: 'checked_clean',
        note: 'File hash not previously cataloged in VirusTotal (unseen does not guarantee safety).',
      };
    }
    if (!resp.ok) {
      return {
        provider: 'VirusTotal',
        status: 'error',
        note: `Lookup returned HTTP ${resp.status}.`,
      };
    }
    const data = (await resp.json()) as {
      data?: { attributes?: { last_analysis_stats?: { malicious?: number; suspicious?: number } } };
    };
    const stats = data.data?.attributes?.last_analysis_stats;
    const malicious = stats?.malicious ?? 0;
    const suspicious = stats?.suspicious ?? 0;
    if (malicious > 0 || suspicious > 0) {
      return {
        provider: 'VirusTotal',
        status: 'checked_flagged',
        note: `Detected by ${malicious} malicious and ${suspicious} suspicious engine(s).`,
      };
    }
    return {
      provider: 'VirusTotal',
      status: 'checked_clean',
      note: '0 engines flagged this hash on last known scan.',
    };
  } catch {
    return {
      provider: 'VirusTotal',
      status: 'error',
      note: 'External VirusTotal lookup timed out or failed.',
    };
  }
}

export function getIntegrationAvailability() {
  return {
    geminiAi: Boolean(process.env['GEMINI_API_KEY']),
    googleSafeBrowsing: Boolean(process.env['GOOGLE_SAFE_BROWSING_API_KEY']),
    virusTotal: Boolean(process.env['VIRUSTOTAL_API_KEY']),
    razorpay: Boolean(process.env['RAZORPAY_KEY_ID'] && process.env['RAZORPAY_KEY_SECRET']),
    stripe: Boolean(process.env['STRIPE_SECRET_KEY']),
    whoisProvider: false,
    telecomLookup: false,
  };
}
