import { useMemo, useState } from 'react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import { Activity, Binary, CheckCircle2, Copy, Fingerprint, KeyRound, Network, ShieldCheck, WandSparkles } from 'lucide-react';

type ToolTab = 'password' | 'hash' | 'subnet' | 'headers';

function strength(value: string) {
  let score = 0;
  if (value.length >= 12) score++;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
  if (/\d/.test(value)) score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  return score;
}

function subnetInfo(cidr: string) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(cidr.trim());
  if (!match) throw new Error('Enter IPv4 CIDR, for example 192.168.1.10/24');
  const octets = match.slice(1, 5).map(Number);
  const prefix = Number(match[5]);
  if (octets.some((n) => n > 255) || prefix > 32) throw new Error('IPv4 octets must be 0–255 and prefix 0–32.');
  const ip = octets.reduce((n, octet) => (n * 256 + octet) >>> 0, 0);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const fmt = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  const hosts = prefix >= 31 ? (prefix === 31 ? 2 : 1) : Math.max(0, 2 ** (32 - prefix) - 2);
  return { mask: fmt(mask), network: fmt(network), broadcast: fmt(broadcast), first: fmt(prefix >= 31 ? network : network + 1), last: fmt(prefix >= 31 ? broadcast : broadcast - 1), hosts: hosts.toLocaleString() };
}

const field = 'w-full rounded-xl border border-slate-700 bg-[#071226] px-4 py-3 text-sm text-slate-100 outline-none focus:border-cyan-400';
const card = 'rounded-2xl border border-slate-800 bg-[#0a1427] p-5';

