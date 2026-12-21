import { Fragment, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ClipboardPaste,
  ExternalLink,
  Loader2,
  MessageSquareWarning,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';
import { RiskScoreGauge } from './RiskScoreGauge.tsx';

interface ScamAnalyzeResponse {
  verdict: 'Safe' | 'Scam Alert';
  verdictTitle: string;
  riskScore: number;
  category: string;
  summary: string;
  recommendations: string[];
  redFlagKeywords: string[];
  extractedUrls: string[];
  signals: Array<{ name: string; status: string; detail: string }>;
  senderInfo: string | null;
  channel: 'sms' | 'whatsapp';
  aiPowered: boolean;
  aiNotice?: string | null;
}

const SAMPLE_MESSAGES: Array<{
  label: string;
  channel: 'sms' | 'whatsapp';
  sender: string;
  text: string;
  tag: string;
}> = [
  {
    label: 'Electricity Bill Scam',
    channel: 'sms',
    sender: '+919811223344',
    tag: 'Scam',
    text: 'URGENT: Dear consumer, your electricity power disconnect tonight at 9:30 PM because your previous electricity bill was not updated. Immediately call officer or click https://bit.ly/power-kyc-fix',
  },
  {
    label: 'Fake Bank KYC Alert',
    channel: 'whatsapp',
    sender: '+918800112299',
    tag: 'Phishing',
    text: 'Dear customer, your SBI PAN card KYC is suspended today! Your account will be blocked within 2 hours. Share OTP or install AnyDesk APK to verify now: https://sbi-kyc-update.xyz/login',
  },
  {
    label: 'Lottery / Telegram Job',
    channel: 'whatsapp',
    sender: '+917755443322',
    tag: 'Trap',
    text: 'Congratulations! You won Rs 25,000 lottery prize & selected for part-time job work from home daily income Rs 5000. Join our Telegram channel now to claim cashback!',
  },
];

function highlightKeywords(text: string, keywords: string[]) {
  if (!keywords.length) return text;
  const escaped = [...keywords]
    .sort((a, b) => b.length - a.length)
    .map((kw) => kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) => {
    const isHit = keywords.some((kw) => kw.toLowerCase() === part.toLowerCase());
    if (!isHit) return <Fragment key={idx}>{part}</Fragment>;
    return (
      <mark
        key={idx}
        className="rounded bg-red-500/25 border border-red-500/40 px-1 py-0.5 text-red-200 font-semibold"
      >
        {part}
      </mark>
    );
  });
}

