import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  BadgeCheck,
  Bell,
  BellOff,
  ClipboardPaste,
  Download,
  Loader2,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';

interface CallerRecord {
  id: number | null;
  maskedNumber: string;
  last4: string;
  countryCode: string;
  displayName: string;
  category: string;
  categoryLabel?: string;
  spamScore: number;
  spamVotes: number;
  safeVotes: number;
  totalReports: number;
  verified: boolean;
  carrierHint: string;
  lastReportedAt: string | null;
}

interface LookupResponse {
  foundInManifest: boolean;
  caller: CallerRecord;
  prefixSignals: string[];
  myVote: { verdict: string; category: string; suggestedName: string; note: string } | null;
  recentNotes: Array<{ category: string; verdict: string; note: string; createdAt: string }>;
  aiInsight: { verdictTitle: string; summary: string; recommendations: string[] } | null;
  aiInsightNotice?: string | null;
  sourcesChecked: Array<{ provider: string; status: string; note: string }>;
}

const CATEGORY_OPTIONS = [
  { value: 'bank_kyc_scam', label: 'Bank / KYC Scam' },
  { value: 'telemarketer', label: 'Telemarketer / Promo' },
  { value: 'robocall', label: 'Robocall / Auto-Dialer' },
  { value: 'courier_scam', label: 'Courier / Parcel Scam' },
  { value: 'loan_harassment', label: 'Loan App Harassment' },
  { value: 'job_scam', label: 'Fake Job / Task Scam' },
  { value: 'verified_business', label: 'Business / Delivery' },
  { value: 'personal', label: 'Personal / Safe' },
  { value: 'unknown', label: 'Unknown' },
];

function getSpamTone(score: number, verified: boolean) {
  if (verified && score < 25) {
    return {
      verdict: 'NOT SPAM',
      headline: 'Verified Business — Safe to Answer',
      text: 'text-emerald-400',
      label: 'Verified Identity',
      ring: 'border-emerald-500/40 bg-emerald-950/20',
      banner: 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200',
    };
  }
  if (score >= 60) {
    return {
      verdict: 'LIKELY SPAM',
      headline: 'Warning: Likely Spam or Scam Call',
      text: 'text-red-400',
      label: 'High Spam Risk',
      ring: 'border-red-500/45 bg-red-950/25',
      banner: 'bg-red-950/70 border-red-500/50 text-red-100',
    };
  }
  if (score >= 40) {
    return {
      verdict: 'SUSPECTED SPAM',
      headline: 'Caution: Possible Telemarketer or Spam',
      text: 'text-amber-400',
      label: 'Suspected Spam',
      ring: 'border-amber-500/40 bg-amber-950/20',
      banner: 'bg-amber-950/60 border-amber-500/40 text-amber-100',
    };
  }
  return {
    verdict: 'UNKNOWN / LOW RISK',
    headline: 'No Spam Reports Found Yet',
    text: 'text-cyan-300',
    label: 'Low Reported Risk',
    ring: 'border-cyan-500/30 bg-cyan-950/15',
    banner: 'bg-cyan-950/45 border-cyan-500/30 text-cyan-100',
  };
}

function playSpamWarningChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(440, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.34);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // Audio playback blocked or unavailable
  }
}

const SCREENER_PREFS_KEY = 'zentrix_caller_screener_prefs_v1';

