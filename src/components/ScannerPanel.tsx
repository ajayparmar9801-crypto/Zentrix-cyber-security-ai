import { useState, type FormEvent } from 'react';
import { FileSearch, Globe, Loader2, MailWarning, MessageSquareWarning, ShieldCheck } from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';
import { ScanResultView, type ScanRecord, type ScanResultRecord } from './ScanResultView.tsx';

type ScannerMode = 'url' | 'message' | 'email' | 'file';

export function ScannerPanel({
  mode,
  language,
  activeWorkspaceId,
  prefillUrl,
  onScanCompleted,
  onSwitchToUrl,
}: {
  mode: ScannerMode;
  language: LanguageCode;
  activeWorkspaceId: number | null;
  prefillUrl?: string;
  onScanCompleted: () => void;
  onSwitchToUrl: (url: string) => void;
}) {
  const [urlInput, setUrlInput] = useState(prefillUrl || '');
  const [messageType, setMessageType] = useState<'sms' | 'job' | 'investment' | 'social' | 'upi' | 'phone'>('sms');
  const [messageInput, setMessageInput] = useState('');
  const [emailSender, setEmailSender] = useState('');
  const [emailReplyTo, setEmailReplyTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [selectedFileMeta, setSelectedFileMeta] = useState<{
    name: string;
    size: number;
    mimeType: string;
    sha256: string;
  } | null>(null);

  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestScan, setLatestScan] = useState<{ scan: ScanRecord; result: ScanResultRecord } | null>(null);

  const handleFileChange = async (file: File | null) => {
    setError(null);
    setSelectedFileMeta(null);
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      setSelectedFileMeta({
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        sha256: hashHex,
      });
    } catch {
      setError('Could not compute local SHA-256 hash for this file.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setScanning(true);
    try {
      let resp: Response;
      if (mode === 'url') {
        resp = await authFetch('/api/scans/url', {
          method: 'POST',
          body: JSON.stringify({
            url: urlInput.trim(),
            language,
            workspaceId: activeWorkspaceId,
          }),
        });
      } else if (mode === 'email') {
        resp = await authFetch('/api/scans/content', {
          method: 'POST',
          body: JSON.stringify({
            scanType: 'email',
            sender: emailSender.trim(),
            replyTo: emailReplyTo.trim(),
            subject: emailSubject.trim(),
            content: emailBody.trim(),
            language,
            workspaceId: activeWorkspaceId,
          }),
        });
      } else if (mode === 'file') {
        if (!selectedFileMeta) {
          setError('Please choose a file first to compute its safe SHA-256 fingerprint.');
          setScanning(false);
          return;
        }
        resp = await authFetch('/api/scans/file', {
          method: 'POST',
          body: JSON.stringify({
            fileName: selectedFileMeta.name,
            fileSizeBytes: selectedFileMeta.size,
            mimeType: selectedFileMeta.mimeType,
            sha256Hash: selectedFileMeta.sha256,
            language,
            workspaceId: activeWorkspaceId,
          }),
        });
      } else {
        resp = await authFetch('/api/scans/content', {
          method: 'POST',
          body: JSON.stringify({
            scanType: messageType,
            content: messageInput.trim(),
            language,
            workspaceId: activeWorkspaceId,
          }),
        });
      }

      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Scan failed.');
      setLatestScan(json);
      onScanCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete security scan.');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="glass-surface rounded-xl p-6 space-y-5">
        {/* URL Scanner */}
        {mode === 'url' && (
          <>
            <div className="flex items-start gap-3">
              <Globe className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-lg font-semibold text-white">Website URL Security Scanner</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Performs SSRF-protected header checks, TLS certificate inspection, redirect analysis, and AI risk scoring. Private/localhost addresses are blocked automatically.
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                required
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/verify-account"
                className="flex-1 px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono"
              />
              <button
                type="submit"
                disabled={scanning || !urlInput.trim()}
                className="px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {scanning && <Loader2 className="w-4 h-4 animate-spin" />}
                {scanning ? 'Inspecting...' : 'Scan URL'}
              </button>
            </div>
          </>
        )}

        {/* Message / Scam / UPI / Phone Scanner */}
        {mode === 'message' && (
          <>
            <div className="flex items-start gap-3">
              <MessageSquareWarning className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-lg font-semibold text-white">Message, Payment &amp; Scam Detector</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Check SMS, WhatsApp messages, fake job offers, lottery/investment traps, UPI payment requests, or suspicious phone numbers. OTPs and card numbers are redacted before saving.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 p-1 bg-[#080f20] border border-slate-800 rounded-lg w-fit">
              {[
                { id: 'sms', label: 'SMS / WhatsApp' },
                { id: 'upi', label: 'UPI / Payment' },
                { id: 'job', label: 'Fake Job' },
                { id: 'investment', label: 'Investment / Lottery' },
                { id: 'social', label: 'Social / Support' },
                { id: 'phone', label: 'Phone Number' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMessageType(opt.id as typeof messageType)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    messageType === opt.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {messageType === 'phone' ? (
              <input
                type="text"
                required
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder="Enter suspicious phone number (e.g., +91 98XXXXXXXX) and optional context"
                className="w-full px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono"
              />
            ) : (
              <textarea
                required
                rows={5}
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder={
                  messageType === 'upi'
                    ? 'Paste a upi://pay?... link, VPA handle (e.g., refund-helpdesk@okaxis), or payment request message...'
                    : 'Paste the suspicious SMS, WhatsApp text, job offer, or social media message here. Do not include your real passwords or OTPs.'
                }
                className="w-full px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 leading-relaxed resize-y"
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-400">
                Analysis language: {language === 'hi' ? 'हिन्दी (Hindi)' : language === 'gu' ? 'ગુજરાતી (Gujarati)' : 'English'}
              </span>
              <button
                type="submit"
                disabled={scanning || !messageInput.trim()}
                className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {scanning && <Loader2 className="w-4 h-4 animate-spin" />}
                {scanning ? 'Analyzing...' : 'Analyze Content'}
              </button>
            </div>
          </>
        )}

        {/* Email Phishing Detector */}
        {mode === 'email' && (
          <>
            <div className="flex items-start gap-3">
              <MailWarning className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-lg font-semibold text-white">AI Phishing Email Detector</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Checks sender vs. Reply-To domain mismatches, urgency manipulation, spoofing patterns, and embedded links.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">From Address (optional)</label>
                <input
                  type="text"
                  value={emailSender}
                  onChange={(e) => setEmailSender(e.target.value)}
                  placeholder="alerts@example-bank.com"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Reply-To Address (optional)</label>
                <input
                  type="text"
                  value={emailReplyTo}
                  onChange={(e) => setEmailReplyTo(e.target.value)}
                  placeholder="security-desk@other-domain.xyz"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Subject Line (optional)</label>
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Urgent: Account Suspended — Verify Within 2 Hours"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Email Body &amp; Optional Headers</label>
              <textarea
                required
                rows={5}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                placeholder="Paste the email text (and SPF/DKIM/DMARC header snippet if available)..."
                className="w-full px-4 py-3 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 leading-relaxed resize-y"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={scanning || !emailBody.trim()}
                className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {scanning && <Loader2 className="w-4 h-4 animate-spin" />}
                {scanning ? 'Analyzing Email...' : 'Inspect Email'}
              </button>
            </div>
          </>
        )}

        {/* File Hash Static Analyzer */}
        {mode === 'file' && (
          <>
            <div className="flex items-start gap-3">
              <FileSearch className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-lg font-semibold text-white">Isolated File Hash Analysis</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Files are hashed locally in your browser via SHA-256 and are never executed or uploaded in raw form. Checks extension spoofing and optional VirusTotal hash reputation.
                </p>
              </div>
            </div>

            <div className="p-6 rounded-lg border border-dashed border-slate-700 bg-[#080f20] space-y-3 text-center">
              <input
                type="file"
                id="file-hash-input"
                onChange={(e) => void handleFileChange(e.target.files?.[0] || null)}
                className="hidden"
              />
              <label
                htmlFor="file-hash-input"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-medium cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Select File to Fingerprint
              </label>
              {selectedFileMeta ? (
                <div className="text-xs text-slate-300 space-y-1 pt-2 font-mono">
                  <p className="text-white">{selectedFileMeta.name}</p>
                  <p className="text-slate-400">
                    {(selectedFileMeta.size / 1024).toFixed(1)} KB · {selectedFileMeta.mimeType}
                  </p>
                  <p className="text-cyan-300 break-all">SHA-256: {selectedFileMeta.sha256}</p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Select an APK, PDF, ZIP, EXE, or document to inspect safely.</p>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={scanning || !selectedFileMeta}
                className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {scanning && <Loader2 className="w-4 h-4 animate-spin" />}
                {scanning ? 'Checking Fingerprint...' : 'Inspect File Metadata'}
              </button>
            </div>
          </>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}
      </form>

      {latestScan && (
        <ScanResultView
          scan={latestScan.scan}
          result={latestScan.result}
          onInspectUrl={onSwitchToUrl}
        />
      )}
    </div>
  );
}
