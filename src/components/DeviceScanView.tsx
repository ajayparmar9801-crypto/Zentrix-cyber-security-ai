import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderSearch,
  Laptop,
  Loader2,
  Lock,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';
import { ScanResultView, type ScanRecord, type ScanResultRecord } from './ScanResultView.tsx';

type CheckStatus = 'pass' | 'warning' | 'risk' | 'info';

interface DeviceCheck {
  id: string;
  group: 'security' | 'permissions' | 'environment';
  name: string;
  status: CheckStatus;
  detail: string;
}

interface ScannedFileItem {
  name: string;
  relativePath: string;
  sizeBytes: number;
  sha256: string;
  ext: string;
  status: CheckStatus;
  flags: string[];
}

const HIGH_RISK_EXTENSIONS = new Set([
  'exe',
  'apk',
  'bat',
  'cmd',
  'scr',
  'vbs',
  'ps1',
  'msi',
  'jar',
  'hta',
  'lnk',
  'iso',
  'sh',
  'dmg',
  'pkg',
  'com',
  'pif',
]);

const SUSPICIOUS_NAME_PATTERN =
  /(crack|keygen|patcher|mod[_-]?apk|free[_-]?nitro|kyc[_-]?update|otp[_-]?tool|bank[_-]?alert|urgent[_-]?invoice|gift[_-]?card)/i;

const DOUBLE_EXT_PATTERN =
  /\.(pdf|doc|docx|xls|xlsx|jpg|jpeg|png|txt|csv)\.(exe|apk|bat|cmd|scr|js|vbs|ps1|msi|jar|zip)$/i;

