import { useEffect, useState, type FormEvent } from 'react';
import { LifeBuoy, Settings2, ShieldAlert } from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';

export function SettingsView({
  profile,
  email,
  onProfileUpdated,
}: {
  profile: {
    displayName: string;
    preferredLanguage: string;
    country: string;
    accountType: string;
    marketingConsent: boolean;
    retentionDays: number;
  };
  email: string;
  onProfileUpdated: (next: typeof profile) => void;
}) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>(
    (profile.preferredLanguage as LanguageCode) || 'en',
  );
  const [accountType, setAccountType] = useState<'personal' | 'business'>(
    profile.accountType === 'business' ? 'business' : 'personal',
  );
  const [retentionDays, setRetentionDays] = useState(profile.retentionDays || 90);
  const [marketingConsent, setMarketingConsent] = useState(Boolean(profile.marketingConsent));
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const resp = await authFetch('/api/me/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim(),
          preferredLanguage,
          accountType,
          retentionDays: Number(retentionDays),
          marketingConsent,
        }),
      });
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Failed to save settings.');
      onProfileUpdated(json.profile);
      setStatusMsg('Settings saved to your account.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="glass-surface rounded-xl p-6 space-y-6 max-w-2xl">
      <div className="flex items-center gap-2.5 text-white font-semibold">
        <Settings2 className="w-5 h-5 text-cyan-400" />
        <h2>Account &amp; Privacy Settings</h2>
      </div>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs text-slate-400">Account Email</label>
          <input
            type="text"
            disabled
            value={email}
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#050914] border border-slate-800 text-sm text-slate-400"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-slate-400">Display Name</label>
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">Preferred Analysis Language</label>
            <select
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value as LanguageCode)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="gu">ગુજરાતી (Gujarati)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">Account Profile Type</label>
            <select
              value={accountType}
              onChange={(e) => setAccountType(e.target.value as 'personal' | 'business')}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none"
            >
              <option value="personal">Personal Protection</option>
              <option value="business">Business / Organization</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-slate-400">Scan Retention Preference (Days)</label>
          <input
            type="number"
            min={7}
            max={365}
            value={retentionDays}
            onChange={(e) => setRetentionDays(Number(e.target.value))}
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white font-mono focus:outline-none"
          />
        </div>

        <label className="flex items-start gap-3 text-xs text-slate-300 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={marketingConsent}
            onChange={(e) => setMarketingConsent(e.target.checked)}
            className="mt-0.5"
          />
          <span>Opt in to occasional cybersecurity advisory updates from Zentrix Digital Solutions.</span>
        </label>
      </div>

      {statusMsg && <p className="text-xs text-cyan-300">{statusMsg}</p>}

      <button
        type="submit"
        disabled={saving}
        className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-60 cursor-pointer"
      >
        {saving ? 'Saving...' : 'Save Preferences'}
      </button>
    </form>
  );
}