export function ScamSmsAnalyzerView({
  language,
  onInspectUrl,
}: {
  language: LanguageCode;
  onInspectUrl: (url: string) => void;
}) {
  const [channel, setChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [sender, setSender] = useState('');
  const [message, setMessage] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScamAnalyzeResponse | null>(null);

  const runAnalysis = async (text = message, from = sender, ch = channel) => {
    if (text.trim().length < 5) {
      setError('Please paste an SMS or WhatsApp message to analyze.');
      return;
    }
    setAnalyzing(true);
    setError(null);
    try {
      const resp = await authFetch('/api/ai/scam-analyze', {
        method: 'POST',
        body: JSON.stringify({
          message: text.trim(),
          sender: from.trim(),
          channel: ch,
          language,
        }),
      });
      const json = await readJsonResponse<ScamAnalyzeResponse & { error?: string }>(resp);
      if (!resp.ok) throw new Error(json.error || 'Analysis failed.');
      setResult(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze message right now.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runAnalysis();
  };

  const handlePaste = async () => {
    setError(null);
    if (!navigator.clipboard?.readText) {
      setError('Clipboard read unavailable. Please paste manually.');
      return;
    }
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        setError('Clipboard is empty.');
        return;
      }
      setMessage(clip);
      void runAnalysis(clip, sender, channel);
    } catch {
      setError('Clipboard permission denied. Paste manually inside the message box.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-surface rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold text-white font-display flex items-center gap-2">
            <MessageSquareWarning className="w-5 h-5 text-cyan-400" />
            Scam SMS &amp; WhatsApp Check
          </h2>
          <p className="text-xs sm:text-sm text-slate-400">
            Paste any suspicious SMS or WhatsApp forward. Gemini AI checks phishing links, fake bank/KYC alerts, electricity bill threats, and lottery traps.
          </p>
        </div>

        {/* Channel Toggle */}
        <div className="inline-flex rounded-xl bg-[#080f20] border border-slate-800 p-1">
          {(['sms', 'whatsapp'] as const).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setChannel(ch)}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                channel === ch
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {ch === 'sms' ? 'SMS Message' : 'WhatsApp Chat'}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Sender Number or Header (Optional)
            </label>
            <input
              type="text"
              value={sender}
              onChange={(e) => setSender(e.target.value)}
              placeholder="e.g. +919876543210 or AD-SBIINB"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080f20] border border-slate-700 text-sm text-white font-mono placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300">Suspicious Message Text</label>
              <button
                type="button"
                onClick={() => void handlePaste()}
                className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                Paste &amp; Analyze
              </button>
            </div>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Paste the SMS or WhatsApp message here..."
              className="w-full px-3.5 py-3 rounded-xl bg-[#080f20] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-red-950/50 border border-red-500/40 px-3.5 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={analyzing}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-sm font-semibold text-white cursor-pointer w-full sm:w-auto"
          >
            {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Analyze with Gemini AI
          </button>
        </form>

        {/* Quick Sample Tests */}
        <div className="space-y-2 pt-1">
          <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
            Try Sample Scam Messages
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {SAMPLE_MESSAGES.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => {
                  setChannel(sample.channel);
                  setSender(sample.sender);
                  setMessage(sample.text);
                  void runAnalysis(sample.text, sample.sender, sample.channel);
                }}
                className="rounded-xl border border-slate-700/80 hover:border-cyan-500/40 bg-[#080f20] px-3.5 py-2.5 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white truncate">{sample.label}</span>
                  <span className="text-[10px] font-mono text-red-300 uppercase">{sample.tag}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{sample.text}</p>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Analysis Result Card */}
      {result && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-surface rounded-2xl p-5 sm:p-6 space-y-6 border border-slate-700/80"
        >
          {/* Verdict Banner + Score Gauge */}
          <div className="flex flex-col md:flex-row items-center md:items-start justify-between gap-6">
            <div className="flex-1 w-full space-y-4">
              <div
                className={`rounded-xl border px-4 py-3 flex items-center gap-3 ${
                  result.verdict === 'Scam Alert'
                    ? 'bg-red-950/60 border-red-500/50 text-red-100'
                    : 'bg-emerald-950/55 border-emerald-500/40 text-emerald-100'
                }`}
              >
                {result.verdict === 'Scam Alert' ? (
                  <ShieldAlert className="w-6 h-6 text-red-400 shrink-0" />
                ) : (
                  <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0" />
                )}
                <div>
                  <p className="text-sm font-bold uppercase tracking-wide">{result.verdict}</p>
                  <p className="text-xs opacity-90">{result.verdictTitle}</p>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs text-slate-400">
                  Category: <span className="text-white font-medium">{result.category}</span>
                  {' · '}
                  Engine:{' '}
                  <span className={result.aiPowered ? 'text-cyan-300' : 'text-amber-300'}>
                    {result.aiPowered ? 'Gemini AI + Pattern Rules' : 'Pattern Rules Fallback'}
                  </span>
                </p>
                {result.aiNotice && (
                  <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {result.aiNotice}
                  </p>
                )}
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">{result.summary}</p>
            </div>

            <RiskScoreGauge score={result.riskScore} size={146} />
          </div>

          {/* Highlighted Message Preview */}
          <div className="rounded-xl bg-[#070f21] border border-slate-800 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white">Highlighted Red-Flag Analysis</p>
              <span className="text-[11px] text-slate-400">
                {result.redFlagKeywords.length} red-flag keyword{result.redFlagKeywords.length === 1 ? '' : 's'} detected
              </span>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
              {highlightKeywords(message, result.redFlagKeywords)}
            </p>
            {result.redFlagKeywords.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {result.redFlagKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="rounded-full bg-red-500/15 border border-red-500/35 px-2.5 py-0.5 text-[11px] font-mono text-red-300"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Extracted URLs */}
          {result.extractedUrls.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-white">Extracted Links (Do Not Open Directly)</p>
              <div className="space-y-2">
                {result.extractedUrls.map((u) => (
                  <div
                    key={u}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-[#080f20] border border-slate-800 px-3.5 py-2.5"
                  >
                    <span className="font-mono text-xs text-amber-300 break-all">{u}</span>
                    <button
                      type="button"
                      onClick={() => onInspectUrl(u)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 cursor-pointer shrink-0 self-start sm:self-auto"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Inspect in URL Scanner
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Safety Recommendations */}
          <div className="rounded-xl bg-[#080f20] border border-slate-800 p-4 space-y-2">
            <p className="text-xs font-semibold text-white">Safety Recommendations</p>
            <ul className="space-y-1.5">
              {result.recommendations.map((rec, idx) => (
                <li key={idx} className="text-xs text-slate-300 flex items-start gap-2">
                  <span className="text-cyan-400 mt-0.5">•</span>
                  <span>{rec}</span>
                </li>
              ))}
            </ul>
          </div>
        </motion.div>
      )}
    </div>
  );
}