export function CallerIdView({
  language,
  initialPhone = '',
}: {
  language: LanguageCode;
  initialPhone?: string;
}) {
  const [phoneInput, setPhoneInput] = useState(initialPhone);
  const [countryCode, setCountryCode] = useState<'IN' | 'US' | 'UK' | 'INTL'>('IN');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<LookupResponse | null>(null);

  const [manifest, setManifest] = useState<CallerRecord[]>([]);
  const [manifestStats, setManifestStats] = useState({
    totalEntries: 0,
    highRiskCount: 0,
    verifiedCount: 0,
    totalReports: 0,
  });
  const [filter, setFilter] = useState<'all' | 'high_risk' | 'scam' | 'telemarketer' | 'verified'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingManifest, setLoadingManifest] = useState(true);
  const [manifestError, setManifestError] = useState<string | null>(null);

  // Report / Identify Caller form state
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportName, setReportName] = useState('');
  const [reportVerdict, setReportVerdict] = useState<'spam' | 'safe'>('spam');
  const [reportCategory, setReportCategory] = useState('bank_kyc_scam');
  const [reportNote, setReportNote] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  // Incoming Call Screener preferences (persisted in localStorage)
  const [screenerEnabled, setScreenerEnabled] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SCREENER_PREFS_KEY) || '{}');
      return saved.enabled !== false;
    } catch {
      return true;
    }
  });
  const [soundAlertEnabled, setSoundAlertEnabled] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SCREENER_PREFS_KEY) || '{}');
      return Boolean(saved.sound);
    } catch {
      return false;
    }
  });
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const [autoAiLookup, setAutoAiLookup] = useState(false);
  const [loadingAiInsight, setLoadingAiInsight] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<'json' | 'csv' | null>(null);
  const [screenerNotice, setScreenerNotice] = useState<string | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(
        SCREENER_PREFS_KEY,
        JSON.stringify({ enabled: screenerEnabled, sound: soundAlertEnabled }),
      );
    } catch {
      // ignore storage errors
    }
  }, [screenerEnabled, soundAlertEnabled]);

  const loadManifest = async (activeFilter = filter, q = searchQuery) => {
    setLoadingManifest(true);
    setManifestError(null);
    try {
      const params = new URLSearchParams();
      if (activeFilter !== 'all') params.set('filter', activeFilter);
      if (q.trim()) params.set('q', q.trim());
      const resp = await authFetch(`/api/callers?${params.toString()}`);
      const json = await readJsonResponse<{
        callers?: CallerRecord[];
        stats?: typeof manifestStats;
        error?: string;
      }>(resp);
      if (!resp.ok) {
        throw new Error(json.error || 'Could not load caller directory.');
      }
      setManifest(json.callers || []);
      if (json.stats) setManifestStats(json.stats);
    } catch (err) {
      setManifestError(err instanceof Error ? err.message : 'Unable to load caller directory.');
    } finally {
      setLoadingManifest(false);
    }
  };

  useEffect(() => {
    void loadManifest(filter, searchQuery);
  }, [filter]);

  useEffect(() => {
    if (initialPhone.trim()) {
      setPhoneInput(initialPhone.trim());
      void performLookup(initialPhone.trim(), false);
    }
  }, [initialPhone]);

  const notifyIfSpam = (result: LookupResponse) => {
    if (!screenerEnabled) return;
    if (result.caller.spamScore < 40) return;

    if (soundAlertEnabled && result.caller.spamScore >= 60) {
      playSpamWarningChime();
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const label = result.caller.spamScore >= 60 ? 'LIKELY SPAM' : 'SUSPECTED SPAM';
        new Notification(`${label}: ${result.caller.displayName}`, {
          body: `${result.caller.maskedNumber} · Spam Score ${result.caller.spamScore}/100 (${result.caller.categoryLabel || result.caller.category})`,
          tag: `zentrix-caller-${result.caller.last4}`,
        });
      } catch {
        // Notification blocked in iframe or unsupported context
      }
    }
  };

  const performLookup = async (rawNumber: string, includeAiInsight = autoAiLookup) => {
    if (!rawNumber.trim()) return;
    setLookingUp(true);
    setLookupError(null);
    setReportFeedback(null);
    setScreenerNotice(null);
    try {
      const resp = await authFetch('/api/callers/lookup', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: rawNumber.trim(),
          countryCode,
          language,
          includeAiInsight,
        }),
      });
      const json = await readJsonResponse<LookupResponse & { error?: string }>(resp);
      if (!resp.ok) throw new Error(json.error || 'Caller lookup failed.');
      setLookupResult(json);
      setReportName(json.foundInManifest ? json.caller.displayName : '');
      setReportCategory(json.foundInManifest ? json.caller.category : 'bank_kyc_scam');
      setReportVerdict(json.myVote?.verdict === 'safe' ? 'safe' : 'spam');
      setReportNote(json.myVote?.note || '');
      notifyIfSpam(json);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Unable to identify caller.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleRunAiInsight = async () => {
    if (!phoneInput.trim() || !lookupResult) return;
    setLoadingAiInsight(true);
    setLookupError(null);
    try {
      const resp = await authFetch('/api/callers/lookup', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: phoneInput.trim(),
          countryCode,
          language,
          includeAiInsight: true,
        }),
      });
      const json = await readJsonResponse<LookupResponse & { error?: string }>(resp);
      if (!resp.ok) throw new Error(json.error || 'AI analysis failed.');
      setLookupResult(json);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Unable to load AI insight.');
    } finally {
      setLoadingAiInsight(false);
    }
  };

  const handleCheckClipboard = async () => {
    setScreenerNotice(null);
    setLookupError(null);
    if (!navigator.clipboard?.readText) {
      setLookupError('Clipboard reading is not available in this browser. Paste the number manually below.');
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      const match = text.match(/\+?\d[\d\s\-()]{5,18}\d/);
      if (!match) {
        setScreenerNotice('No phone number found in your clipboard. Copy a caller number from your Phone app and tap again.');
        return;
      }
      const extracted = match[0].trim();
      setPhoneInput(extracted);
      await performLookup(extracted, autoAiLookup);
    } catch {
      setLookupError('Clipboard access was denied. Allow clipboard permission or paste the number below.');
    }
  };

  const handleEnableNotifications = async () => {
    setScreenerNotice(null);
    if (typeof Notification === 'undefined') {
      setNotifPermission('unsupported');
      setScreenerNotice('Browser notifications are not supported on this device/browser.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        setScreenerNotice('Spam call alert notifications enabled. High-risk screened callers will trigger an alert.');
      } else if (perm === 'denied') {
        setScreenerNotice('Notifications are blocked in your browser settings. Enable them to receive spam alert banners.');
      }
    } catch {
      setScreenerNotice('Could not request notification permission in this context.');
    }
  };

  const handleDownloadBlocklist = async (format: 'json' | 'csv') => {
    setDownloadingFormat(format);
    setScreenerNotice(null);
    try {
      const resp = await authFetch(`/api/callers/blocklist?minScore=60&format=${format}`);
      if (!resp.ok) {
        const json = await readJsonResponse<{ error?: string }>(resp);
        throw new Error(json.error || 'Could not export blocklist.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `zentrix-spam-blocklist.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setScreenerNotice(`Downloaded Zentrix hashed spam blocklist (${format.toUpperCase()}) for Android/iOS Call Screening sync.`);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Failed to download spam blocklist.');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    void performLookup(phoneInput, autoAiLookup);
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!phoneInput.trim() || !reportName.trim()) return;
    setSubmittingReport(true);
    setReportFeedback(null);
    try {
      const resp = await authFetch('/api/callers/report', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: phoneInput.trim(),
          countryCode,
          suggestedName: reportName.trim(),
          verdict: reportVerdict,
          category: reportCategory,
          note: reportNote.trim(),
        }),
      });
      const json = await readJsonResponse<{ error?: string }>(resp);
      if (!resp.ok) throw new Error(json.error || 'Could not save caller report.');
      setReportFeedback('Caller identity saved to the Zentrix Spam Caller Manifest.');
      setShowReportForm(false);
      await Promise.all([performLookup(phoneInput, false), loadManifest(filter, searchQuery)]);
    } catch (err) {
      setReportFeedback(err instanceof Error ? err.message : 'Failed to save caller report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleQuickVote = async (verdict: 'spam' | 'safe') => {
    if (!phoneInput.trim() || !lookupResult) return;
    setReportVerdict(verdict);
    setSubmittingReport(true);
    setReportFeedback(null);
    try {
      const resp = await authFetch('/api/callers/report', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: phoneInput.trim(),
          countryCode,
          suggestedName:
            lookupResult.foundInManifest && lookupResult.caller.displayName !== 'Unknown Caller'
              ? lookupResult.caller.displayName
              : verdict === 'spam'
                ? 'Reported Spam Caller'
                : 'Community Safe Caller',
          verdict,
          category:
            lookupResult.foundInManifest && lookupResult.caller.category !== 'unknown'
              ? lookupResult.caller.category
              : verdict === 'spam'
                ? 'telemarketer'
                : 'personal',
          note: '',
        }),
      });
      const json = await readJsonResponse<{ error?: string }>(resp);
      if (!resp.ok) throw new Error(json.error || 'Vote failed.');
      setReportFeedback(`Recorded your "${verdict === 'spam' ? 'Spam' : 'Safe'}" vote in the manifest.`);
      await Promise.all([performLookup(phoneInput, false), loadManifest(filter, searchQuery)]);
    } catch (err) {
      setReportFeedback(err instanceof Error ? err.message : 'Could not record vote.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const activeTone = lookupResult
    ? getSpamTone(lookupResult.caller.spamScore, lookupResult.caller.verified)
    : null;

  return (
    <div className="space-y-6">
      {/* Incoming Call Spam Identifier Control Panel */}
      <div className="glass-surface rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <PhoneIncoming className={`w-5 h-5 mt-0.5 shrink-0 ${screenerEnabled ? 'text-emerald-400' : 'text-slate-500'}`} />
            <div>
              <h2 className="text-base font-semibold text-white">
                Incoming Call Spam Identifier — {screenerEnabled ? 'Enabled' : 'Paused'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Screen unknown incoming numbers instantly to check Spam vs. Not Spam using hashed community reports and TRAI 140/160 series rules.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setScreenerEnabled((v) => !v)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              screenerEnabled
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/60'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            {screenerEnabled ? 'Screener Active' : 'Enable Screener'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => void handleCheckClipboard()}
            disabled={!screenerEnabled || lookingUp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Check Copied Number
          </button>

          <button
            type="button"
            onClick={() => void handleEnableNotifications()}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              notifPermission === 'granted'
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                : 'bg-[#080f20] border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            {notifPermission === 'granted' ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            {notifPermission === 'granted'
              ? 'Spam Alerts On'
              : notifPermission === 'denied'
                ? 'Alerts Blocked'
                : 'Enable Spam Alerts'}
          </button>

          <button
            type="button"
            onClick={() => setSoundAlertEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              soundAlertEnabled
                ? 'bg-cyan-950/40 border-cyan-500/30 text-cyan-200'
                : 'bg-[#080f20] border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            {soundAlertEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {soundAlertEnabled ? 'Warning Chime On' : 'Warning Chime Off'}
          </button>

          <button
            type="button"
            onClick={() => setShowSetupGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#080f20] border border-slate-700 hover:border-slate-500 text-xs text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5" />
            {showSetupGuide ? 'Hide Phone Setup' : 'Android / iOS Setup'}
          </button>
        </div>

        {screenerNotice && (
          <p className="text-xs text-cyan-300">{screenerNotice}</p>
        )}

        {showSetupGuide && (
          <div className="p-4 rounded-lg bg-[#080f20] border border-slate-800 space-y-3 text-xs">
            <p className="text-slate-300 leading-relaxed">
              Web browsers cannot directly intercept cellular ring screens on Android or iOS. For automatic live pop-ups while your phone rings, connect this backend to your companion app or share incoming numbers straight into Zentrix:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <p className="font-semibold text-white">Android (CallScreeningService &amp; PWA)</p>
                <p className="text-slate-400 leading-relaxed">
                  Install this PWA from Chrome to share numbers from your Phone app into <span className="font-mono text-slate-300">/?tab=caller-id&amp;phone=</span>. For automatic live ring screening, assign the companion app the <span className="font-mono text-slate-300">ROLE_CALL_SCREENING</span> role pointing to <span className="font-mono text-slate-300">/api/callers/lookup</span>.
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-white">iOS (CallKit Call Directory)</p>
                <p className="text-slate-400 leading-relaxed">
                  Sync the hashed spam blocklist from <span className="font-mono text-slate-300">/api/callers/blocklist</span> into your CallKit <span className="font-mono text-slate-300">CXCallDirectoryProvider</span> extension, then enable it under Settings → Phone → Call Blocking &amp; Identification.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={downloadingFormat !== null}
                onClick={() => void handleDownloadBlocklist('json')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingFormat === 'json' ? 'Exporting...' : 'Download Blocklist JSON'}
              </button>
              <button
                type="button"
                disabled={downloadingFormat !== null}
                onClick={() => void handleDownloadBlocklist('csv')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingFormat === 'csv' ? 'Exporting...' : 'Download Blocklist CSV'}
              </button>
              <a
                href="/caller-id-manifest.json"
                download="caller-id-manifest.json"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 hover:border-slate-500 text-xs text-slate-300 hover:text-white"
              >
                <Download className="w-3.5 h-3.5" />
                Caller Manifest JSON
              </a>
              <a
                href="/twa-manifest.json"
                download="twa-manifest.json"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 hover:border-slate-500 text-xs text-slate-300 hover:text-white"
              >
                <Download className="w-3.5 h-3.5" />
                TWA Manifest JSON
              </a>
              <a
                href="/.well-known/assetlinks.json"
                download="assetlinks.json"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 hover:border-slate-500 text-xs text-slate-300 hover:text-white"
              >
                <Download className="w-3.5 h-3.5" />
                assetlinks.json
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-surface rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Indexed Callers</p>
          <p className="font-mono text-2xl font-semibold text-white tabular-nums">
            {manifestStats.totalEntries}
          </p>
          <p className="text-xs text-slate-500">Hashed caller records</p>
        </div>
        <div className="glass-surface rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">High-Risk Spam</p>
          <p className="font-mono text-2xl font-semibold text-red-400 tabular-nums">
            {manifestStats.highRiskCount}
          </p>
          <p className="text-xs text-slate-500">Score 60+ flagged</p>
        </div>
        <div className="glass-surface rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Verified Businesses</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {manifestStats.verifiedCount}
          </p>
          <p className="text-xs text-slate-500">Admin verified entries</p>
        </div>
        <div className="glass-surface rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Community Votes</p>
          <p className="font-mono text-2xl font-semibold text-cyan-300 tabular-nums">
            {manifestStats.totalReports}
          </p>
          <p className="text-xs text-slate-500">Spam &amp; safe reports</p>
        </div>
      </div>

      {/* Live Caller ID Lookup Bar */}
      <form onSubmit={handleLookupSubmit} className="glass-surface rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Phone className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-lg font-semibold text-white">Spam Caller Identity Lookup</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Instant hashed lookup against community spam reports and TRAI 140/160 numbering series. Raw numbers are never stored.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer shrink-0 select-none">
            <input
              type="checkbox"
              checked={autoAiLookup}
              onChange={(e) => setAutoAiLookup(e.target.checked)}
              className="rounded border-slate-600 bg-[#080f20] text-blue-600"
            />
            Include AI Insight
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <select
            aria-label="Country code"
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value as typeof countryCode)}
            className="px-3 py-3 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-slate-200 focus:outline-none sm:w-28"
          >
            <option value="IN">+91 IN</option>
            <option value="US">+1 US</option>
            <option value="UK">+44 UK</option>
            <option value="INTL">INTL</option>
          </select>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="off"
            required
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="Enter phone number (e.g., 1408881234 or +91 98XXXXXXXX)"
            className="flex-1 px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono [color-scheme:dark]"
          />
          <button
            type="submit"
            disabled={lookingUp || !phoneInput.trim()}
            className="px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {lookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {lookingUp ? 'Identifying...' : 'Identify Caller'}
          </button>
        </div>

        {lookupError && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
            {lookupError}
          </div>
        )}
      </form>

      {/* Caller Identity Card (Truecaller-style Result) */}
      {lookupResult && activeTone && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`rounded-xl border p-6 space-y-5 ${activeTone.ring}`}
        >
          {/* Prominent Spam / Not Spam Incoming Call Banner */}
          <div className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${activeTone.banner}`}>
            <div className="flex items-center gap-2.5">
              {lookupResult.caller.spamScore >= 60 ? (
                <PhoneOff className="w-5 h-5 shrink-0" />
              ) : lookupResult.caller.verified && lookupResult.caller.spamScore < 25 ? (
                <BadgeCheck className="w-5 h-5 shrink-0" />
              ) : (
                <PhoneIncoming className="w-5 h-5 shrink-0" />
              )}
              <div>
                <p className="text-xs font-bold tracking-wide">{activeTone.verdict}</p>
                <p className="text-xs opacity-90">{activeTone.headline}</p>
              </div>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
              Spam Score: {lookupResult.caller.spamScore}/100
            </span>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-5 border-b border-slate-700/40">
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-14 h-14 rounded-full bg-[#080f20] border border-slate-700 flex items-center justify-center shrink-0">
                {lookupResult.caller.verified ? (
                  <BadgeCheck className="w-7 h-7 text-emerald-400" />
                ) : lookupResult.caller.spamScore >= 60 ? (
                  <PhoneOff className="w-7 h-7 text-red-400" />
                ) : (
                  <Phone className="w-6 h-6 text-cyan-300" />
                )}
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`font-semibold ${activeTone.text}`}>{activeTone.label}</span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-300">{lookupResult.caller.categoryLabel || 'Unknown'}</span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400 font-mono tabular-nums">
                    Spam Score {lookupResult.caller.spamScore}/100
                  </span>
                </div>
                <h3 className="text-2xl font-bold text-white truncate">
                  {lookupResult.caller.displayName}
                </h3>
                <p className="font-mono text-sm text-slate-300">{lookupResult.caller.maskedNumber}</p>
                <p className="text-xs text-slate-400">{lookupResult.caller.carrierHint}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={submittingReport}
                onClick={() => void handleQuickVote('spam')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-900/50 hover:bg-red-800/70 border border-red-500/40 text-xs text-red-200 font-medium cursor-pointer disabled:opacity-50"
              >
                <ThumbsDown className="w-3.5 h-3.5" />
                Mark Spam ({lookupResult.caller.spamVotes})
              </button>
              <button
                type="button"
                disabled={submittingReport}
                onClick={() => void handleQuickVote('safe')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-900/40 hover:bg-emerald-800/60 border border-emerald-500/40 text-xs text-emerald-200 font-medium cursor-pointer disabled:opacity-50"
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                Mark Safe ({lookupResult.caller.safeVotes})
              </button>
              <button
                type="button"
                onClick={() => setShowReportForm((v) => !v)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white font-medium cursor-pointer"
              >
                {showReportForm ? 'Close Form' : 'Suggest Name / Tag'}
              </button>
            </div>
          </div>

          {reportFeedback && (
            <p className="text-xs text-cyan-300">{reportFeedback}</p>
          )}

          {/* Optional inline Identify / Report Caller Form */}
          {showReportForm && (
            <form onSubmit={handleReportSubmit} className="p-4 rounded-lg bg-[#080f20] border border-slate-800 space-y-3">
              <h4 className="text-sm font-semibold text-white">Contribute to Caller Identity Manifest</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={reportName}
                  onChange={(e) => setReportName(e.target.value)}
                  placeholder="Caller name (e.g., Fake Bank KYC)"
                  className="px-3 py-2 rounded-lg bg-[#050914] border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
                <select
                  value={reportCategory}
                  onChange={(e) => setReportCategory(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#050914] border border-slate-700 text-xs text-slate-200 focus:outline-none"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setReportVerdict('spam')}
                    className={`flex-1 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                      reportVerdict === 'spam'
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Spam
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportVerdict('safe')}
                    className={`flex-1 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                      reportVerdict === 'safe'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Safe
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={reportNote}
                onChange={(e) => setReportNote(e.target.value)}
                placeholder="Optional note (e.g., Demanded OTP claiming card block)"
                className="w-full px-3 py-2 rounded-lg bg-[#050914] border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={submittingReport}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
              >
                {submittingReport ? 'Saving...' : 'Save Caller Identity'}
              </button>
            </form>
          )}

          {/* Prefix Signals & AI Assessment */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-cyan-400" />
                Numbering-Series Signals
              </p>
              <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                {lookupResult.prefixSignals.map((sig, i) => (
                  <li key={i} className="pb-1.5 border-b border-slate-800/60 last:border-b-0">
                    {sig}
                  </li>
                ))}
              </ul>
            </div>

            {lookupResult.aiInsight ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  AI Safety Insight — {lookupResult.aiInsight.verdictTitle}
                </p>
                <p className="text-xs text-slate-300 leading-relaxed">{lookupResult.aiInsight.summary}</p>
                {lookupResult.aiInsight.recommendations.length > 0 && (
                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-400">
                    {lookupResult.aiInsight.recommendations.slice(0, 3).map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="space-y-2 rounded-lg bg-[#080f20]/70 border border-slate-800 p-4 h-fit">
                <p className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  AI Safety Insight
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {lookupResult.aiInsightNotice ||
                    'Instant lookup completed without waiting for AI. Run AI analysis below for deeper scam pattern guidance.'}
                </p>
                <button
                  type="button"
                  disabled={loadingAiInsight}
                  onClick={() => void handleRunAiInsight()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 font-medium cursor-pointer disabled:opacity-50"
                >
                  {loadingAiInsight ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {loadingAiInsight ? 'Analyzing...' : 'Run AI Risk Analysis'}
                </button>
              </div>
            )}
          </div>

          {/* Sources Checked Honesty Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
            {lookupResult.sourcesChecked.map((src, i) => (
              <div key={i} className="text-xs text-slate-400">
                <span className="text-slate-200 font-medium">{src.provider}</span>
                <span> · </span>
                <span className={src.status === 'not_configured' ? 'text-slate-500' : src.status === 'checked_flagged' ? 'text-red-400' : 'text-emerald-400'}>
                  {src.status === 'not_configured' ? 'Not configured' : src.status === 'checked_flagged' ? 'Flagged' : 'Checked'}
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">{src.note}</p>
              </div>
            ))}
          </div>
        </motion.section>
      )}

      {/* Community Caller Identity Manifest Directory */}
      <div className="glass-surface rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Caller Identity Manifest Directory</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live community-maintained caller identities stored in PostgreSQL using masked numbers and SHA-256 hashes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadManifest(filter, searchQuery);
              }}
              placeholder="Search name or last 4..."
              className="px-3 py-1.5 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <div className="flex flex-wrap gap-1.5 p-1 bg-[#080f20] border border-slate-800 rounded-lg w-full sm:w-auto">
              {[
                { id: 'all', label: 'All' },
                { id: 'high_risk', label: 'High Risk' },
                { id: 'scam', label: 'Scams' },
                { id: 'telemarketer', label: 'Telemarketers' },
                { id: 'verified', label: 'Verified' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id as typeof filter)}
                  className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap ${
                    filter === t.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {manifestError && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
            {manifestError}
          </div>
        )}

        {loadingManifest ? (
          <div className="space-y-2 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-slate-900/70" />
            ))}
          </div>
        ) : manifest.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-700/60 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Caller Identity</th>
                  <th className="py-2.5 pr-4 font-medium">Masked Number</th>
                  <th className="py-2.5 pr-4 font-medium">Category</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Spam Score</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Reports (S/L)</th>
                  <th className="py-2.5 font-medium text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {manifest.map((row) => {
                  const tone = getSpamTone(row.spamScore, row.verified);
                  return (
                    <tr key={row.id} className="border-b border-slate-800/60 last:border-b-0">
                      <td className="py-3 pr-4">
                        <span className="text-white font-medium inline-flex items-center gap-1.5">
                          {row.displayName}
                          {row.verified && <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-300 whitespace-nowrap">
                        {row.maskedNumber}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-400 whitespace-nowrap">
                        {CATEGORY_OPTIONS.find((c) => c.value === row.category)?.label || row.category}
                      </td>
                      <td className={`py-3 pr-4 font-mono text-right tabular-nums ${tone.text}`}>
                        {row.spamScore}/100
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-right tabular-nums text-slate-300 whitespace-nowrap">
                        {row.spamVotes} / {row.safeVotes}
                      </td>
                      <td className="py-3 font-mono text-xs text-right tabular-nums text-slate-500 whitespace-nowrap">
                        {row.lastReportedAt ? new Date(row.lastReportedAt).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-10 text-center space-y-2 border border-dashed border-slate-800 rounded-lg">
            <Phone className="w-7 h-7 text-slate-500 mx-auto" />
            <p className="text-sm text-slate-300">No callers indexed in this manifest view yet.</p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Look up any phone number above and click &ldquo;Suggest Name / Tag&rdquo; or &ldquo;Mark Spam&rdquo; to populate the shared caller identity manifest.
            </p>
          </div>
        )}
      </div>

      {/* Native Android / iOS & PWA Share Target Note */}
      <div className="glass-surface rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-300">
        <div className="flex items-start gap-3">
          <Smartphone className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-white">PWA Share Target &amp; Native Call Screening Spec</p>
            <p className="text-slate-400 leading-relaxed">
              Web browsers cannot intercept cellular ring screens directly. This app ships with an updated Web App Manifest (<span className="font-mono text-slate-300">/manifest.webmanifest</span>) so Android users can share phone numbers directly into Caller ID Lookup, plus a downloadable Android <span className="font-mono text-slate-300">CallScreeningService</span> / iOS CallKit manifest (<span className="font-mono text-slate-300">caller-id-manifest.json</span>) for your companion mobile apps.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
