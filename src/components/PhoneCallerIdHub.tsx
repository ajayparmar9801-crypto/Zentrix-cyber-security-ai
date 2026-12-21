import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Database,
  Flag,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  Radio,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';
import {
  detectIndianTelecomHint,
  fetchPhoneReportsConsensus,
  isSupabaseConfigured,
  normalizePhoneKey,
  PHONE_REPORT_CATEGORIES,
  QUICK_TEST_NUMBERS,
  submitPhoneReport,
  SUPABASE_SQL_SETUP,
  type PhoneConsensusSummary,
  type PhoneReportCategory,
  type TelecomInfo,
} from '../lib/supabasePhoneReports.ts';
import { getScoreBand, RiskScoreGauge } from './RiskScoreGauge.tsx';
import { CallerIdView } from './CallerIdView.tsx';
import {
  canDrawOverlays,
  isCallScreeningRoleHeld,
  isNativePlatform,
  requestCallScreeningRole,
  requestOverlayPermission,
  simulateIncomingCall,
} from '../lib/nativeCallBridge.ts';

interface ServerCallerEnrichment {
  foundInManifest?: boolean;
  caller?: {
    displayName?: string;
    carrierHint?: string;
    spamScore?: number;
    totalReports?: number;
    verified?: boolean;
  };
  externalCarrierInfo?: {
    carrier?: string;
    location?: string;
    lineType?: string;
  } | null;
  aiInsight?: { verdictTitle: string; summary: string; recommendations: string[] } | null;
  aiInsightNotice?: string | null;
  prefixSignals?: string[];
}

const COUNTRY_OPTIONS = [
  { code: '+91', iso: 'IN', label: '+91 IN' },
  { code: '+1', iso: 'US', label: '+1 US' },
  { code: '+44', iso: 'UK', label: '+44 UK' },
  { code: '+971', iso: 'INTL', label: '+971 AE' },
] as const;

