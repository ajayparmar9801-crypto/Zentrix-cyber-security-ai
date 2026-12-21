import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';

interface AdminOverview {
  totals: {
    users: number;
    workspaces: number;
    scans: number;
    threats: number;
    tickets: number;
    apiKeys: number;
  };
  users: Array<{ id: number; email: string; role: string; status: string; planCode: string | null; createdAt: string }>;
  workspaces: Array<{ id: number; name: string; workspaceType: string; industry: string; createdAt: string }>;
  tickets: Array<{ id: number; subject: string; category: string; priority: string; status: string; description: string; adminResponse: string }>;
  auditLogs: Array<{ id: number; action: string; resourceType: string; resourceId: string; createdAt: string }>;
  threats: Array<{ id: number; indicatorType: string; category: string; severity: string; safeDescriptor: string; createdAt: string }>;
  threatIntelligence: Array<{ id: number; indicatorType: string; displayMask: string; threatCategory: string; reportCount: number; verified: boolean }>;
  integrations: Record<string, boolean>;
}

export function AdminDashboardView() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<'users' | 'tickets' | 'threats' | 'audit'>('users');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ticketReply, setTicketReply] = useState<Record<number, string>>({});

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await authFetch('/api/admin/overview');
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Administrator access required.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleUserStatus = async (userId: number, currentStatus: string) => {
    const nextStatus = currentStatus === 'suspended' ? 'active' : 'suspended';
    try {
      const resp = await authFetch(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (resp.ok) await load();
    } catch {
      setError('Could not update user status.');
    }
  };

  const resolveTicket = async (ticketId: number, status: 'in_progress' | 'resolved') => {
    try {
      const resp = await authFetch(`/api/admin/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          adminResponse: ticketReply[ticketId] || 'Reviewed by Zentrix Security Operations.',
        }),
      });
      if (resp.ok) await load();
    } catch {
      setError('Could not update support ticket.');
    }
  };

  const verifyIndicator = async (id: number) => {
    try {
      const resp = await authFetch(`/api/admin/threat-intel/${id}/verify`, { method: 'PATCH' });
      if (resp.ok) await load();
    } catch {
      setError('Could not verify indicator.');
    }
  };

  if (loading) {
    return <div className="h-64 rounded-xl bg-slate-900/70 border border-slate-800 animate-pulse" />;
  }

  if (error || !data) {
    return (
      <div className="glass-surface rounded-xl p-6 text-sm text-red-300 flex items-center gap-3">
        <ShieldAlert className="w-5 h-5 shrink-0" />
        <span>{error || 'Administrator console unavailable.'}</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Real aggregate KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Users', value: data.totals.users },
          { label: 'Workspaces', value: data.totals.workspaces },
          { label: 'Total Scans', value: data.totals.scans },
          { label: 'Flagged Threats', value: data.totals.threats },
          { label: 'Support Tickets', value: data.totals.tickets },
          { label: 'API Keys', value: data.totals.apiKeys },
        ].map((item) => (
          <div key={item.label} className="glass-surface rounded-xl p-4">
            <p className="text-xs text-slate-400">{item.label}</p>
            <p className="font-mono text-2xl font-semibold text-white mt-1 tabular-nums">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap gap-1 p-1 bg-[#080f20] border border-slate-800 rounded-lg w-fit">
        {[
          { id: 'users', label: 'Users & Workspaces' },
          { id: 'tickets', label: 'Support Tickets' },
          { id: 'threats', label: 'Threat Intel' },
          { id: 'audit', label: 'Audit Logs' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === t.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'users' && (
        <div className="glass-surface rounded-xl p-6 space-y-5">
          <h3 className="text-base font-semibold text-white">Registered Users</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-700/60 text-xs text-slate-400">
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {data.users.map((u) => (
                  <tr key={u.id} className="border-b border-slate-800/60 last:border-b-0">
                    <td className="py-2.5 pr-4 text-slate-200">{u.email}</td>
                    <td className="py-2.5 pr-4 text-slate-300">{u.role}</td>
                    <td className="py-2.5 pr-4 font-mono text-cyan-300">{u.planCode || 'FREE'}</td>
                    <td className={`py-2.5 pr-4 ${u.status === 'suspended' ? 'text-red-400' : 'text-emerald-400'}`}>
                      {u.status}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void toggleUserStatus(u.id, u.status)}
                        className="text-slate-300 hover:text-white underline underline-offset-4 cursor-pointer"
                      >
                        {u.status === 'suspended' ? 'Activate' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'tickets' && (
        <div className="glass-surface rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-white">Support Queue</h3>
          {data.tickets.length > 0 ? (
            <div className="divide-y divide-slate-800/80">
              {data.tickets.map((t) => (
                <div key={t.id} className="py-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-sm font-semibold text-white">{t.subject}</span>
                    <span className="text-slate-400">
                      {t.category} · {t.priority} · {t.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{t.description}</p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={ticketReply[t.id] ?? t.adminResponse}
                      onChange={(e) => setTicketReply((p) => ({ ...p, [t.id]: e.target.value }))}
                      placeholder="Admin response note..."
                      className="flex-1 px-3 py-1.5 rounded bg-[#080f20] border border-slate-700 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void resolveTicket(t.id, 'resolved')}
                      className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs cursor-pointer"
                    >
                      Mark Resolved
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No support tickets submitted yet.</p>
          )}
        </div>
      )}

      {tab === 'threats' && (
        <div className="glass-surface rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-white">Community Threat Intelligence</h3>
          {data.threatIntelligence.length > 0 ? (
            <div className="divide-y divide-slate-800/80">
              {data.threatIntelligence.map((entry) => (
                <div key={entry.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="text-slate-200 font-medium">
                      {entry.indicatorType.toUpperCase()}: {entry.displayMask}
                    </p>
                    <p className="text-slate-400">
                      {entry.threatCategory} · {entry.reportCount} report(s)
                    </p>
                  </div>
                  {entry.verified ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Verified
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void verifyIndicator(entry.id)}
                      className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    >
                      Verify Indicator
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No community fraud indicators submitted yet.</p>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="glass-surface rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-white">System Audit Logs</h3>
          <div className="divide-y divide-slate-800/70 max-h-96 overflow-y-auto">
            {data.auditLogs.map((l) => (
              <div key={l.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                <span className="font-mono text-cyan-300">{l.action}</span>
                <span className="text-slate-400">
                  {l.resourceType} #{l.resourceId}
                </span>
                <span className="font-mono text-slate-500 tabular-nums whitespace-nowrap">
                  {new Date(l.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