export function EthicalHackingLab() {
  const [tab, setTab] = useState<ToolTab>('password');
  const [password, setPassword] = useState('');
  const [generated, setGenerated] = useState('');
  const [length, setLength] = useState(20);
  const [hashInput, setHashInput] = useState('');
  const [hash, setHash] = useState('');
  const [cidr, setCidr] = useState('192.168.1.10/24');
  const [subnet, setSubnet] = useState<ReturnType<typeof subnetInfo> | null>(null);
  const [subnetError, setSubnetError] = useState('');
  const [url, setUrl] = useState('');
  const [urlResult, setUrlResult] = useState('');
  const [busy, setBusy] = useState(false);

  const score = useMemo(() => strength(password), [password]);
  const generate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*()-_=+';
    const bytes = new Uint32Array(length);
    crypto.getRandomValues(bytes);
    setGenerated(Array.from(bytes, (n) => chars[n % chars.length]).join(''));
  };
  const createHash = async () => {
    setBusy(true);
    try {
      const data = new TextEncoder().encode(hashInput);
      const digest = await crypto.subtle.digest('SHA-256', data);
      setHash(Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(''));
    } finally { setBusy(false); }
  };
  const inspectUrl = async () => {
    setBusy(true); setUrlResult('');
    try {
      const response = await authFetch('/api/scans/url', { method: 'POST', body: JSON.stringify({ url, language: 'en' }) });
      const data = await readJsonResponse<Record<string, unknown> & { error?: string }>(response);
      if (!response.ok) throw new Error(data.error || 'URL scan failed. Sign in and check backend configuration.');
      setUrlResult(JSON.stringify(data, null, 2));
    } catch (error) { setUrlResult(error instanceof Error ? error.message : 'Unable to scan URL.'); }
    finally { setBusy(false); }
  };

  const tabs: Array<{ id: ToolTab; label: string; icon: typeof KeyRound }> = [
    { id: 'password', label: 'Password Lab', icon: KeyRound },
    { id: 'hash', label: 'Hash Generator', icon: Fingerprint },
    { id: 'subnet', label: 'Subnet Calculator', icon: Network },
    { id: 'headers', label: 'URL Security Scan', icon: ShieldCheck },
  ];

  return <section className="space-y-6">
    <div className="relative overflow-hidden rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-[#10213d] via-[#0a1427] to-[#07101e] p-6 sm:p-8">
      <div className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />
      <div className="relative flex flex-col gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.2em] text-cyan-300"><ShieldCheck size={16}/> Authorized security workspace</div>
        <h2 className="text-2xl sm:text-3xl font-bold text-white">Ethical Hacking Toolkit</h2>
        <p className="max-w-2xl text-sm leading-6 text-slate-300">Professional defensive utilities for authorized security assessments, password hygiene, cryptographic verification, network planning and website security reviews. Active scans require a signed-in account and the CyberShield API.</p>
      </div>
    </div>
    <div className="flex flex-wrap gap-2">{tabs.map(({id,label,icon:Icon}) => <button key={id} onClick={() => setTab(id)} className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition ${tab===id?'border-cyan-400/50 bg-cyan-400/10 text-cyan-200':'border-slate-800 bg-[#0a1427] text-slate-400 hover:text-white'}`}><Icon size={16}/>{label}</button>)}</div>
    {tab === 'password' && <div className={card}>
      <h3 className="mb-1 flex items-center gap-2 text-lg font-semibold"><KeyRound size={18} className="text-cyan-300"/> Password security</h3><p className="mb-5 text-sm text-slate-400">Strength feedback is calculated locally. Generated passwords use the browser cryptographic random number generator.</p>
      <label className="mb-2 block text-xs text-slate-400">Check a password</label><input className={field} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter a password to evaluate"/>
      <div className="mt-3 flex gap-1">{[0,1,2,3].map(i=><div key={i} className={`h-1.5 flex-1 rounded-full ${score>i?'bg-cyan-400':'bg-slate-700'}`}/>)}</div><p className="mt-2 text-xs text-slate-400">{password ? ['Needs improvement','Weak','Fair','Good','Strong'][score] : 'Use 12+ characters with mixed case, numbers and symbols.'}</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto]"><div><label className="mb-2 block text-xs text-slate-400">Generated password length: {length}</label><input type="range" min="12" max="64" value={length} onChange={e=>setLength(Number(e.target.value))} className="w-full accent-cyan-400"/></div><button onClick={generate} className="rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950"><WandSparkles size={16} className="mr-2 inline"/>Generate</button></div>
      {generated && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-700 bg-[#071226] p-3"><code className="min-w-0 flex-1 break-all text-sm text-cyan-200">{generated}</code><button aria-label="Copy password" onClick={()=>void navigator.clipboard.writeText(generated)} className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"><Copy size={16}/></button></div>}
    </div>}
    {tab === 'hash' && <div className={card}><h3 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Binary size={18} className="text-cyan-300"/> SHA-256 hash generator</h3><p className="mb-4 text-sm text-slate-400">Create a SHA-256 digest of text locally in your browser. This is not password storage; use a password hashing algorithm such as Argon2id for authentication systems.</p><textarea className={field+' min-h-28'} value={hashInput} onChange={e=>setHashInput(e.target.value)} placeholder="Enter text to hash"/><button disabled={!hashInput||busy} onClick={()=>void createHash()} className="mt-3 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-40">{busy?'Calculating…':'Generate SHA-256'}</button>{hash&&<div className="mt-4 rounded-xl border border-slate-700 bg-[#071226] p-3"><p className="mb-1 text-xs text-slate-500">SHA-256</p><code className="break-all text-xs text-cyan-200">{hash}</code><button onClick={()=>void navigator.clipboard.writeText(hash)} className="mt-2 flex items-center gap-2 text-xs text-slate-300"><Copy size={14}/>Copy hash</button></div>}</div>}
    {tab === 'subnet' && <div className={card}><h3 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Network size={18} className="text-cyan-300"/> IPv4 subnet calculator</h3><p className="mb-4 text-sm text-slate-400">Calculate network boundaries from an IPv4 CIDR address. No packets are sent.</p><div className="flex flex-wrap gap-2"><input className={field+' min-w-0 flex-1'} value={cidr} onChange={e=>setCidr(e.target.value)} placeholder="192.168.1.10/24"/><button onClick={()=>{try{setSubnet(subnetInfo(cidr));setSubnetError('')}catch(e){setSubnet(null);setSubnetError(e instanceof Error?e.message:'Invalid input')}}} className="rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950">Calculate</button></div>{subnetError&&<p className="mt-3 text-sm text-rose-300">{subnetError}</p>}{subnet&&<div className="mt-4 grid gap-3 sm:grid-cols-2">{Object.entries(subnet).map(([k,v])=><div key={k} className="rounded-xl border border-slate-800 bg-[#071226] p-3"><p className="text-xs capitalize text-slate-500">{k.replace(/([A-Z])/g,' $1')}</p><p className="mt-1 font-mono text-sm text-cyan-200">{v}</p></div>)}</div>}</div>}
    {tab === 'headers' && <div className={card}><h3 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Activity size={18} className="text-cyan-300"/> Authenticated URL security scan</h3><p className="mb-4 text-sm text-slate-400">Run the existing CyberShield server-side URL inspection, TLS and security-header checks. Only scan a site you own or are authorized to assess.</p><input className={field} value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://your-authorized-domain.com"/><button disabled={!url||busy} onClick={()=>void inspectUrl()} className="mt-3 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-40">{busy?'Scanning…':'Start security scan'}</button>{urlResult&&<pre className="mt-4 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-[#050b16] p-4 text-xs text-slate-300">{urlResult}</pre>}</div>}
    <div className="flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-xs leading-5 text-slate-400"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-300"/><p>Use this workspace only for systems and data you own or have explicit permission to assess. No exploit execution, credential attacks or stealth scanning is provided.</p></div>
  </section>;
}
