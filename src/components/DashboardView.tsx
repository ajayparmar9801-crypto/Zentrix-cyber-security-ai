import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Globe,
  Laptop,
  Phone,
  QrCode,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import { getRiskColorClasses, getRiskLabel, PLAN_CATALOG } from '../lib/domain.ts';

interface DashboardData {
  stats: {
    totalScans: number;
    highRiskCount: number;
    avgRiskScore: number;
    savedReports: number;
    openAlerts: number;
  };
  typeBreakdown: Array<{ type: string; count: number }>;
  dailyTimeline: Array<{ date: string; scans: number; flagged: number }>;
  recentScans: Array<{
    id: number;
    scanType: string;
    targetLabel: string;
    riskScore: number;
    riskLevel: string;
    createdAt: string;
  }>;
  alerts: Array<{
    id: number;
    severity: string;
    title: string;
    message: string;
    acknowledged: boolean;
    createdAt: string;
  }>;
  integrations?: Record<string, boolean>;
}

export function DashboardView({
  monthlyUsed,
  monthlyLimit,
  planCode,
  onNavigate,
  onOpenScan,
}: {
  monthlyUsed: number;
  monthlyLimit: number;
  planCode: string;
  onNavigate: (tab: string) => void;
  onOpenScan: (scanId: number) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await authFetch('/api/dashboard');
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Failed to load dashboard.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const acknowledgeAlert = async (alertId: number) => {
    try {
      const resp = await authFetch(`/api/alerts/${alertId}/acknowledge`, { method: 'PATCH' });
      if (resp.ok) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                alerts: prev.alerts.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)),
                stats: { ...prev.stats, openAlerts: Math.max(0, prev.stats.openAlerts - 1) },
              }
            : prev,
        );
      }
    } catch {
      // ignore transient UI error
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 rounded-xl bg-slate-900/80 border border-slate-800" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-900/80 border border-slate-800" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="glass-surface rounded-xl p-6 text-sm text-red-300 flex items-center justify-between gap-4">
        <span>{error || 'Dashboard data unavailable.'}</span>
        <button
          type="button"
          onClick={() => void load()}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const quotaPct = Math.min(100, Math.round((monthlyUsed / Math.max(1, monthlyLimit)) * 100));

  return (
    <div className="space-y-8">
      {/* KPI Metrics Row — strictly real persisted PostgreSQL counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-surface rounded-xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">Total Scans Saved</p>
          <p className="font-mono text-2xl font-semibold text-white tabular-nums">{data.stats.totalScans}</p>
          <p className="text-xs text-slate-400 tabular-nums">
            {monthlyUsed}/{monthlyLimit} used this month (
            {PLAN_CATALOG.find((p) => p.code === planCode)?.name ?? planCode.replace('_', ' ')})
          </p>
        </div>
        <div className="glass-surface rounded-xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">High &amp; Critical Findings</p>
          <p className="font-mono text-2xl font-semibold text-red-400 tabular-nums">{data.stats.highRiskCount}</p>
          <p className="text-xs text-slate-400">{data.stats.openAlerts} unacknowledged alert(s)</p>
        </div>
        <div className="glass-surface rounded-xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">Average Risk Score</p>
          <p className="font-mono text-2xl font-semibold text-cyan-300 tabular-nums">
            {data.stats.totalScans > 0 ? `${data.stats.avgRiskScore}/100` : '—'}
          </p>
          <p className="text-xs text-slate-400">
            {data.stats.totalScans > 0 ? 'Across recorded scans' : 'Run a scan to calculate'}
          </p>
        </div>
        <div className="glass-surface rounded-xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">Saved PDF Reports</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 tabular-nums">{data.stats.savedReports}</p>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-xs text-cyan-300 hover:text-cyan-200 underline underline-offset-4 cursor-pointer"
          >
            Open reports archive
          </button>
        </div>
      </div>

      {/* Quick Scanner Launchers */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('caller-id')}
          className="glass-surface hover:border-cyan-500/40 rounded-xl p-5 text-left transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <Phone className="w-5 h-5 text-cyan-400" />
            <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-300 transition-colors" />
          </div>
          <h3 className="text-sm font-semibold text-white mt-3">Phone &amp; Caller ID</h3>
          <p className="text-xs text-slate-400 mt-1">Truecaller-style lookup, telecom badge &amp; spam gauge.</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('url-scanner')}
          className="glass-surface hover:border-cyan-500/40 rounded-xl p-5 text-left transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <Globe className="w-5 h-5 text-cyan-400" />
            <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-300 transition-colors" />
          </div>
          <h3 className="text-sm font-semibold text-white mt-3">Scan Website URL</h3>
          <p className="text-xs text-slate-400 mt-1">Inspect SSL, redirects, and phishing patterns.</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('scam-sms')}
          className="glass-surface hover:border-cyan-500/40 rounded-xl p-5 text-left transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <Search className="w-5 h-5 text-blue-400" />
            <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-300 transition-colors" />
          </div>
          <h3 className="text-sm font-semibold text-white mt-3">Scam SMS / WhatsApp Check</h3>
          <p className="text-xs text-slate-400 mt-1">Gemini AI detects phishing links, KYC &amp; bill scams.</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('qr-scanner')}
          className="glass-surface hover:border-cyan-500/40 rounded-xl p-5 text-left transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <QrCode className="w-5 h-5 text-emerald-400" />
            <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-300 transition-colors" />
          </div>
          <h3 className="text-sm font-semibold text-white mt-3">Inspect QR Code</h3>
          <p className="text-xs text-slate-400 mt-1">Decode via camera or image before opening anything.</p>
        </button>
      </div>

      {/* Featured Browser Device & Folder Audit Launcher */}
      <button
        type="button"
        onClick={() => onNavigate('device-scanner')}
        className="w-full glass-surface hover:border-cyan-500/40 rounded-xl p-5 text-left transition-colors group cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3">
          <Laptop className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-white">Device Security &amp; Folder Audit</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Audit browser security, site permissions, passkey support, and locally hash files/folders with SHA-256 (zero upload).
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 group-hover:text-cyan-200 whitespace-nowrap shrink-0">
          Run Audit
          <ArrowRight className="w-4 h-4" />
        </span>
      </button>

      {/* Main Analytics + Alerts Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 glass-surface rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">Scan Activity Breakdown</h2>
              <p className="text-xs text-slate-400 mt-0.5">Recorded scans from your account history</p>
            </div>
            <span className="text-xs font-mono text-slate-400 tabular-nums">{quotaPct}% quota used</span>
          </div>

          {data.dailyTimeline.length > 0 ? (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.dailyTimeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                    tickFormatter={(v) => String(v).slice(5)}
                  />
                  <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#091122',
                      borderColor: 'rgba(148,163,184,0.2)',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="scans" name="Total Scans" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="flagged" name="High/Critical" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex flex-col items-center justify-center text-center border border-dashed border-slate-800 rounded-lg p-6 space-y-3">
              <FileText className="w-8 h-8 text-slate-500" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-200">No scan analytics yet</p>
                <p className="text-xs text-slate-400 max-w-sm">
                  Once you run your first URL, SMS, email, or QR check, your real activity chart will appear here.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('url-scanner')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
              >
                Run First Scan
              </button>
            </div>
          )}

          {/* Monthly Quota Bar */}
          <div className="pt-3 border-t border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Monthly Scan Allowance</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {monthlyUsed} / {monthlyLimit}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${quotaPct >= 90 ? 'bg-red-500' : 'bg-cyan-400'}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Security Alerts */}
        <div className="lg:col-span-5 glass-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Security Alerts</h2>
            <span className="text-xs text-slate-400 tabular-nums">{data.stats.openAlerts} open</span>
          </div>
          {data.alerts.length > 0 ? (
            <div className="space-y-3">
              {data.alerts.slice(0, 5).map((alert) => (
                <div
                  key={alert.id}
                  className="pb-3 border-b border-slate-800/80 last:border-b-0 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs">
                      {alert.severity === 'critical' ? (
                        <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                      <span className="font-medium text-slate-100">{alert.title}</span>
                    </div>
                    {!alert.acknowledged ? (
                      <button
                        type="button"
                        onClick={() => void acknowledgeAlert(alert.id)}
                        className="text-[11px] text-cyan-300 hover:text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 whitespace-nowrap shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        Reviewed
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed pl-6">{alert.message}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400 py-8 text-center">
              No active high-risk alerts. High and critical scan findings automatically generate alerts here.
            </p>
          )}
        </div>
      </div>

      {/* Recent Scans Table */}
      <div className="glass-surface rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Recent Scans</h2>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs text-cyan-300 hover:text-cyan-200 cursor-pointer"
          >
            View full history
          </button>
        </div>

        {data.recentScans.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-700/60 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium">Target</th>
                  <th className="py-2.5 pr-4 font-medium">Risk Assessment</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Score</th>
                  <th className="py-2.5 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {data.recentScans.map((scan) => {
                  const riskColors = getRiskColorClasses(scan.riskLevel);
                  return (
                    <tr
                      key={scan.id}
                      onClick={() => onOpenScan(scan.id)}
                      className="border-b border-slate-800/60 last:border-b-0 hover:bg-slate-800/35 cursor-pointer transition-colors"
                    >
                      <td className="py-3 pr-4 font-mono text-xs text-slate-300 uppercase whitespace-nowrap">
                        {scan.scanType}
                      </td>
                      <td className="py-3 pr-4 text-slate-200 max-w-xs truncate">{scan.targetLabel}</td>
                      <td className={`py-3 pr-4 text-xs font-medium whitespace-nowrap ${riskColors.text}`}>
                        {getRiskLabel(scan.riskLevel)}
                      </td>
                      <td className={`py-3 pr-4 font-mono text-right tabular-nums ${riskColors.text}`}>
                        {scan.riskScore}
                      </td>
                      <td className="py-3 text-right font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(scan.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-400 py-6">
            Your scan history is currently empty. Select a scanner from the sidebar to check a URL, message, email, UPI handle, or QR code.
          </p>
        )}
      </div>

      {/* Connected Integrations Transparency Row */}
      {data.integrations && (
        <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
          {[
            { label: 'AI Analysis Engine', active: data.integrations['geminiAi'] },
            { label: 'Google Safe Browsing', active: data.integrations['googleSafeBrowsing'] },
            { label: 'VirusTotal Feed', active: data.integrations['virusTotal'] },
            { label: 'WHOIS Provider', active: data.integrations['whoisProvider'] },
            { label: 'Razorpay Billing', active: data.integrations['razorpay'] },
            { label: 'Stripe Billing', active: data.integrations['stripe'] },
          ].map((item) => (
            <div key={item.label} className="space-y-0.5">
              <p className="text-slate-300 font-medium">{item.label}</p>
              <p className={item.active ? 'text-emerald-400' : 'text-slate-500'}>
                {item.active ? 'Configured' : 'Not configured'}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