export function PhoneCallerIdHub({
  language,
  initialPhone = '',
}: {
  language: LanguageCode;
  initialPhone?: string;
}) {
  const [countryDial, setCountryDial] = useState<string>('+91');
  const [localInput, setLocalInput] = useState<string>(() => initialPhone.replace(/^\+91/, '').trim());
  const [validationError, setValidationError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const [consensus, setConsensus] = useState<PhoneConsensusSummary | null>(null);
  const [telecom, setTelecom] = useState<TelecomInfo | null>(null);
  const [serverData, setServerData] = useState<ServerCallerEnrichment | null>(null);
  const [activeNumber, setActiveNumber] = useState<string>('');
  const [loadingAi, setLoadingAi] = useState(false);

  // Report This Number Modal
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportName, setReportName] = useState('');
  const [reportCategory, setReportCategory] = useState<PhoneReportCategory>('Financial Fraud');
  const [reportComment, setReportComment] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  // Supabase Setup drawer + advanced Cloud SQL Screener toggle + Live Caller ID helper modal
  const [showSqlGuide, setShowSqlGuide] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showAdvancedScreener, setShowAdvancedScreener] = useState(false);
  const [liveCallerModalOpen, setLiveCallerModalOpen] = useState(false);

  const supabaseLive = isSupabaseConfigured() && consensus?.source !== 'local_demo';

  const getCountryIso = (dial: string) =>
    COUNTRY_OPTIONS.find((c) => c.code === dial)?.iso || 'IN';

  const runHybridLookup = async (rawLocal: string, dial = countryDial, fetchAi = true) => {
    setValidationError(null);
    setReportNotice(null);

    const digits = rawLocal.replace(/\D/g, '');
    if (dial === '+91') {
      const normalizedLocal = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
      if (normalizedLocal.length !== 10 && !normalizedLocal.startsWith('1800') && !normalizedLocal.startsWith('1860')) {
        setValidationError('Please enter a valid 10-digit Indian mobile number (e.g. 9820010001).');
        return;
      }
    } else if (digits.length < 7 || digits.length > 14) {
      setValidationError('Please enter a valid phone number (7 to 14 digits).');
      return;
    }

    const fullNumber = normalizePhoneKey(rawLocal, dial);
    setActiveNumber(fullNumber);
    setSearching(true);
    setTelecom(detectIndianTelecomHint(fullNumber));
    setServerData(null);

    try {
      // 1. Primary crowdsourced lookup from Supabase phone_reports (graceful localStorage demo fallback)
      const [supaSummary, serverResp] = await Promise.allSettled([
        fetchPhoneReportsConsensus(fullNumber),
        authFetch('/api/callers/lookup', {
          method: 'POST',
          body: JSON.stringify({
            phoneNumber: fullNumber,
            countryCode: getCountryIso(dial),
            language,
            includeAiInsight: fetchAi,
          }),
        }).then(async (resp) => {
          const json = await readJsonResponse<ServerCallerEnrichment & { error?: string }>(resp);
          if (!resp.ok) throw new Error(json.error || 'Server lookup unavailable.');
          return json;
        }),
      ]);

      if (supaSummary.status === 'fulfilled') {
        setConsensus(supaSummary.value);
      }
      if (serverResp.status === 'fulfilled') {
        setServerData(serverResp.value);
      }
    } catch {
      setValidationError('Unable to look up this phone number right now.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (initialPhone.trim()) {
      const cleaned = initialPhone.replace(/^\+91/, '').replace(/\D/g, '');
      setLocalInput(cleaned);
      void runHybridLookup(cleaned, '+91', true);
    }
  }, [initialPhone]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runHybridLookup(localInput, countryDial, true);
  };

  const handleQuickTest = (dial: string, local: string) => {
    setCountryDial(dial);
    setLocalInput(local);
    void runHybridLookup(local, dial, true);
  };

  const handlePaste = async () => {
    setValidationError(null);
    if (!navigator.clipboard?.readText) {
      setValidationError('Clipboard read is unavailable in this browser. Type or paste directly.');
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      const digits = text.replace(/\D/g, '');
      if (digits.length < 7) {
        setValidationError('No phone number detected in clipboard.');
        return;
      }
      const ten = digits.length >= 10 ? digits.slice(-10) : digits;
      setLocalInput(ten);
      void runHybridLookup(ten, countryDial, true);
    } catch {
      setValidationError('Clipboard permission denied. Paste manually in the field.');
    }
  };

  const handleRefreshAi = async () => {
    if (!activeNumber) return;
    setLoadingAi(true);
    try {
      const resp = await authFetch('/api/callers/lookup', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: activeNumber,
          countryCode: getCountryIso(countryDial),
          language,
          includeAiInsight: true,
        }),
      });
      const json = await readJsonResponse<ServerCallerEnrichment>(resp);
      if (resp.ok) setServerData(json);
    } catch {
      // keep existing consensus visible
    } finally {
      setLoadingAi(false);
    }
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeNumber || reportName.trim().length < 2) return;
    setSubmittingReport(true);
    setReportNotice(null);
    try {
      const res = await submitPhoneReport({
        phone_number: activeNumber,
        caller_name: reportName.trim(),
        category: reportCategory,
        comment: reportComment.trim(),
      });
      // Immediately refresh UI consensus from Supabase (or localStorage demo DB)
      const updated = await fetchPhoneReportsConsensus(activeNumber);
      setConsensus(updated);
      setReportModalOpen(false);
      setReportName('');
      setReportComment('');
      setReportNotice(
        res.source === 'supabase'
          ? 'Report submitted to live Supabase global spam database.'
          : 'Report saved locally in Demo Mode (connect Supabase env vars for global sync).',
      );
    } catch {
      setReportNotice('Could not save your report. Please try again.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SQL_SETUP);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  // Blend Supabase consensus score with optional Cloud SQL manifest baseline
  const displayScore = (() => {
    if (!consensus) return 0;
    if (consensus.totalReports > 0) return consensus.spamScore;
    if (typeof serverData?.caller?.spamScore === 'number') {
      return Math.max(consensus.spamScore, serverData.caller.spamScore);
    }
    return consensus.spamScore;
  })();

  const resolvedCallerName = (() => {
    if (consensus && consensus.topCallerName !== 'Unknown Caller') return consensus.topCallerName;
    if (serverData?.caller?.displayName && serverData.caller.displayName !== 'Unknown Caller') {
      return serverData.caller.displayName;
    }
    if (serverData?.externalCarrierInfo?.carrier) {
      return `${serverData.externalCarrierInfo.carrier} Subscriber`;
    }
    return 'Unknown Caller';
  })();

  const band = getScoreBand(displayScore);
  const dominantLabel = consensus?.dominantCategory ?? 'Unknown';

  // Deterministic fallback AI summary if Gemini is busy or offline
  const aiVerdictTitle =
    serverData?.aiInsight?.verdictTitle ||
    (displayScore >= 71
      ? `High Risk Alert — ${dominantLabel}`
      : displayScore >= 31
        ? `Caution Advised — ${dominantLabel}`
        : 'Low Reported Risk');

  const aiSummary =
    serverData?.aiInsight?.summary ||
    (displayScore >= 71
      ? `This number shows strong fraud/harassment signals (${consensus?.totalReports ?? 0} community report(s), score ${displayScore}/100). Never share OTPs, bank credentials, or approve UPI requests from unknown callers.`
      : displayScore >= 31
        ? `Activity matches promotional telemarketing or suspected spam patterns (score ${displayScore}/100). Answer with caution and avoid sharing personal details.`
        : `No strong fraud reports matched this number yet. Still verify callers claiming to be banks, couriers, or government officers through official channels.`);

  return (
    <div className="space-y-6">
      {/* Top Banner + Supabase Sync Status */}
      <div className="glass-surface rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg sm:text-xl font-bold text-white font-display flex items-center gap-2">
                <Phone className="w-5 h-5 text-cyan-400" />
                Phone &amp; Caller ID Shield
              </h2>
              <button
                type="button"
                onClick={() => setShowSqlGuide((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium border cursor-pointer transition-colors ${
                  supabaseLive
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/35 text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                <Database className="w-3 h-3" />
                {supabaseLive
                  ? 'Supabase Global Sync Active'
                  : 'Demo Mode (Connect Supabase for Global Sync)'}
              </button>
            </div>
            <p className="text-xs sm:text-sm text-slate-400">
              Truecaller-style caller lookup combining crowdsourced <code className="text-cyan-300/90">phone_reports</code>, Indian telecom operator detection, and Gemini AI risk scoring.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvancedScreener((v) => !v)}
            className="inline-flex items-center gap-1.5 self-start px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-500/40 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <Settings2 className="w-3.5 h-3.5 text-cyan-400" />
            {showAdvancedScreener ? 'Hide Call Screener & Export' : 'Call Screener & APK Manifest'}
          </button>
        </div>

        {/* Collapsible Supabase SQL setup instructions */}
        {showSqlGuide && (
          <div className="rounded-xl bg-[#070f21] border border-cyan-500/25 p-4 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-white">Connect Global Supabase Database</p>
                <p className="text-slate-400 mt-0.5">
                  Add <code className="text-cyan-300">VITE_SUPABASE_URL</code> and{' '}
                  <code className="text-cyan-300">VITE_SUPABASE_ANON_KEY</code> (or{' '}
                  <code className="text-cyan-300">NEXT_PUBLIC_*</code>) to your environment, then run this SQL in Supabase:
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer"
              >
                {copiedSql ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSql ? 'Copied' : 'Copy SQL'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-[#050914] p-3 text-[11px] font-mono text-slate-300 border border-slate-800">
              {SUPABASE_SQL_SETUP}
            </pre>
          </div>
        )}

        {/* Search Input Bar */}
        <form onSubmit={handleSearchSubmit} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <select
              aria-label="Country code"
              value={countryDial}
              onChange={(e) => setCountryDial(e.target.value)}
              className="sm:w-28 px-3 py-3 rounded-xl bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
            >
              {COUNTRY_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>

            <div className="relative flex-1">
              <input
                type="tel"
                inputMode="numeric"
                value={localInput}
                onChange={(e) => setLocalInput(e.target.value)}
                placeholder={countryDial === '+91' ? 'Enter 10-digit mobile number (e.g. 9876543210)' : 'Enter phone number'}
                className="w-full pl-4 pr-11 py-3 rounded-xl bg-[#080f20] border border-slate-700 text-sm text-white font-mono placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                onClick={() => void handlePaste()}
                title="Paste number from clipboard"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800 cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" />
              </button>
            </div>

            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-sm font-semibold text-white transition-colors cursor-pointer shrink-0"
            >
              {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              Identify Caller
            </button>
          </div>

          {validationError && (
            <div className="rounded-lg bg-red-950/50 border border-red-500/40 px-3.5 py-2 text-xs text-red-200">
              {validationError}
            </div>
          )}
        </form>

        {/* 3 One-Click Quick Test Numbers */}
        <div className="space-y-2">
          <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
            Quick Test Numbers (1-Click Lookup)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {QUICK_TEST_NUMBERS.map((sample) => {
              const badgeColor =
                sample.expectedBadge === 'Safe'
                  ? 'border-emerald-500/35 hover:border-emerald-400/70 bg-emerald-950/15'
                  : sample.expectedBadge === 'Spam'
                    ? 'border-amber-500/35 hover:border-amber-400/70 bg-amber-950/15'
                    : 'border-red-500/35 hover:border-red-400/70 bg-red-950/15';
              const tagColor =
                sample.expectedBadge === 'Safe'
                  ? 'text-emerald-300'
                  : sample.expectedBadge === 'Spam'
                    ? 'text-amber-300'
                    : 'text-red-300';
              return (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => handleQuickTest(sample.countryDial, sample.localNumber)}
                  className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${badgeColor}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{sample.label}</span>
                    <span className={`text-[10px] font-mono font-semibold uppercase ${tagColor}`}>
                      {sample.expectedBadge}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-slate-300 mt-1">
                    {sample.countryDial} {sample.localNumber}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">{sample.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Capacitor Native Android CallScreeningService Bridge Bar */}
        <div className="rounded-xl bg-[#070f21] border border-slate-800 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>
              {isNativePlatform()
                ? isCallScreeningRoleHeld() && canDrawOverlays()
                  ? 'Live Caller ID floating popup active on this device'
                  : 'Native Android APK detected — grant Overlay & Caller ID permissions'
                : 'Capacitor Android bridge ready (com.zentrix.cybershield)'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLiveCallerModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              Enable Live Caller ID
            </button>
            <button
              type="button"
              onClick={() => simulateIncomingCall(activeNumber || '+919876599003')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-slate-700 cursor-pointer whitespace-nowrap"
            >
              Test Incoming Call Alert
            </button>
          </div>
        </div>
      </div>

      {/* Enable Live Caller ID Permission Helper Modal */}
      {liveCallerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[#091122] border border-slate-700 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-cyan-400" />
                <h3 className="text-base font-bold text-white">Enable Live Caller ID</h3>
              </div>
              <button
                type="button"
                onClick={() => setLiveCallerModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isNativePlatform() ? (
              <div className="space-y-3 text-xs text-slate-300">
                <p>
                  Grant both Android permissions below so Zentrix CyberShield AI can display the floating Caller ID popup when a call arrives.
                </p>

                <div className="rounded-xl bg-[#050914] border border-slate-800 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-white">1. Display over other apps</p>
                    <p className="text-slate-400 mt-0.5">
                      {canDrawOverlays() ? 'Granted' : 'Required for the floating Caller ID popup'}
                    </p>
                  </div>
                  {canDrawOverlays() ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestOverlayPermission()}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer shrink-0"
                    >
                      Allow
                    </button>
                  )}
                </div>

                <div className="rounded-xl bg-[#050914] border border-slate-800 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-white">2. Default Caller ID &amp; Spam App</p>
                    <p className="text-slate-400 mt-0.5">
                      {isCallScreeningRoleHeld() ? 'Granted' : 'Lets Android screen incoming calls'}
                    </p>
                  </div>
                  {isCallScreeningRoleHeld() ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestCallScreeningRole()}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer shrink-0"
                    >
                      Set Default
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
                <p>
                  You are currently viewing the web/PWA version. Browsers cannot intercept live cellular ring screens directly—install the compiled <strong>Zentrix-CyberShield-Native-APK</strong> from GitHub Actions to enable the floating popup:
                </p>
                <ol className="list-decimal list-inside space-y-1.5 bg-[#050914] border border-slate-800 rounded-xl p-3.5">
                  <li>Push to <code className="text-cyan-300">main</code> and download <code className="text-cyan-300">Zentrix-CyberShield-Native-APK</code> from GitHub Actions.</li>
                  <li>Install the APK and open <strong>Settings &rarr; Apps &rarr; Special access &rarr; Display over other apps</strong>, then allow <strong>Zentrix CyberShield AI</strong>.</li>
                  <li>Open <strong>Settings &rarr; Apps &rarr; Default apps &rarr; Caller ID &amp; spam app</strong> and select <strong>Zentrix CyberShield AI</strong>.</li>
                </ol>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLiveCallerModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {reportNotice && (
        <div className="rounded-xl bg-emerald-950/45 border border-emerald-500/35 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{reportNotice}</span>
        </div>
      )}

      {/* Lookup Result Card */}
      {consensus && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-surface rounded-2xl p-5 sm:p-6 space-y-6 border border-slate-700/80"
        >
          {/* Identity + Gauge Header */}
          <div className="flex flex-col md:flex-row items-center md:items-start justify-between gap-6">
            <div className="flex-1 w-full space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${band.badgeClass}`}
                >
                  {displayScore >= 71 ? (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  ) : displayScore >= 31 ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  {dominantLabel !== 'Unknown' ? dominantLabel : band.label}
                </span>
                <span className="font-mono text-xs text-slate-400 bg-slate-900 border border-slate-800 px-2.5 py-1 rounded-full">
                  {activeNumber}
                </span>
                <span className="text-[11px] text-slate-400">
                  {consensus.totalReports} report{consensus.totalReports === 1 ? '' : 's'}
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="text-2xl font-bold text-white font-display flex items-center gap-2 flex-wrap">
                  <span>{resolvedCallerName}</span>
                  {displayScore <= 30 && consensus.totalReports > 0 && (
                    <BadgeCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  )}
                </h3>
                {consensus.fallbackReason && (
                  <p className="text-[11px] text-amber-300/90">{consensus.fallbackReason}</p>
                )}
              </div>

              {/* Indian Telecom Operator & Circle Badges */}
              {telecom && (
                <div className="flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#091329] border border-cyan-500/25 px-3 py-1.5 text-xs text-cyan-200">
                    <Radio className="w-3.5 h-3.5 text-cyan-400" />
                    {serverData?.externalCarrierInfo?.carrier || telecom.operator}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#091329] border border-slate-700 px-3 py-1.5 text-xs text-slate-200">
                    <MapPin className="w-3.5 h-3.5 text-blue-400" />
                    {serverData?.externalCarrierInfo?.location || telecom.circle}
                  </span>
                  <span className="inline-flex items-center rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-400">
                    {telecom.seriesType}
                  </span>
                </div>
              )}

              {/* Primary Action Row */}
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setReportCategory(displayScore >= 60 ? 'Financial Fraud' : 'Spam/Telemarketer');
                    setReportModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600/90 hover:bg-red-500 text-xs font-semibold text-white cursor-pointer transition-colors"
                >
                  <Flag className="w-3.5 h-3.5" />
                  Report This Number
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReportCategory('Safe');
                    setReportModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 text-xs font-semibold text-emerald-200 cursor-pointer transition-colors"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Mark Safe / Suggest Name
                </button>
                <button
                  type="button"
                  onClick={() => void handleRefreshAi()}
                  disabled={loadingAi}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:border-cyan-500/40 text-xs font-medium text-cyan-200 cursor-pointer disabled:opacity-60"
                >
                  {loadingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-cyan-400" />}
                  Refresh AI Verdict
                </button>
              </div>
            </div>

            {/* Dynamic SVG Radial Risk & Spam Score Gauge (0-100) */}
            <RiskScoreGauge score={displayScore} size={154} />
          </div>

          {/* Gemini AI Threat Verdict */}
          <div className="rounded-xl bg-[#070f21] border border-cyan-500/25 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                <Sparkles className="w-4 h-4" />
                AI Threat Verdict {serverData?.aiInsight ? '(Gemini AI)' : '(Pattern Engine)'}
              </div>
              {serverData?.aiInsightNotice && (
                <span className="text-[11px] text-amber-300/90">AI busy — fallback active</span>
              )}
            </div>
            <p className="text-sm font-semibold text-white">{aiVerdictTitle}</p>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{aiSummary}</p>
            {serverData?.aiInsight?.recommendations?.length ? (
              <ul className="space-y-1 pt-1">
                {serverData.aiInsight.recommendations.slice(0, 3).map((rec, i) => (
                  <li key={i} className="text-xs text-slate-300 flex items-start gap-2">
                    <span className="text-cyan-400 mt-0.5">•</span>
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {/* Category Report Breakdown */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {PHONE_REPORT_CATEGORIES.map((cat) => {
              const count = consensus.categoryCounts[cat];
              const pct = consensus.totalReports > 0 ? Math.round((count / consensus.totalReports) * 100) : 0;
              const barColor =
                cat === 'Safe'
                  ? 'bg-emerald-500'
                  : cat === 'Spam/Telemarketer'
                    ? 'bg-amber-500'
                    : cat === 'Harassment'
                      ? 'bg-orange-500'
                      : 'bg-red-500';
              return (
                <div key={cat} className="rounded-xl bg-[#080f20] border border-slate-800 p-3 space-y-1.5">
                  <p className="text-[11px] text-slate-400 truncate">{cat}</p>
                  <p className="font-mono text-lg font-semibold text-white tabular-nums">{count}</p>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Recent User Comments */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-cyan-400" />
                Recent Community Reports &amp; Comments
              </h4>
              <span className="text-[11px] text-slate-400">
                Source: {consensus.source === 'supabase' ? 'Supabase phone_reports' : 'Local Demo Store'}
              </span>
            </div>

            {consensus.recentComments.length > 0 ? (
              <div className="space-y-2.5">
                {consensus.recentComments.map((item) => {
                  const tagCls =
                    item.category === 'Safe'
                      ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                      : item.category === 'Spam/Telemarketer'
                        ? 'text-amber-300 bg-amber-500/15 border-amber-500/30'
                        : 'text-red-300 bg-red-500/15 border-red-500/30';
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[#080f20] border border-slate-800/90 p-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-white">{item.caller_name}</span>
                          <span className={`text-[10px] font-medium border rounded-full px-2 py-0.5 ${tagCls}`}>
                            {item.category}
                          </span>
                          {item.is_demo && (
                            <span className="text-[10px] text-slate-500">Demo</span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-slate-500">
                          {new Date(item.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      {item.comment && <p className="text-xs text-slate-300 leading-relaxed">{item.comment}</p>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center space-y-2">
                <p className="text-sm text-slate-300">No community reports for this number yet.</p>
                <p className="text-xs text-slate-500">
                  Be the first to identify this caller so other users stay protected.
                </p>
              </div>
            )}
          </div>
        </motion.div>
      )}

      {/* Report This Number Modal */}
      {reportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[#091122] border border-slate-700 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">Report This Number</h3>
                <p className="text-xs font-mono text-cyan-300 mt-0.5">{activeNumber}</p>
              </div>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleReportSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Caller Name / Entity Identity
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={reportName}
                  onChange={(e) => setReportName(e.target.value)}
                  placeholder="e.g. Fake SBI KYC Desk, Delivery Boy, HDFC Promo"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050914] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Category</label>
                <select
                  value={reportCategory}
                  onChange={(e) => setReportCategory(e.target.value as PhoneReportCategory)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050914] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                >
                  {PHONE_REPORT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Comment / What happened?
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={reportComment}
                  onChange={(e) => setReportComment(e.target.value)}
                  placeholder="Share brief warning signs (never include your OTP or PIN)."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050914] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setReportModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReport || reportName.trim().length < 2}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                >
                  {submittingReport && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Submit Report
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Optional Advanced Screener, Blocklist Export & Cloud SQL Manifest Directory */}
      {showAdvancedScreener && (
        <div className="pt-2 border-t border-slate-800">
          <CallerIdView language={language} initialPhone={activeNumber} />
        </div>
      )}
    </div>
  );
}