const MAX_LOCAL_FILES = 50;
const MAX_HASH_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB per file for responsive client hashing

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusMeta(status: CheckStatus) {
  switch (status) {
    case 'pass':
      return { text: 'text-emerald-400', badge: 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300', label: 'Pass' };
    case 'warning':
      return { text: 'text-amber-400', badge: 'bg-amber-950/50 border-amber-500/30 text-amber-300', label: 'Warning' };
    case 'risk':
      return { text: 'text-red-400', badge: 'bg-red-950/50 border-red-500/30 text-red-300', label: 'Risk' };
    default:
      return { text: 'text-cyan-300', badge: 'bg-cyan-950/40 border-cyan-500/30 text-cyan-200', label: 'Info' };
  }
}

function detectPlatformSummary(): string {
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Mobile Browser';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS / iPadOS Browser';
  if (/Windows/i.test(ua)) return 'Windows Desktop Browser';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS Desktop Browser';
  if (/Linux/i.test(ua)) return 'Linux Desktop Browser';
  return 'Web Browser';
}

export function DeviceScanView({
  language,
  activeWorkspaceId,
  onScanCompleted,
}: {
  language: LanguageCode;
  activeWorkspaceId: number | null;
  onScanCompleted: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [runningAudit, setRunningAudit] = useState(false);
  const [checks, setChecks] = useState<DeviceCheck[]>([]);
  const [auditedAt, setAuditedAt] = useState<string | null>(null);

  const [scanningFiles, setScanningFiles] = useState(false);
  const [scannedFiles, setScannedFiles] = useState<ScannedFileItem[]>([]);
  const [fileProgress, setFileProgress] = useState<string | null>(null);
  const [skippedLargeCount, setSkippedLargeCount] = useState(0);
  const [truncatedCount, setTruncatedCount] = useState(0);

  const [savingReport, setSavingReport] = useState(false);
  const [checkingHash, setCheckingHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedScan, setSavedScan] = useState<{ scan: ScanRecord; result: ScanResultRecord } | null>(null);

  const runBrowserAudit = async () => {
    setRunningAudit(true);
    setError(null);
    setSavedScan(null);
    const next: DeviceCheck[] = [];

    try {
      // 1. Transport / Secure Context
      const isHttps = window.location.protocol === 'https:';
      next.push({
        id: 'https',
        group: 'security',
        name: 'HTTPS Connection',
        status: isHttps ? 'pass' : window.isSecureContext ? 'warning' : 'risk',
        detail: isHttps
          ? 'Page is loaded over encrypted HTTPS.'
          : window.isSecureContext
            ? 'Loaded in a local secure context without HTTPS.'
            : 'Unencrypted connection detected. Avoid entering passwords or OTPs.',
      });

      next.push({
        id: 'secure-context',
        group: 'security',
        name: 'Browser Secure Context',
        status: window.isSecureContext ? 'pass' : 'risk',
        detail: window.isSecureContext
          ? 'Modern security APIs (WebCrypto, WebAuthn, Camera) are enabled safely.'
          : 'Secure context is disabled; sensitive web protections are unavailable.',
      });

      // 2. WebCrypto availability
      const hasWebCrypto = Boolean(window.crypto?.subtle);
      next.push({
        id: 'webcrypto',
        group: 'security',
        name: 'Local WebCrypto SHA-256 Engine',
        status: hasWebCrypto ? 'pass' : 'warning',
        detail: hasWebCrypto
          ? 'Client-side cryptographic hashing is available so files never need to be uploaded.'
          : 'SubtleCrypto is unavailable in this browser; local file hashing cannot run.',
      });

      // 3. Passkey / Hardware Biometric Authenticator check
      let platformAuthDetail = 'Browser does not expose platform authenticator status.';
      let platformAuthStatus: CheckStatus = 'info';
      if (typeof PublicKeyCredential !== 'undefined' && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
        try {
          const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
          platformAuthStatus = available ? 'pass' : 'warning';
          platformAuthDetail = available
            ? 'Device supports biometric or screen-lock passkey authentication.'
            : 'No built-in passkey/biometric authenticator reported. Enable device screen lock and 2FA.';
        } catch {
          platformAuthDetail = 'Could not verify platform authenticator support.';
        }
      }
      next.push({
        id: 'webauthn',
        group: 'security',
        name: 'Biometric / Passkey Support',
        status: platformAuthStatus,
        detail: platformAuthDetail,
      });

      // 4. Storage & Cookies
      let localStorageOk = false;
      try {
        const probeKey = '__zentrix_probe__';
        localStorage.setItem(probeKey, '1');
        localStorage.removeItem(probeKey);
        localStorageOk = true;
      } catch {
        localStorageOk = false;
      }
      next.push({
        id: 'storage',
        group: 'security',
        name: 'Local Storage Isolation',
        status: localStorageOk ? 'pass' : 'info',
        detail: localStorageOk
          ? 'Origin-isolated browser storage is enabled and accessible.'
          : 'Browser storage is blocked or restricted (private mode or strict policy).',
      });

      next.push({
        id: 'cookies',
        group: 'security',
        name: 'Cookies Status',
        status: navigator.cookieEnabled ? 'info' : 'pass',
        detail: navigator.cookieEnabled
          ? 'Cookies are enabled for authentication sessions.'
          : 'Cookies are disabled by browser policy.',
      });

      // 5. Real Permissions Posture
      const permissionTargets: Array<{ name: PermissionName | 'clipboard-read'; label: string }> = [
        { name: 'camera', label: 'Camera Access' },
        { name: 'microphone', label: 'Microphone Access' },
        { name: 'geolocation', label: 'Location Access' },
        { name: 'notifications', label: 'Notifications' },
        { name: 'clipboard-read', label: 'Clipboard Read' },
      ];

      if (navigator.permissions?.query) {
        for (const perm of permissionTargets) {
          try {
            const res = await navigator.permissions.query({ name: perm.name as PermissionName });
            const status: CheckStatus =
              res.state === 'granted'
                ? perm.name === 'notifications'
                  ? 'info'
                  : 'warning'
                : res.state === 'denied'
                  ? 'pass'
                  : 'info';
            const detail =
              res.state === 'granted'
                ? `${perm.label} is currently granted to this site origin. Revoke permissions you do not need.`
                : res.state === 'denied'
                  ? `${perm.label} is blocked by your browser.`
                  : `${perm.label} requires your explicit approval before use.`;
            next.push({
              id: `perm-${perm.name}`,
              group: 'permissions',
              name: perm.label,
              status,
              detail,
            });
          } catch {
            next.push({
              id: `perm-${perm.name}`,
              group: 'permissions',
              name: perm.label,
              status: 'info',
              detail: 'This browser does not expose permission query status for this item.',
            });
          }
        }
      } else {
        next.push({
          id: 'permissions-api',
          group: 'permissions',
          name: 'Permissions API',
          status: 'info',
          detail: 'This browser does not support automatic permission auditing. Review site permissions in browser settings.',
        });
      }

      // 6. Device & Runtime Environment Snapshot
      const platform = detectPlatformSummary();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Unknown';
      const cores = navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency} logical cores` : 'Not disclosed';
      const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        ? `${(navigator as Navigator & { deviceMemory?: number }).deviceMemory} GB approx.`
        : 'Not disclosed';

      next.push({
        id: 'platform',
        group: 'environment',
        name: 'Device & Browser Profile',
        status: 'info',
        detail: `${platform} · Lang: ${navigator.language || 'Unknown'} · Timezone: ${tz}`,
      });

      next.push({
        id: 'hardware',
        group: 'environment',
        name: 'Browser-Exposed Hardware',
        status: 'info',
        detail: `CPU: ${cores} · Memory: ${memory}`,
      });

      const conn = (
        navigator as Navigator & {
          connection?: { effectiveType?: string; downlink?: number; saveData?: boolean };
        }
      ).connection;
      next.push({
        id: 'network',
        group: 'environment',
        name: 'Connectivity Status',
        status: navigator.onLine ? 'pass' : 'warning',
        detail: conn
          ? `${navigator.onLine ? 'Online' : 'Offline'} · ${conn.effectiveType || 'unknown'} · ${conn.downlink ?? '—'} Mbps est.`
          : `${navigator.onLine ? 'Online' : 'Offline'} (detailed link speed not exposed by this browser).`,
      });

      const dnt = navigator.doNotTrack || (window as Window & { doNotTrack?: string }).doNotTrack;
      next.push({
        id: 'dnt',
        group: 'environment',
        name: 'Do Not Track Signal',
        status: dnt === '1' ? 'pass' : 'info',
        detail: dnt === '1' ? 'Browser Do Not Track privacy signal is enabled.' : 'Standard browser tracking preference detected.',
      });

      const standalone = window.matchMedia?.('(display-mode: standalone)').matches;
      next.push({
        id: 'pwa',
        group: 'environment',
        name: 'Install Mode',
        status: 'info',
        detail: standalone
          ? 'Running as an installed Progressive Web App (PWA).'
          : 'Running inside a standard browser tab.',
      });

      setChecks(next);
      setAuditedAt(new Date().toISOString());
    } finally {
      setRunningAudit(false);
    }
  };

  const handleSelectedFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (!window.crypto?.subtle) {
      setError('WebCrypto SHA-256 is unavailable in this browser. Please use an up-to-date HTTPS browser.');
      return;
    }

    setScanningFiles(true);
    setError(null);
    setSavedScan(null);
    setSkippedLargeCount(0);

    const allFiles = Array.from(fileList);
    const limited = allFiles.slice(0, MAX_LOCAL_FILES);
    setTruncatedCount(Math.max(0, allFiles.length - limited.length));

    const results: ScannedFileItem[] = [];
    const seenHashes = new Map<string, string>();
    let skipped = 0;

    try {
      for (let i = 0; i < limited.length; i++) {
        const file = limited[i];
        setFileProgress(`Hashing ${i + 1} of ${limited.length}: ${file.name}`);

        const rel =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const lower = file.name.toLowerCase();
        const parts = lower.split('.');
        const ext = parts.length > 1 ? parts[parts.length - 1] : '';
        const flags: string[] = [];
        let status: CheckStatus = 'pass';

        if (DOUBLE_EXT_PATTERN.test(lower)) {
          flags.push('Disguised double extension');
          status = 'risk';
        }
        if (HIGH_RISK_EXTENSIONS.has(ext)) {
          flags.push(`Executable/installer type (.${ext})`);
          if (status !== 'risk') status = 'warning';
        }
        if (SUSPICIOUS_NAME_PATTERN.test(lower)) {
          flags.push('Suspicious scam/crack keyword in filename');
          if (status !== 'risk') status = 'warning';
        }
        if (file.size === 0) {
          flags.push('Empty (0-byte) file');
          if (status === 'pass') status = 'info';
        }

        let hash = '';
        if (file.size > MAX_HASH_SIZE_BYTES) {
          skipped += 1;
          flags.push('Skipped SHA-256 (>100 MB browser limit)');
          if (status === 'pass') status = 'info';
        } else {
          const buf = await file.arrayBuffer();
          hash = await sha256Hex(buf);
          const duplicateOf = seenHashes.get(hash);
          if (duplicateOf) {
            flags.push(`Duplicate content of ${duplicateOf}`);
            if (status === 'pass') status = 'info';
          } else {
            seenHashes.set(hash, file.name);
          }
        }

        results.push({
          name: file.name,
          relativePath: rel,
          sizeBytes: file.size,
          sha256: hash,
          ext,
          status,
          flags,
        });
      }

      setSkippedLargeCount(skipped);
      setScannedFiles(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to finish local file hashing.');
    } finally {
      setFileProgress(null);
      setScanningFiles(false);
    }
  };

  const handleSaveAudit = async () => {
    if (checks.length === 0 && scannedFiles.length === 0) return;
    setSavingReport(true);
    setError(null);
    try {
      const resp = await authFetch('/api/scans/device', {
        method: 'POST',
        body: JSON.stringify({
          language,
          workspaceId: activeWorkspaceId,
          platform: detectPlatformSummary(),
          checks: checks.map((c) => ({
            name: c.name,
            group: c.group,
            status: c.status,
            detail: c.detail,
          })),
          filesSummary: {
            totalScanned: scannedFiles.length,
            riskCount: scannedFiles.filter((f) => f.status === 'risk').length,
            warningCount: scannedFiles.filter((f) => f.status === 'warning').length,
            doubleExtensionCount: scannedFiles.filter((f) =>
              f.flags.some((fl) => fl.includes('double extension')),
            ).length,
            executableCount: scannedFiles.filter((f) =>
              f.flags.some((fl) => fl.includes('Executable/installer')),
            ).length,
            suspiciousNameCount: scannedFiles.filter((f) =>
              f.flags.some((fl) => fl.includes('keyword')),
            ).length,
            flaggedSamples: scannedFiles
              .filter((f) => f.status === 'risk' || f.status === 'warning')
              .slice(0, 10)
              .map((f) => ({
                name: f.name.slice(0, 100),
                sha256Prefix: f.sha256 ? f.sha256.slice(0, 12) : '',
                flags: f.flags.slice(0, 4),
              })),
          },
        }),
      });
      const json = await readJsonResponse<{ scan?: ScanRecord; result?: ScanResultRecord; error?: string }>(resp);
      if (!resp.ok || !json.scan || !json.result) {
        throw new Error(json.error || 'Could not save device security report.');
      }
      setSavedScan({ scan: json.scan, result: json.result });
      onScanCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save device security audit.');
    } finally {
      setSavingReport(false);
    }
  };

  const handleCheckFileHashOnServer = async (file: ScannedFileItem) => {
    if (!file.sha256) return;
    setCheckingHash(file.sha256);
    setError(null);
    try {
      const resp = await authFetch('/api/scans/file', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          fileSizeBytes: file.sizeBytes,
          mimeType: 'application/octet-stream',
          sha256Hash: file.sha256,
          language,
          workspaceId: activeWorkspaceId,
        }),
      });
      const json = await readJsonResponse<{ scan?: ScanRecord; result?: ScanResultRecord; error?: string }>(resp);
      if (!resp.ok || !json.scan || !json.result) {
        throw new Error(json.error || 'File hash check failed.');
      }
      setSavedScan({ scan: json.scan, result: json.result });
      onScanCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not inspect file hash.');
    } finally {
      setCheckingHash(null);
    }
  };

  const riskCount =
    checks.filter((c) => c.status === 'risk').length +
    scannedFiles.filter((f) => f.status === 'risk').length;
  const warningCount =
    checks.filter((c) => c.status === 'warning').length +
    scannedFiles.filter((f) => f.status === 'warning').length;
  const passCount =
    checks.filter((c) => c.status === 'pass').length +
    scannedFiles.filter((f) => f.status === 'pass').length;

  return (
    <div className="space-y-6">
      {/* Hero Action Card */}
      <div className="glass-surface rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Laptop className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-white">Device Security &amp; Folder Audit</h2>
              <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                Runs real browser security checks (HTTPS, permissions, WebAuthn passkeys, runtime posture) plus zero-upload local SHA-256 static checks on any files or folder you choose. Raw files are never uploaded or executed.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void runBrowserAudit()}
              disabled={runningAudit}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {runningAudit ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              {runningAudit ? 'Checking...' : checks.length > 0 ? 'Re-run Audit' : 'Run Device Audit'}
            </button>

            {(checks.length > 0 || scannedFiles.length > 0) && (
              <button
                type="button"
                onClick={() => void handleSaveAudit()}
                disabled={savingReport}
                className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {savingReport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {savingReport ? 'Saving...' : 'Save Report'}
              </button>
            )}
          </div>
        </div>

        {/* Summary KPIs */}
        {(checks.length > 0 || scannedFiles.length > 0) && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-800/80">
            <div className="rounded-lg bg-[#080f20] border border-slate-800 p-3.5">
              <p className="text-[11px] text-slate-400">Checks Passed</p>
              <p className="font-mono text-xl font-semibold text-emerald-400 tabular-nums mt-0.5">{passCount}</p>
            </div>
            <div className="rounded-lg bg-[#080f20] border border-slate-800 p-3.5">
              <p className="text-[11px] text-slate-400">Warnings</p>
              <p className="font-mono text-xl font-semibold text-amber-400 tabular-nums mt-0.5">{warningCount}</p>
            </div>
            <div className="rounded-lg bg-[#080f20] border border-slate-800 p-3.5">
              <p className="text-[11px] text-slate-400">High-Risk Signals</p>
              <p className="font-mono text-xl font-semibold text-red-400 tabular-nums mt-0.5">{riskCount}</p>
            </div>
            <div className="rounded-lg bg-[#080f20] border border-slate-800 p-3.5">
              <p className="text-[11px] text-slate-400">Files Hashed</p>
              <p className="font-mono text-xl font-semibold text-cyan-300 tabular-nums mt-0.5">{scannedFiles.length}</p>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Saved / Server Scan Result */}
      {savedScan && <ScanResultView scan={savedScan.scan} result={savedScan.result} />}

      {/* Local Folder / Multi-File Hash Audit */}
      <div className="glass-surface rounded-xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <FolderSearch className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-white">Local Folder &amp; Downloads Hash Audit</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Pick a folder or up to {MAX_LOCAL_FILES} files (e.g., Downloads, APKs, email attachments). SHA-256 hashes and disguised-extension checks run privately in your browser.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleSelectedFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '' } as Record<string, string>)}
              className="hidden"
              onChange={(e) => {
                void handleSelectedFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={scanningFiles}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-[#080f20] border border-slate-700 hover:border-cyan-400 text-xs text-slate-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Select Files
            </button>
            <button
              type="button"
              disabled={scanningFiles}
              onClick={() => folderInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-[#080f20] border border-slate-700 hover:border-cyan-400 text-xs text-slate-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FolderSearch className="w-3.5 h-3.5" />
              Select Folder
            </button>
          </div>
        </div>

        {fileProgress && (
          <div className="flex items-center gap-2 text-xs text-cyan-300 font-mono">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{fileProgress}</span>
          </div>
        )}

        {(truncatedCount > 0 || skippedLargeCount > 0) && (
          <p className="text-[11px] text-amber-300">
            {truncatedCount > 0 ? `Only the first ${MAX_LOCAL_FILES} files were inspected (${truncatedCount} more skipped). ` : ''}
            {skippedLargeCount > 0 ? `${skippedLargeCount} file(s) over 100 MB skipped for hashing.` : ''}
          </p>
        )}

        {scannedFiles.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-700/60 text-xs text-slate-400">
                  <th className="py-2 pr-4 font-medium">File</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Size</th>
                  <th className="py-2 pr-4 font-medium">SHA-256 Prefix</th>
                  <th className="py-2 pr-4 font-medium">Findings</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {scannedFiles.map((f, idx) => {
                  const meta = statusMeta(f.status);
                  return (
                    <tr key={`${f.relativePath}-${idx}`} className="border-b border-slate-800/60 last:border-b-0">
                      <td className="py-2.5 pr-4 text-slate-200 max-w-[200px] truncate" title={f.relativePath}>
                        {f.name}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded border text-[11px] ${meta.badge}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-slate-400 whitespace-nowrap">
                        {formatBytes(f.sizeBytes)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-slate-400 whitespace-nowrap">
                        {f.sha256 ? `${f.sha256.slice(0, 12)}…` : '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-300">
                        {f.flags.length > 0 ? f.flags.join(' · ') : 'No static anomalies found'}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {f.sha256 && (
                          <button
                            type="button"
                            disabled={checkingHash === f.sha256}
                            onClick={() => void handleCheckFileHashOnServer(f)}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            {checkingHash === f.sha256 ? 'Checking...' : 'Check Hash'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Browser Posture Findings */}
      {checks.length > 0 && (
        <div className="glass-surface rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-white">Browser &amp; Permissions Posture</h3>
            {auditedAt && (
              <span className="text-[11px] font-mono text-slate-500">
                Audited {new Date(auditedAt).toLocaleTimeString()}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {checks.map((check) => {
              const meta = statusMeta(check.status);
              return (
                <div
                  key={check.id}
                  className="p-3.5 rounded-lg bg-[#080f20] border border-slate-800/90 flex items-start gap-3"
                >
                  {check.status === 'pass' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : check.status === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : check.status === 'risk' ? (
                    <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  ) : (
                    <Lock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-white truncate">{check.name}</p>
                      <span className={`text-[10px] font-medium ${meta.text}`}>{meta.label}</span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{check.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Honest OS Sandbox Transparency Card */}
      <div className="glass-surface rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Smartphone className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-white">Full OS Deep-Scan Scope (Browser Sandbox Notice)</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              For your privacy and operating system security, web browsers cannot read hidden OS system files, running kernel processes, SMS inboxes, or other installed apps automatically. To run a full operating-system malware scan alongside this audit, use your built-in verified scanner:
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-lg bg-[#080f20] border border-slate-800 space-y-1">
            <p className="font-semibold text-white">Android</p>
            <p className="text-slate-400 leading-relaxed">
              Open Google Play Store → Profile icon → Play Protect → tap <span className="text-slate-200">Scan</span>. Also check Settings → Apps → Special app access.
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#080f20] border border-slate-800 space-y-1">
            <p className="font-semibold text-white">Windows</p>
            <p className="text-slate-400 leading-relaxed">
              Open Windows Security → Virus &amp; threat protection → Scan options → choose <span className="text-slate-200">Full scan</span>.
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#080f20] border border-slate-800 space-y-1">
            <p className="font-semibold text-white">iPhone / iPad</p>
            <p className="text-slate-400 leading-relaxed">
              Settings → General → Software Update, then Privacy &amp; Security → <span className="text-slate-200">Safety Check</span> to review shared access.
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#080f20] border border-slate-800 space-y-1">
            <p className="font-semibold text-white">macOS</p>
            <p className="text-slate-400 leading-relaxed">
              System Settings → Privacy &amp; Security (keep Gatekeeper &amp; FileVault enabled) and apply pending macOS security updates.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
