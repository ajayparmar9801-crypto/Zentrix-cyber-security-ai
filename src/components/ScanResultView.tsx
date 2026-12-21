import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { getRiskColorClasses, getRiskLabel } from '../lib/domain.ts';
import { downloadScanPdfReport } from '../lib/pdf.ts';
import { authFetch } from '../lib/firebase.ts';

export interface ScanRecord {
  id: number;
  scanType: string;
  targetLabel: string;
  targetHash: string;
  riskScore: number;
  riskLevel: string;
  language: string;
  createdAt: string;
}

export interface ScanResultRecord {
  verdictTitle: string;
  summary: string;
  evidenceSignals: Array<{ name: string; status: string; detail: string }>;
  redFlags: string[];
  recommendations: string[];
  technicalDetails: Record<string, unknown>;
  sourcesChecked: Array<{ provider: string; status: string; note: string }>;
  disclaimer: string;
}

export function ScanResultView({
  scan,
  result,
  onInspectUrl,
}: {
  scan: ScanRecord;
  result: ScanResultRecord;
  onInspectUrl?: (url: string) => void;
}) {
  const [savingPdf, setSavingPdf] = useState(false);
  const [pdfMessage, setPdfMessage] = useState<string | null>(null);

  const colors = getRiskColorClasses(scan.riskLevel);
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.max(0, Math.min(100, scan.riskScore)) / 100) * circumference;

  const handleDownloadPdf = async () => {
    setSavingPdf(true);
    setPdfMessage(null);
    try {
      downloadScanPdfReport({
        id: scan.id,
        scanType: scan.scanType,
        targetLabel: scan.targetLabel,
        targetHash: scan.targetHash,
        riskScore: scan.riskScore,
        riskLevel: scan.riskLevel,
        createdAt: scan.createdAt,
        verdictTitle: result.verdictTitle,
        summary: result.summary,
        redFlags: result.redFlags || [],
        recommendations: result.recommendations || [],
        evidenceSignals: result.evidenceSignals || [],
        sourcesChecked: result.sourcesChecked || [],
        disclaimer: result.disclaimer,
      });
      await authFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          scanId: scan.id,
          title: `${scan.scanType.toUpperCase()} Report: ${result.verdictTitle}`,
          reportType: 'scan_pdf',
          summary: result.summary.slice(0, 480),
        }),
      });
      setPdfMessage('PDF report downloaded and recorded in Reports.');
    } catch {
      setPdfMessage('PDF downloaded. Could not record metadata entry.');
    } finally {
      setSavingPdf(false);
    }
  };

  const formatSourceStatus = (status: string) => {
    switch (status) {
      case 'checked_clean':
        return 'No match found';
      case 'checked_flagged':
        return 'Threat matched';
      case 'not_configured':
        return 'Not configured';
      default:
        return 'Unavailable';
    }
  };

  const isRisky = scan.riskLevel === 'high' || scan.riskLevel === 'critical';

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="glass-surface rounded-xl p-6 space-y-6"
    >
      {/* Top Verdict Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-slate-700/40">
        <div className="flex items-start gap-5 min-w-0">
          {/* SVG Risk Gauge */}
          <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
            <svg className="w-28 h-28 -rotate-90" viewBox="0 0 110 110" aria-hidden="true">
              <circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke="rgba(148,163,184,0.16)"
                strokeWidth="8"
              />
              <motion.circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: dashOffset }}
                transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                className={colors.text}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={`font-mono text-2xl font-semibold tabular-nums ${colors.text}`}>
                {scan.riskScore}
              </span>
              <span className="text-[11px] text-slate-400">out of 100</span>
            </div>
          </div>

          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className={`font-medium ${colors.text}`}>{getRiskLabel(scan.riskLevel)}</span>
              <span aria-hidden="true">·</span>
              <span>{scan.scanType.toUpperCase()} Inspection</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{new Date(scan.createdAt).toLocaleString()}</span>
            </div>
            <h3 className="text-xl font-semibold text-white leading-snug">{result.verdictTitle}</h3>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">{result.summary}</p>
            <p className="text-xs font-mono text-slate-400 truncate max-w-xl">
              Target: {scan.targetLabel} · Hash: {scan.targetHash.slice(0, 16)}…
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={savingPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {savingPdf ? 'Preparing PDF...' : 'Download PDF Report'}
          </button>
          {pdfMessage && <span className="text-xs text-cyan-300">{pdfMessage}</span>}
        </div>
      </div>

      {/* Warning Signs & Recommended Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            {isRisky ? (
              <ShieldAlert className="w-4 h-4 text-red-400" />
            ) : (
              <Info className="w-4 h-4 text-cyan-400" />
            )}
            <span>Observed Warning Signs</span>
          </div>
          {result.redFlags.length > 0 ? (
            <ul className="space-y-2.5">
              {result.redFlags.map((flag, i) => (
                <li
                  key={i}
                  className="text-sm text-slate-200 leading-relaxed pb-2.5 border-b border-slate-800/70 last:border-b-0 flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                  <span>{flag}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400 leading-relaxed">
              No explicit scam or phishing red flags stood out in the provided input. Remain cautious before sharing credentials or approving payments.
            </p>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Recommended Protective Steps</span>
          </div>
          <ul className="space-y-2.5">
            {result.recommendations.map((rec, i) => (
              <li
                key={i}
                className="text-sm text-slate-200 leading-relaxed pb-2.5 border-b border-slate-800/70 last:border-b-0 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <span>{rec}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Technical Evidence Signals Table */}
      {result.evidenceSignals && result.evidenceSignals.length > 0 && (
        <div className="space-y-3 pt-4 border-t border-slate-700/40">
          <h4 className="text-sm font-semibold text-white">Technical Evidence Signals</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-700/50 text-xs text-slate-400">
                  <th className="py-2 pr-4 font-medium">Check</th>
                  <th className="py-2 pr-4 font-medium">Finding</th>
                  <th className="py-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {result.evidenceSignals.map((sig, idx) => (
                  <tr key={idx} className="border-b border-slate-800/60 last:border-b-0">
                    <td className="py-2.5 pr-4 font-medium text-slate-200 whitespace-nowrap">{sig.name}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <span
                        className={
                          sig.status === 'risk'
                            ? 'text-red-400 font-medium'
                            : sig.status === 'warning'
                              ? 'text-amber-400 font-medium'
                              : sig.status === 'pass'
                                ? 'text-emerald-400 font-medium'
                                : 'text-cyan-300'
                        }
                      >
                        {sig.status === 'risk'
                          ? 'Risk Signal'
                          : sig.status === 'warning'
                            ? 'Caution'
                            : sig.status === 'pass'
                              ? 'Verified Signal'
                              : 'Observed'}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-300">{sig.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* External Threat Sources Checked */}
      {result.sourcesChecked && result.sourcesChecked.length > 0 && (
        <div className="space-y-3 pt-4 border-t border-slate-700/40">
          <h4 className="text-sm font-semibold text-white">Verification Sources Status</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {result.sourcesChecked.map((src, idx) => (
              <div key={idx} className="py-3 px-4 rounded-lg bg-[#080f20] border border-slate-800">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-200">{src.provider}</span>
                  <span
                    className={
                      src.status === 'checked_flagged'
                        ? 'text-red-400'
                        : src.status === 'checked_clean'
                          ? 'text-emerald-400'
                          : 'text-slate-400'
                    }
                  >
                    {formatSourceStatus(src.status)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{src.note}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Optional follow-up inspect URL action */}
      {onInspectUrl &&
        typeof result.technicalDetails?.['safePreview'] === 'string' &&
        /^https?:\/\//i.test(result.technicalDetails['safePreview']) && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onInspectUrl(String(result.technicalDetails['safePreview']))}
              className="inline-flex items-center gap-2 text-xs text-cyan-300 hover:text-cyan-200 underline underline-offset-4 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Run deep URL security inspection on destination
            </button>
          </div>
        )}

      {/* Integrity disclaimer */}
      <p className="text-xs text-slate-400 pt-3 border-t border-slate-800/80 leading-relaxed">
        {result.disclaimer}
      </p>
    </motion.section>
  );
}
