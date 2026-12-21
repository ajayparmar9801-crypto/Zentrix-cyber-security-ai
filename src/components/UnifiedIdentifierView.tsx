import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  BadgeCheck,
  ClipboardPaste,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  MailWarning,
  MessageSquareWarning,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';

export type IdentifyKind = 'sms' | 'email' | 'link';

interface IdentifySignal {
  name: string;
  status: 'pass' | 'warning' | 'risk' | 'info';
  detail: string;
}

interface IdentifyResult {
  kind: IdentifyKind;
  verdict: 'spam' | 'suspicious' | 'low_risk' | 'verified';
  verdictLabel: string;
  headline: string;
  spamScore: number;
  category: string;
  identityLabel: string;
  subLabel: string;
  displayMask: string;
  indicatorHash: string;
  communityReports: number;
  verified: boolean;
  signals: IdentifySignal[];
  extractedUrls: string[];
  aiInsight: { verdictTitle: string; summary: string; recommendations: string[] } | null;
  aiInsightNotice?: string | null;
  sourcesChecked: Array<{ provider: string; status: string; note: string }>;
}

interface CommunityFeedItem {
  id: number;
  indicatorType: string;
  displayMask: string;
  threatCategory: string;
  confidence: number;
  reportCount: number;
  verified: boolean;
  notes: string;
  lastSeenAt: string;
}

const REPORT_TAGS: Record<IdentifyKind, string[]> = {
  sms: ['Bank / KYC Scam SMS', 'Fake Job / Task SMS', 'Lottery / Prize Scam', 'Spam Promo SMS', 'Legitimate SMS'],
  email: ['Phishing Email', 'Reply-To / CEO Spoof', 'Fake Invoice Scam', 'Spam Newsletter', 'Verified Sender'],
  link: ['Phishing Website', 'Fake Payment / UPI Link', 'Malware / APK Link', 'Shortened Scam Link', 'Legitimate Website'],
};

function getVerdictTheme(verdict: IdentifyResult['verdict']) {
  switch (verdict) {
    case 'verified':
      return {
        ring: 'border-emerald-500/40 bg-emerald-950/20',
        banner: 'bg-emerald-950/60 border-emerald-500/40 text-emerald-100',
        text: 'text-emerald-400',
      };
    case 'spam':
      return {
        ring: 'border-red-500/45 bg-red-950/25',
        banner: 'bg-red-950/70 border-red-500/50 text-red-100',
        text: 'text-red-400',
      };
    case 'suspicious':
      return {
        ring: 'border-amber-500/40 bg-amber-950/20',
        banner: 'bg-amber-950/60 border-amber-500/40 text-amber-100',
        text: 'text-amber-400',
      };
    default:
      return {
        ring: 'border-cyan-500/30 bg-cyan-950/15',
        banner: 'bg-cyan-950/45 border-cyan-500/30 text-cyan-100',
        text: 'text-cyan-300',
      };
  }
}

