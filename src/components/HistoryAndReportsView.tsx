import { useEffect, useState } from 'react';
import { ArrowLeft, Download, FileText, Search, Trash2 } from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import { getRiskColorClasses, getRiskLabel } from '../lib/domain.ts';
import { downloadScanPdfReport } from '../lib/pdf.ts';
import { ScanResultView, type ScanRecord, type ScanResultRecord } from './ScanResultView.tsx';

interface ScanListRow {
  id: number;
  scanType: string;
  targetLabel: string;
  targetHash: string;
  riskScore: number;
  riskLevel: string;
  language: string;
  createdAt: string;
  verdictTitle: string | null;
  summary: string | null;
}

interface ReportRow {
  id: number;
  scanId: number | null;
  title: string;
  reportType: string;
  summary: string;
  createdAt: string;
}

export function HistoryAndReportsView({
  mode,
  selectedScanId,
  onSelectScanId,
  onNavigate,
}: {
  mode: 'history' | 'reports';
  selectedScanId: number | null;
  onSelectScanId: (id: number | null) => void;
  onNavigate: (tab: string) => void;
}) {
  const [scans, setScans] = useState<ScanListRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [detail, setDetail] = useState<{ scan: ScanRecord; result: ScanResultRecord } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [riskFilter, setRiskFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);

  const loadList = async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'history') {
        const params = new URLSearchParams();
        if (typeFilter !== 'all') params.set('type', typeFilter);
        if (riskFilter !== 'all') params.set('riskLevel', riskFilter);
        const resp = await authFetch(`/api/scans?${params.toString()}`);
        const json = await readJsonResponse<any>(resp);
        if (!resp.ok) throw new Error(json.error || 'Failed to load scans.');
        setScans(json.scans || []);
      } else {
        const resp = await authFetch('/api/reports');
        const json = await readJsonResponse<any>(resp);
        if (!resp.ok) throw new Error(json.error || 'Failed to load reports.');
        setReports(json.reports || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, [mode, typeFilter, riskFilter]);

  useEffect(() => {
    if (!selectedScanId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const resp = await authFetch(`/api/scans/${selectedScanId}`);
        const json = await readJsonResponse<any>(resp);
        if (!cancelled && resp.ok) setDetail(json);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedScanId]);

  const handleDelete = async (id: number) => {
    try {
      const resp = await authFetch(`/api/scans/${id}`, { method: 'DELETE' });
      if (resp.ok) {
        setScans((prev) => prev.filter((s) => s.id !== id));
        if (selectedScanId === id) onSelectScanId(null);
      }
    } catch {
      setError('Could not delete scan record.');
    }
  };

  const handleDownloadSavedReport = async (report: ReportRow) => {
    if (!report.scanId) return;
    try {
      const resp = await authFetch(`/api/scans/${report.scanId}`);
      const json = await readJsonResponse<any>(resp);
      if (resp.ok && json.scan && json.result) {
        downloadScanPdfReport({
          id: json.scan.id,
          scanType: json.scan.scanType,
          targetLabel: json.scan.targetLabel,
          targetHash: json.scan.targetHash,
          riskScore: json.scan.riskScore,
          riskLevel: json.scan.riskLevel,
          createdAt: json.scan.createdAt,
          verdictTitle: json.result.verdictTitle,
          summary: json.result.summary,
          redFlags: json.result.redFlags || [],
          recommendations: json.result.recommendations || [],
          evidenceSignals: json.result.evidenceSignals || [],
          sourcesChecked: json.result.sourcesChecked || [],
          disclaimer: json.result.disclaimer,
        });
      }
    } catch {
      setError('Could not re-generate PDF for this report.');
    }
  };

  if (detail && mode === 'history') {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onSelectScanId(null)}
          className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Scan History
        </button>
        <ScanResultView scan={detail.scan} result={detail.result} />
      </div>
    );
  }

  const filteredScans = scans.filter((s) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      s.targetLabel.toLowerCase().includes(q) ||
      (s.verdictTitle || '').toLowerCase().includes(q) ||
      s.scanType.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {mode === 'history' ? (
        <div className="glass-surface rounded-xl p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Scan History</h2>
              <p className="text-xs text-slate-400">Click any row to open its full evidence breakdown or export a PDF report.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search target..."
                  className="pl-8 pr-3 py-2 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-slate-200 focus:outline-none"
              >
                <option value="all">All types</option>
                <option value="url">URL</option>
                <option value="sms">SMS / WhatsApp</option>
                <option value="email">Email</option>
                <option value="qr">QR Code</option>
                <option value="upi">UPI</option>
                <option value="phone">Phone</option>
                <option value="file">File Hash</option>
                <option value="job">Job Offer</option>
                <option value="investment">Investment</option>
              </select>
              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-slate-200 focus:outline-none"
              >
                <option value="all">All risk levels</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="moderate">Moderate</option>
                <option value="low">Low</option>
                <option value="insufficient_evidence">Insufficient Evidence</option>
              </select>
            </div>
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}

          {loading ? (
            <div className="space-y-2 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 rounded-lg bg-slate-900/80" />
              ))}
            </div>
          ) : filteredScans.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Type</th>
                    <th className="py-2.5 pr-4 font-medium">Target / Finding</th>
                    <th className="py-2.5 pr-4 font-medium">Assessment</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Score</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Date</th>
                    <th className="py-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {filteredScans.map((row) => {
                    const colors = getRiskColorClasses(row.riskLevel);
                    return (
                      <tr
                        key={row.id}
                        className="border-b border-slate-800/60 last:border-b-0 hover:bg-slate-800/35 transition-colors"
                      >
                        <td
                          onClick={() => onSelectScanId(row.id)}
                          className="py-3 pr-4 font-mono text-xs uppercase text-slate-300 cursor-pointer whitespace-nowrap"
                        >
                          {row.scanType}
                        </td>
                        <td
                          onClick={() => onSelectScanId(row.id)}
                          className="py-3 pr-4 cursor-pointer max-w-sm"
                        >
                          <p className="text-slate-100 truncate">{row.verdictTitle || row.targetLabel}</p>
                          <p className="text-xs font-mono text-slate-400 truncate">{row.targetLabel}</p>
                        </td>
                        <td
                          onClick={() => onSelectScanId(row.id)}
                          className={`py-3 pr-4 text-xs font-medium cursor-pointer whitespace-nowrap ${colors.text}`}
                        >
                          {getRiskLabel(row.riskLevel)}
                        </td>
                        <td
                          onClick={() => onSelectScanId(row.id)}
                          className={`py-3 pr-4 font-mono text-right tabular-nums cursor-pointer ${colors.text}`}
                        >
                          {row.riskScore}
                        </td>
                        <td
                          onClick={() => onSelectScanId(row.id)}
                          className="py-3 pr-4 font-mono text-xs text-slate-400 text-right tabular-nums cursor-pointer whitespace-nowrap"
                        >
                          {new Date(row.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDelete(row.id)}
                            title="Delete scan record"
                            className="p-1.5 text-slate-500 hover:text-red-400 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 text-center space-y-3">
              <FileText className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-sm text-slate-300">No scan records match your filters yet.</p>
              <button
                type="button"
                onClick={() => onNavigate('url-scanner')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
              >
                Open URL Scanner
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="glass-surface rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-white">Saved Security Reports</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Every time you download a PDF security report from a scan result, its summary reference is archived here.
            </p>
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          {loading ? (
            <div className="space-y-2 animate-pulse">
              {[1, 2].map((i) => (
                <div key={i} className="h-16 rounded-lg bg-slate-900/80" />
              ))}
            </div>
          ) : reports.length > 0 ? (
            <div className="divide-y divide-slate-800/80">
              {reports.map((report) => (
                <div key={report.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">{report.title}</h3>
                    <p className="text-xs text-slate-400 line-clamp-2 max-w-2xl">{report.summary}</p>
                    <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {report.reportType} · {new Date(report.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {report.scanId && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadSavedReport(report)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-sm text-slate-300">No reports exported yet.</p>
              <p className="text-xs text-slate-400">Run a scan and click Download PDF Report to save your first formal record.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
