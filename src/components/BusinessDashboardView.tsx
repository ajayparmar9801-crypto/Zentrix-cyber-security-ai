import { useEffect, useState, type FormEvent } from 'react';
import { Building2, Copy, KeyRound, Plus, Trash2, Users } from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import { getRiskColorClasses, getRiskLabel } from '../lib/domain.ts';

interface WorkspaceSummary {
  id: number;
  name: string;
  workspaceType: string;
  industry: string;
  role: string;
}

interface WorkspaceDetails {
  workspace: WorkspaceSummary;
  role: string;
  members: Array<{
    id: number;
    invitedEmail: string;
    role: string;
    status: string;
    createdAt: string;
  }>;
  apiKeys: Array<{
    id: number;
    name: string;
    keyPrefix: string;
    status: string;
    requestCount: number;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: number;
    action: string;
    resourceType: string;
    resourceId: string;
    createdAt: string;
  }>;
  scans: Array<{
    id: number;
    scanType: string;
    targetLabel: string;
    riskScore: number;
    riskLevel: string;
    createdAt: string;
  }>;
}

export function BusinessDashboardView({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onRefreshAccount,
}: {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: number | null;
  onSelectWorkspace: (id: number) => void;
  onRefreshAccount: () => Promise<void>;
}) {
  const [details, setDetails] = useState<WorkspaceDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newWsName, setNewWsName] = useState('');
  const [newWsIndustry, setNewWsIndustry] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'analyst' | 'viewer'>('analyst');

  const [newKeyName, setNewKeyName] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const loadDetails = async (wsId: number) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await authFetch(`/api/workspaces/${wsId}/details`);
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Could not load workspace.');
      setDetails(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeWorkspaceId) {
      void loadDetails(activeWorkspaceId);
    }
  }, [activeWorkspaceId]);

  const handleCreateWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setCreatingWs(true);
    setError(null);
    try {
      const resp = await authFetch('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({
          name: newWsName.trim(),
          workspaceType: 'business',
          industry: newWsIndustry.trim(),
        }),
      });
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Could not create workspace.');
      setNewWsName('');
      setNewWsIndustry('');
      await onRefreshAccount();
      onSelectWorkspace(json.workspace.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace.');
    } finally {
      setCreatingWs(false);
    }
  };

  const handleInviteMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !inviteEmail.trim()) return;
    setError(null);
    try {
      const resp = await authFetch(`/api/workspaces/${activeWorkspaceId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Invite failed.');
      setInviteEmail('');
      await loadDetails(activeWorkspaceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not invite member.');
    }
  };

  const handleCreateApiKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !newKeyName.trim()) return;
    setError(null);
    setRevealedKey(null);
    try {
      const resp = await authFetch(`/api/workspaces/${activeWorkspaceId}/api-keys`, {
        method: 'POST',
        body: JSON.stringify({ name: newKeyName.trim() }),
      });
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Could not create API key.');
      setNewKeyName('');
      setRevealedKey(json.rawKey);
      await loadDetails(activeWorkspaceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate API key.');
    }
  };

  const handleRevokeKey = async (keyId: number) => {
    if (!activeWorkspaceId) return;
    try {
      await authFetch(`/api/workspaces/${activeWorkspaceId}/api-keys/${keyId}`, { method: 'DELETE' });
      await loadDetails(activeWorkspaceId);
    } catch {
      setError('Could not revoke API key.');
    }
  };

  const canManage = details?.role === 'owner' || details?.role === 'admin';

  return (
    <div className="space-y-6">
      {/* Workspace Selector & Create */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 glass-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-white font-semibold">
            <Building2 className="w-5 h-5 text-cyan-400" />
            <h2>Active Workspaces</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {workspaces.map((ws) => (
              <button
                key={ws.id}
                type="button"
                onClick={() => onSelectWorkspace(ws.id)}
                className={`p-4 rounded-lg text-left border transition-colors cursor-pointer ${
                  ws.id === activeWorkspaceId
                    ? 'bg-[#0c1a36] border-cyan-500/50'
                    : 'bg-[#080f20] border-slate-800 hover:border-slate-600'
                }`}
              >
                <p className="text-sm font-semibold text-white">{ws.name}</p>
                <p className="text-xs text-slate-400 mt-1">
                  {ws.workspaceType} · {ws.role}
                </p>
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleCreateWorkspace} className="lg:col-span-5 glass-surface rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-cyan-400" />
            Create Business Workspace
          </h3>
          <input
            type="text"
            required
            value={newWsName}
            onChange={(e) => setNewWsName(e.target.value)}
            placeholder="Organization or team name"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <input
            type="text"
            value={newWsIndustry}
            onChange={(e) => setNewWsIndustry(e.target.value)}
            placeholder="Industry (e.g., E-commerce, Fintech, Education)"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={creatingWs || !newWsName.trim()}
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
          >
            {creatingWs ? 'Creating...' : 'Create Workspace'}
          </button>
        </form>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">{error}</div>
      )}

      {loading && (
        <div className="h-40 rounded-xl bg-slate-900/70 border border-slate-800 animate-pulse" />
      )}

      {details && !loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Team Members */}
          <div className="glass-surface rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-semibold">
                <Users className="w-4 h-4 text-cyan-400" />
                <h3>Team Members &amp; Roles</h3>
              </div>
              <span className="text-xs text-slate-400">{details.members.length} member(s)</span>
            </div>

            {canManage && (
              <form onSubmit={handleInviteMember} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  className="flex-1 px-3 py-2 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'admin' | 'analyst' | 'viewer')}
                  className="px-3 py-2 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-slate-200 focus:outline-none"
                >
                  <option value="analyst">Analyst</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer shrink-0"
                >
                  Add
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-800/70">
              {details.members.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-200 truncate">{m.invitedEmail}</span>
                  <span className="text-slate-400 whitespace-nowrap">
                    {m.role} · {m.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Hashed Business API Keys */}
          <div className="glass-surface rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-semibold">
                <KeyRound className="w-4 h-4 text-cyan-400" />
                <h3>Workspace API Keys</h3>
              </div>
              <span className="text-xs text-slate-400">SHA-256 hashed</span>
            </div>

            {canManage && (
              <form onSubmit={handleCreateApiKey} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Key label (e.g., Checkout Fraud Check)"
                  className="flex-1 px-3 py-2 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer shrink-0"
                >
                  Generate
                </button>
              </form>
            )}

            {revealedKey && (
              <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/30 space-y-1.5">
                <p className="text-[11px] text-emerald-300 font-medium">
                  Copy this API key now—it is stored only as a SHA-256 hash and cannot be viewed again.
                </p>
                <div className="flex items-center justify-between gap-2 bg-[#050914] px-3 py-2 rounded font-mono text-xs text-white">
                  <span className="truncate">{revealedKey}</span>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(revealedKey)}
                    className="text-cyan-300 hover:text-cyan-200 cursor-pointer shrink-0"
                    title="Copy API key"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {details.apiKeys.length > 0 ? (
              <div className="divide-y divide-slate-800/70">
                {details.apiKeys.map((k) => (
                  <div key={k.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="text-slate-200 font-medium truncate">{k.name}</p>
                      <p className="font-mono text-slate-400">{k.keyPrefix}•••• · {k.status}</p>
                    </div>
                    {canManage && k.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeKey(k.id)}
                        className="text-slate-500 hover:text-red-400 cursor-pointer"
                        title="Revoke key"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No API keys created for this workspace yet.</p>
            )}
          </div>

          {/* Shared Workspace Scans */}
          <div className="glass-surface rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-white">Shared Workspace Scans</h3>
            {details.scans.length > 0 ? (
              <div className="divide-y divide-slate-800/70">
                {details.scans.slice(0, 8).map((s) => {
                  const colors = getRiskColorClasses(s.riskLevel);
                  return (
                    <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="text-slate-200 truncate">{s.targetLabel}</p>
                        <p className="text-slate-400 font-mono uppercase">{s.scanType}</p>
                      </div>
                      <span className={`font-mono whitespace-nowrap tabular-nums ${colors.text}`}>
                        {s.riskScore}/100 · {getRiskLabel(s.riskLevel)}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No scans have been attributed to this workspace yet.</p>
            )}
          </div>

          {/* Audit Logs */}
          <div className="glass-surface rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-white">Workspace Audit Log</h3>
            {details.auditLogs.length > 0 ? (
              <div className="divide-y divide-slate-800/70 max-h-64 overflow-y-auto pr-1">
                {details.auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <span className="font-mono text-cyan-300">{log.action}</span>
                    <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No workspace events recorded yet.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