export function UnifiedIdentifierView({
  language,
  initialKind = 'sms',
  onOpenCallerId,
  onDeepScanUrl,
}: {
  language: LanguageCode;
  initialKind?: IdentifyKind;
  onOpenCallerId: () => void;
  onDeepScanUrl: (url: string) => void;
}) {
  const [kind, setKind] = useState<IdentifyKind>(initialKind);

  // SMS inputs
  const [smsSender, setSmsSender] = useState('');
  const [smsBody, setSmsBody] = useState('');

  // Email inputs
  const [emailSender, setEmailSender] = useState('');
  const [emailReplyTo, setEmailReplyTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Link input
  const [linkUrl, setLinkUrl] = useState('');

  const [checking, setChecking] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IdentifyResult | null>(null);

  const [showReportForm, setShowReportForm] = useState(false);
  const [reportCategory, setReportCategory] = useState(REPORT_TAGS.sms[0]);
  const [reportNote, setReportNote] = useState('');
  const [reporting, setReporting] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  const [feedFilter, setFeedFilter] = useState<'all' | 'sms' | 'email' | 'link'>('all');
  const [feed, setFeed] = useState<CommunityFeedItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);

  const loadFeed = async (typeFilter = feedFilter) => {
    setLoadingFeed(true);
    try {
      const resp = await authFetch(`/api/identify/feed?type=${typeFilter}`);
      const json = await readJsonResponse<{ entries?: CommunityFeedItem[] }>(resp);
      if (resp.ok) setFeed(json.entries || []);
    } catch {
      // Keep feed quiet on transient failure
    } finally {
      setLoadingFeed(false);
    }
  };

  useEffect(() => {
    void loadFeed(feedFilter);
  }, [feedFilter]);

  useEffect(() => {
    setKind(initialKind);
    setResult(null);
    setError(null);
    setReportFeedback(null);
    setReportCategory(REPORT_TAGS[initialKind][0]);
  }, [initialKind]);

  const switchKind = (next: IdentifyKind) => {
    setKind(next);
    setResult(null);
    setError(null);
    setReportFeedback(null);
    setShowReportForm(false);
    setReportCategory(REPORT_TAGS[next][0]);
  };

  const buildPayload = (targetKind = kind, overrideLink?: string) => {
    if (targetKind === 'sms') {
      return { kind: 'sms' as const, sender: smsSender.trim(), message: smsBody.trim(), language };
    }
    if (targetKind === 'email') {
      return {
        kind: 'email' as const,
        sender: emailSender.trim(),
        replyTo: emailReplyTo.trim(),
        subject: emailSubject.trim(),
        message: emailBody.trim(),
        language,
      };
    }
    return { kind: 'link' as const, url: (overrideLink ?? linkUrl).trim(), language };
  };

  const runIdentify = async (includeAi = false, targetKind = kind, overrideLink?: string) => {
    setError(null);
    setReportFeedback(null);
    if (includeAi) setLoadingAi(true);
    else setChecking(true);

    try {
      const resp = await authFetch('/api/identify', {
        method: 'POST',
        body: JSON.stringify({ ...buildPayload(targetKind, overrideLink), includeAiInsight: includeAi }),
      });
      const json = await readJsonResponse<IdentifyResult & { error?: string }>(resp);
      if (!resp.ok) throw new Error(json.error || 'Identification failed.');
      setResult(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to identify this item.');
    } finally {
      setChecking(false);
      setLoadingAi(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runIdentify(false);
  };

  const handlePasteAndCheck = async () => {
    setError(null);
    if (!navigator.clipboard?.readText) {
      setError('Clipboard reading is unavailable in this browser. Paste manually below.');
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setError('Your clipboard is empty. Copy an SMS, email address, or link and tap again.');
        return;
      }
      if (kind === 'sms') {
        setSmsBody(text);
        setChecking(true);
        const resp = await authFetch('/api/identify', {
          method: 'POST',
          body: JSON.stringify({ kind: 'sms', sender: smsSender.trim(), message: text, language, includeAiInsight: false }),
        });
        const json = await readJsonResponse<IdentifyResult & { error?: string }>(resp);
        if (!resp.ok) throw new Error(json.error || 'SMS check failed.');
        setResult(json);
      } else if (kind === 'email') {
        const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        if (emailMatch) {
          setEmailSender(emailMatch[0]);
          setEmailBody(text.length > emailMatch[0].length ? text : '');
          setChecking(true);
          const resp = await authFetch('/api/identify', {
            method: 'POST',
            body: JSON.stringify({ kind: 'email', sender: emailMatch[0], message: text, language, includeAiInsight: false }),
          });
          const json = await readJsonResponse<IdentifyResult & { error?: string }>(resp);
          if (!resp.ok) throw new Error(json.error || 'Email check failed.');
          setResult(json);
        } else {
          setEmailBody(text);
          setError('No email address detected in clipboard. Pasted text into Email Body.');
        }
      } else {
        setLinkUrl(text);
        await runIdentify(false, 'link', text);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clipboard access denied. Paste manually below.');
    } finally {
      setChecking(false);
    }
  };

  const handleCommunityVote = async (verdict: 'spam' | 'safe', customCategory?: string, note = '') => {
    if (!result) return;
    setReporting(true);
    setReportFeedback(null);
    try {
      const resp = await authFetch('/api/identify/report', {
        method: 'POST',
        body: JSON.stringify({
          kind: result.kind,
          indicatorHash: result.indicatorHash,
          displayMask: result.displayMask,
          verdict,
          category:
            customCategory ||
            (verdict === 'spam' ? REPORT_TAGS[result.kind][0] : REPORT_TAGS[result.kind][REPORT_TAGS[result.kind].length - 1]),
          note,
        }),
      });
      const json = await readJsonResponse<{ error?: string; reportCount?: number }>(resp);
      if (!resp.ok) throw new Error(json.error || 'Could not record report.');
      setReportFeedback(
        verdict === 'spam'
          ? 'Marked as Spam in Zentrix community threat intelligence (hashed, privacy-safe).'
          : 'Marked as Safe in your community feedback.',
      );
      setShowReportForm(false);
      await Promise.all([runIdentify(false), loadFeed(feedFilter)]);
    } catch (err) {
      setReportFeedback(err instanceof Error ? err.message : 'Failed to save community vote.');
    } finally {
      setReporting(false);
    }
  };

  const handleInspectExtractedLink = (url: string) => {
    setKind('link');
    setLinkUrl(url);
    void runIdentify(false, 'link', url);
  };

  const theme = result ? getVerdictTheme(result.verdict) : null;

  return (
    <div className="space-y-6">
      {/* Mode Switcher Bar (Truecaller-style tabs) */}
      <div className="glass-surface rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'sms' as IdentifyKind, label: 'SMS Spam ID', icon: MessageSquareWarning },
            { id: 'email' as IdentifyKind, label: 'Email ID', icon: MailWarning },
            { id: 'link' as IdentifyKind, label: 'Link ID', icon: Link2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = kind === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchKind(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#080f20] border border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={onOpenCallerId}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#080f20] border border-slate-700 hover:border-cyan-400 text-cyan-300 cursor-pointer whitespace-nowrap"
          >
            <Phone className="w-4 h-4" />
            Caller ID
          </button>
        </div>

        <button
          type="button"
          disabled={checking}
          onClick={() => void handlePasteAndCheck()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white font-medium cursor-pointer shrink-0 disabled:opacity-50"
        >
          <ClipboardPaste className="w-3.5 h-3.5" />
          Paste &amp; Identify
        </button>
      </div>

      {/* Instant Identifier Form */}
      <form onSubmit={handleSubmit} className="glass-surface rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-white">
            {kind === 'sms'
              ? 'SMS Spam Identifier'
              : kind === 'email'
                ? 'Email Sender & Phishing Identifier'
                : 'Link & URL Spam Identifier'}
          </h2>
          <p className="text-xs text-slate-400">
            {kind === 'sms'
              ? 'Instantly flags bank/KYC scams, OTP traps, lottery lures, shortened links, and community-reported senders. Sensitive OTP digits are automatically redacted.'
              : kind === 'email'
                ? 'Checks Reply-To spoofing, free-webmail brand impersonation, homograph domains, phishing urgency, and community reports.'
                : 'Safely inspects URL structure, lookalike brand subdomains, shorteners, suspicious TLDs, and community reports without opening the link.'}
          </p>
        </div>

        {kind === 'sms' && (
          <div className="space-y-3">
            <input
              type="text"
              value={smsSender}
              onChange={(e) => setSmsSender(e.target.value)}
              placeholder="Optional sender ID or number (e.g., VM-HDFCBK or +91 98XXXXXX10)"
              className="w-full px-4 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono"
            />
            <textarea
              required
              rows={4}
              value={smsBody}
              onChange={(e) => setSmsBody(e.target.value)}
              placeholder="Paste the SMS or WhatsApp message here to check Spam vs. Safe..."
              className="w-full px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 resize-y"
            />
          </div>
        )}

        {kind === 'email' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={emailSender}
                onChange={(e) => setEmailSender(e.target.value)}
                placeholder="From address (e.g., Support <alert@gmail.com>)"
                className="w-full px-4 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500"
              />
              <input
                type="text"
                value={emailReplyTo}
                onChange={(e) => setEmailReplyTo(e.target.value)}
                placeholder="Optional Reply-To address"
                className="w-full px-4 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <input
              type="text"
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              placeholder="Optional email subject (e.g., Urgent: Verify your account now)"
              className="w-full px-4 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500"
            />
            <textarea
              rows={3}
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              placeholder="Optional email message snippet (never paste passwords or OTPs)"
              className="w-full px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 resize-y"
            />
          </div>
        )}

        {kind === 'link' && (
          <input
            type="text"
            required
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="Paste link or domain (e.g., https://sbi-kyc-update.xyz/login)"
            className="w-full px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono"
          />
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={checking}
            className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {checking
              ? 'Identifying...'
              : kind === 'sms'
                ? 'Identify SMS'
                : kind === 'email'
                  ? 'Identify Email'
                  : 'Identify Link'}
          </button>

          {kind === 'link' && linkUrl.trim() && (
            <button
              type="button"
              onClick={() => onDeepScanUrl(linkUrl.trim())}
              className="px-4 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 hover:border-cyan-400 text-xs text-cyan-300 font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              Deep URL Scan (SSL &amp; Redirects)
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}
      </form>

      {/* Instant Truecaller-Style Verdict Card */}
      {result && theme && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`rounded-xl border p-6 space-y-5 ${theme.ring}`}
        >
          <div className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${theme.banner}`}>
            <div className="flex items-center gap-2.5">
              {result.verdict === 'spam' ? (
                <ShieldAlert className="w-5 h-5 shrink-0" />
              ) : result.verdict === 'verified' ? (
                <BadgeCheck className="w-5 h-5 shrink-0" />
              ) : result.verdict === 'suspicious' ? (
                <AlertTriangle className="w-5 h-5 shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 shrink-0" />
              )}
              <div>
                <p className="text-xs font-bold tracking-wide">{result.verdictLabel}</p>
                <p className="text-xs opacity-90">{result.headline}</p>
              </div>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
              Risk Score: {result.spamScore}/100
            </span>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-700/40">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`font-semibold ${theme.text}`}>{result.category}</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-400">
                  {result.communityReports} community report(s)
                </span>
              </div>
              <h3 className="text-xl font-bold text-white break-words">{result.identityLabel}</h3>
              <p className="text-xs text-slate-400 break-words">{result.subLabel}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={reporting}
                onClick={() => void handleCommunityVote('spam')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-900/50 hover:bg-red-800/70 border border-red-500/40 text-xs text-red-200 font-medium cursor-pointer disabled:opacity-50"
              >
                <ThumbsDown className="w-3.5 h-3.5" />
                Mark Spam
              </button>
              <button
                type="button"
                disabled={reporting}
                onClick={() => void handleCommunityVote('safe')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-900/40 hover:bg-emerald-800/60 border border-emerald-500/40 text-xs text-emerald-200 font-medium cursor-pointer disabled:opacity-50"
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                Mark Safe
              </button>
              <button
                type="button"
                onClick={() => setShowReportForm((v) => !v)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white font-medium cursor-pointer"
              >
                {showReportForm ? 'Close' : 'Tag Report'}
              </button>
            </div>
          </div>

          {reportFeedback && <p className="text-xs text-cyan-300">{reportFeedback}</p>}

          {showReportForm && (
            <div className="p-4 rounded-lg bg-[#080f20] border border-slate-800 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <select
                  value={reportCategory}
                  onChange={(e) => setReportCategory(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#050914] border border-slate-700 text-xs text-slate-200"
                >
                  {REPORT_TAGS[result.kind].map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value)}
                  placeholder="Optional note (e.g., Claimed bank account block)"
                  className="px-3 py-2 rounded-lg bg-[#050914] border border-slate-700 text-xs text-white"
                />
              </div>
              <button
                type="button"
                disabled={reporting}
                onClick={() => void handleCommunityVote('spam', reportCategory, reportNote)}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {reporting ? 'Saving...' : 'Submit Spam Tag'}
              </button>
            </div>
          )}

          {/* Evidence Signals & On-Demand AI Insight */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-white">Detection Signals</p>
              <div className="space-y-2">
                {result.signals.map((sig, i) => (
                  <div key={i} className="p-3 rounded-lg bg-[#080f20]/80 border border-slate-800 text-xs space-y-0.5">
                    <p
                      className={`font-semibold ${
                        sig.status === 'risk'
                          ? 'text-red-400'
                          : sig.status === 'warning'
                            ? 'text-amber-400'
                            : sig.status === 'pass'
                              ? 'text-emerald-400'
                              : 'text-cyan-300'
                      }`}
                    >
                      {sig.name}
                    </p>
                    <p className="text-slate-300 leading-relaxed">{sig.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              {result.extractedUrls.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-white">Extracted Links (Never Opened Automatically)</p>
                  <div className="space-y-2">
                    {result.extractedUrls.map((u, i) => (
                      <div key={i} className="p-2.5 rounded-lg bg-[#080f20] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-300 truncate">{u}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {result.kind !== 'link' && (
                            <button
                              type="button"
                              onClick={() => handleInspectExtractedLink(u)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer"
                            >
                              Identify Link
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeepScanUrl(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-900/60 hover:bg-blue-800/70 text-blue-200 cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Deep Scan
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.aiInsight ? (
                <div className="p-4 rounded-lg bg-[#080f20]/80 border border-slate-800 space-y-2">
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-cyan-400" />
                    AI Explanation — {result.aiInsight.verdictTitle}
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">{result.aiInsight.summary}</p>
                  {result.aiInsight.recommendations.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-400">
                      {result.aiInsight.recommendations.slice(0, 4).map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-[#080f20]/80 border border-slate-800 space-y-2">
                  <p className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-cyan-400" />
                    AI Fraud Explanation
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {result.aiInsightNotice ||
                      'Instant rule & community check completed. Request a deeper AI breakdown for multilingual guidance.'}
                  </p>
                  <button
                    type="button"
                    disabled={loadingAi}
                    onClick={() => void runIdentify(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 font-medium cursor-pointer disabled:opacity-50"
                  >
                    {loadingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {loadingAi ? 'Analyzing...' : 'Run AI Explanation'}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
            {result.sourcesChecked.map((src, i) => (
              <div key={i} className="text-xs text-slate-400">
                <span className="text-slate-200 font-medium">{src.provider}</span>
                <span> · </span>
                <span
                  className={
                    src.status === 'checked_flagged'
                      ? 'text-red-400'
                      : src.status === 'checked_clean'
                        ? 'text-emerald-400'
                        : 'text-slate-500'
                  }
                >
                  {src.status === 'checked_flagged'
                    ? 'Flagged'
                    : src.status === 'checked_clean'
                      ? 'Checked'
                      : 'Not configured'}
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">{src.note}</p>
              </div>
            ))}
          </div>
        </motion.section>
      )}

      {/* Live Community Spam Directory (SMS / Email / Links) */}
      <div className="glass-surface rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">Community Spam Intelligence Feed</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Recent hashed SMS, Email, and Link spam reports stored in PostgreSQL.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 p-1 bg-[#080f20] border border-slate-800 rounded-lg">
            {(['all', 'sms', 'email', 'link'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFeedFilter(t)}
                className={`px-3 py-1 rounded text-xs font-medium capitalize cursor-pointer ${
                  feedFilter === t ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {loadingFeed ? (
          <div className="space-y-2 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-slate-900/70" />
            ))}
          </div>
        ) : feed.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-700/60 text-slate-400">
                  <th className="py-2 pr-4 font-medium">Type</th>
                  <th className="py-2 pr-4 font-medium">Masked Indicator</th>
                  <th className="py-2 pr-4 font-medium">Category</th>
                  <th className="py-2 pr-4 font-medium text-right">Reports</th>
                  <th className="py-2 font-medium text-right">Updated</th>
                </tr>
              </thead>
              <tbody>
                {feed.map((item) => (
                  <tr key={item.id} className="border-b border-slate-800/60 last:border-b-0">
                    <td className="py-2.5 pr-4 uppercase font-mono text-cyan-300">{item.indicatorType === 'url' ? 'link' : item.indicatorType}</td>
                    <td className="py-2.5 pr-4 font-mono text-slate-200 max-w-[240px] truncate">{item.displayMask}</td>
                    <td className="py-2.5 pr-4 text-slate-300">{item.threatCategory}</td>
                    <td className="py-2.5 pr-4 font-mono text-right tabular-nums text-red-400">{item.reportCount}</td>
                    <td className="py-2.5 font-mono text-right text-slate-500 whitespace-nowrap">
                      {new Date(item.lastSeenAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-400 py-6 text-center border border-dashed border-slate-800 rounded-lg">
            No community SMS, email, or link spam reports recorded yet. Check an item above and tap &ldquo;Mark Spam&rdquo; to populate the shared directory.
          </p>
        )}
      </div>
    </div>
  );
}