export function SupportView() {
  const [tickets, setTickets] = useState<
    Array<{ id: number; subject: string; category: string; status: string; adminResponse: string; createdAt: string }>
  >([]);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<'general' | 'fraud_report' | 'billing' | 'enterprise' | 'technical'>('fraud_report');
  const [description, setDescription] = useState('');
  const [ticketMsg, setTicketMsg] = useState<string | null>(null);

  const [intelType, setIntelType] = useState<'url' | 'phone' | 'upi' | 'email' | 'sms'>('upi');
  const [intelValue, setIntelValue] = useState('');
  const [intelCategory, setIntelCategory] = useState('UPI Refund Scam');
  const [intelMsg, setIntelMsg] = useState<string | null>(null);

  const loadTickets = async () => {
    try {
      const resp = await authFetch('/api/tickets');
      const json = await readJsonResponse<any>(resp);
      if (resp.ok) setTickets(json.tickets || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadTickets();
  }, []);

  const submitTicket = async (e: FormEvent) => {
    e.preventDefault();
    setTicketMsg(null);
    const resp = await authFetch('/api/tickets', {
      method: 'POST',
      body: JSON.stringify({ subject, category, priority: 'normal', description }),
    });
    const json = await readJsonResponse<any>(resp);
    if (resp.ok) {
      setSubject('');
      setDescription('');
      setTicketMsg('Support ticket submitted.');
      await loadTickets();
    } else {
      setTicketMsg(json.error || 'Could not submit ticket.');
    }
  };

  const submitIntel = async (e: FormEvent) => {
    e.preventDefault();
    setIntelMsg(null);
    const resp = await authFetch('/api/threat-intel/report', {
      method: 'POST',
      body: JSON.stringify({
        indicatorType: intelType,
        indicatorValue: intelValue,
        threatCategory: intelCategory,
      }),
    });
    const json = await readJsonResponse<any>(resp);
    if (resp.ok) {
      setIntelValue('');
      setIntelMsg('Hashed indicator added to Zentrix Threat Intelligence queue for admin review.');
    } else {
      setIntelMsg(json.error || 'Could not report indicator.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-xl bg-blue-950/30 border border-blue-500/25 text-xs text-slate-200 leading-relaxed">
        If you have already lost money to online fraud in India, immediately call the National Cyber Crime Helpline at <strong className="text-white font-mono">1930</strong> or file a complaint at <strong className="text-cyan-300">cybercrime.gov.in</strong> and contact your bank to freeze affected accounts.
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <form onSubmit={submitTicket} className="glass-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-white font-semibold">
            <LifeBuoy className="w-5 h-5 text-cyan-400" />
            <h3>Submit Support Ticket</h3>
          </div>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Brief subject"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as typeof category)}
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none"
          >
            <option value="fraud_report">Fraud Assistance</option>
            <option value="technical">Technical Issue</option>
            <option value="billing">Billing &amp; Plans</option>
            <option value="enterprise">Enterprise Inquiry</option>
            <option value="general">General Question</option>
          </select>
          <textarea
            required
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe your issue without including passwords, OTPs, or card numbers..."
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
          />
          {ticketMsg && <p className="text-xs text-cyan-300">{ticketMsg}</p>}
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium cursor-pointer"
          >
            Submit Ticket
          </button>
        </form>

        <form onSubmit={submitIntel} className="glass-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-white font-semibold">
            <ShieldAlert className="w-5 h-5 text-amber-400" />
            <h3>Report Fraud Indicator</h3>
          </div>
          <p className="text-xs text-slate-400">
            Indicators are hashed with SHA-256 and reviewed before being verified inside the Zentrix threat database.
          </p>
          <select
            value={intelType}
            onChange={(e) => setIntelType(e.target.value as typeof intelType)}
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none"
          >
            <option value="upi">Suspicious UPI ID</option>
            <option value="url">Phishing URL</option>
            <option value="phone">Fraud Phone Number</option>
            <option value="email">Phishing Email Address</option>
            <option value="sms">Scam SMS Pattern</option>
          </select>
          <input
            type="text"
            required
            value={intelValue}
            onChange={(e) => setIntelValue(e.target.value)}
            placeholder="Enter URL, UPI handle, or phone number"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white font-mono focus:outline-none focus:border-cyan-400"
          />
          <input
            type="text"
            required
            value={intelCategory}
            onChange={(e) => setIntelCategory(e.target.value)}
            placeholder="Category (e.g., Fake KYC, Job Scam)"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
          />
          {intelMsg && <p className="text-xs text-emerald-300">{intelMsg}</p>}
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-medium cursor-pointer"
          >
            Submit Indicator
          </button>
        </form>
      </div>

      {tickets.length > 0 && (
        <div className="glass-surface rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-semibold text-white">Your Support Tickets</h3>
          <div className="divide-y divide-slate-800/70">
            {tickets.map((t) => (
              <div key={t.id} className="py-3 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-100 font-medium">{t.subject}</span>
                  <span className="text-cyan-300">{t.status}</span>
                </div>
                {t.adminResponse && (
                  <p className="text-slate-400">Response: {t.adminResponse}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
