import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  FileSearch,
  Globe,
  Lock,
  MailWarning,
  MessageSquareWarning,
  QrCode,
  Shield,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { PLAN_CATALOG, ROADMAP_PHASES } from '../lib/domain.ts';
import { CyberShieldEmblem } from './CyberShieldLogo.tsx';

const HERO_IMG = '/src/assets/images/hero_cybershield_core_1797760478732.jpg';
const GLOBE_IMG = '/src/assets/images/threat_intelligence_globe_1797760478768.jpg';
const QR_IMG = '/src/assets/images/qr_payment_shield_1797760479425.jpg';
const HQ_IMG = '/src/assets/images/enterprise_command_room_1797760481106.jpg';

const CAPABILITY_LIST = [
  {
    icon: Globe,
    title: 'Website URL Security Scanner',
    detail: 'Inspects HTTPS/TLS certificates, redirect hops, punycode spoofing, and SSRF-safe HTTP security headers.',
  },
  {
    icon: MessageSquareWarning,
    title: 'SMS & WhatsApp Fraud Detection',
    detail: 'Detects bank KYC lures, fake job offers, prepaid task scams, investment traps, and customer-care spoofing.',
  },
  {
    icon: MailWarning,
    title: 'Phishing Email Analysis',
    detail: 'Checks sender vs. Reply-To mismatches, credential urgency tactics, and embedded destination risks.',
  },
  {
    icon: QrCode,
    title: 'QR & UPI Payment Protection',
    detail: 'Decodes QR images or live camera frames without auto-opening links and flags suspicious UPI debit URIs.',
  },
  {
    icon: Smartphone,
    title: 'Spam Caller Identity Manifest',
    detail: 'Truecaller-style hashed caller lookup with TRAI 140/160 series checks, community spam voting, and Android/iOS manifest spec.',
  },
  {
    icon: FileSearch,
    title: 'Static File Hash Review',
    detail: 'Computes SHA-256 fingerprints locally inside the browser—files are never executed or stored raw.',
  },
];

export function LandingPage({
  isAuthenticated,
  onEnterApp,
  onSignIn,
}: {
  isAuthenticated: boolean;
  onEnterApp: (initialTab?: string) => void;
  onSignIn: () => void;
}) {
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const markError = (key: string) => setImgErrors((prev) => ({ ...prev, [key]: true }));

  return (
    <div className="min-h-screen bg-[#050914] text-slate-100">
      {/* Top Bar Contract: strictly 3 zones, gap-8, single-line controls */}
      <header className="sticky top-0 z-40 bg-[#050914]/90 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display"
          >
            <CyberShieldEmblem size={24} />
            <span>Zentrix Cyber Shield AI</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#capabilities" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#scanners" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Scanners
            </a>
            <a href="#enterprise" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Enterprise
            </a>
            <a href="#pricing" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <a href="#roadmap" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Roadmap
            </a>
          </nav>

          <button
            type="button"
            onClick={() => (isAuthenticated ? onEnterApp('dashboard') : onSignIn())}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isAuthenticated ? 'Open Console' : 'Sign In'}
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-800/70">
          <div className="max-w-[1280px] mx-auto px-6 py-20 lg:py-28 grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-center space-y-6"
            >
              <p className="text-xs font-medium text-cyan-300 tracking-wide">
                Zentrix Digital Solutions · India &amp; Global Protection
              </p>
              <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] font-bold tracking-tight text-white leading-[1.08]">
                Think Before You Click. Stay Protected with AI.
              </h1>
              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                Detect phishing links, fraudulent SMS and WhatsApp messages, suspicious UPI payment requests, tampered QR codes, and malicious emails before losing money or account access.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => (isAuthenticated ? onEnterApp('url-scanner') : onSignIn())}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Start Security Scan</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#capabilities"
                  className="inline-flex items-center px-5 py-3 rounded-lg border border-slate-700 hover:border-slate-500 text-slate-200 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  Explore Capabilities
                </a>
              </div>
              <div className="pt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
                <span>English · हिन्दी · ગુજરાતી</span>
                <span aria-hidden="true">/</span>
                <span>0–100 Evidence Risk Score</span>
                <span aria-hidden="true">/</span>
                <span>PDF Security Reports</span>
              </div>
            </motion.div>

            <div className="lg:col-span-6 relative min-h-[320px] lg:min-h-[440px] rounded-xl overflow-hidden border border-slate-800/80 bg-[#070d1c]">
              {!imgErrors['hero'] ? (
                <img
                  src={HERO_IMG}
                  alt="Translucent dark glass security shield suspended inside architectural frames"
                  referrerPolicy="no-referrer"
                  onError={() => markError('hero')}
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#081229] via-[#0d1c3d] to-[#050914] p-8">
                  <Shield className="w-16 h-16 text-cyan-400 mb-4" />
                  <p className="text-sm text-slate-300">Zentrix Cyber Shield AI Core</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#050914]/70 via-transparent to-transparent pointer-events-none" />
              <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span>Safe server-side URL inspection</span>
                <span aria-hidden="true">·</span>
                <span>Zero raw OTP or password storage</span>
              </div>
            </div>
          </div>

          {/* 4-column principle strip below hero split */}
          <div className="border-t border-slate-800/70 bg-[#080f20]/60">
            <div className="max-w-[1280px] mx-auto px-6 py-7 grid grid-cols-2 lg:grid-cols-4 gap-6 text-sm">
              <div>
                <p className="text-white font-semibold">SSRF-Hardened Scanner</p>
                <p className="text-xs text-slate-400 mt-1">Blocks private networks, loopback, and metadata IPs.</p>
              </div>
              <div>
                <p className="text-white font-semibold">Evidence-First Scoring</p>
                <p className="text-xs text-slate-400 mt-1">Never claims a site is safe without sufficient proof.</p>
              </div>
              <div>
                <p className="text-white font-semibold">Multilingual Assistant</p>
                <p className="text-xs text-slate-400 mt-1">Clear explanations in English, Hindi, and Gujarati.</p>
              </div>
              <div>
                <p className="text-white font-semibold">Privacy by Design</p>
                <p className="text-xs text-slate-400 mt-1">Automatic redaction of sensitive tokens and card digits.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section id="capabilities" className="max-w-[1280px] mx-auto px-6 py-20 lg:py-24 space-y-12">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-medium text-cyan-300">Core Protection Modules</p>
            <h2 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
              Built to stop modern digital fraud across web, messaging, and payments
            </h2>
            <p className="text-slate-300 text-base leading-relaxed">
              Every scanner pairs deterministic structural checks with structured AI reasoning to surface actionable warning signs—without opening suspicious links in your browser.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
            {CAPABILITY_LIST.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div key={idx} className="pt-5 border-t border-slate-800 space-y-3">
                  <div className="flex items-center gap-3 text-white font-semibold text-base">
                    <Icon className="w-5 h-5 text-cyan-400 shrink-0" />
                    <h3>{item.title}</h3>
                  </div>
                  <p className="text-sm text-slate-400 leading-relaxed">{item.detail}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Scanners Feature Showcase */}
        <section id="scanners" className="border-y border-slate-800/70 bg-[#080f20]/50">
          <div className="max-w-[1280px] mx-auto px-6 py-20 lg:py-24 space-y-20">
            {/* Spotlight 1: QR & UPI */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
              <div className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-800 bg-[#070d1c] min-h-[280px]">
                {!imgErrors['qr'] ? (
                  <img
                    src={QR_IMG}
                    alt="Dark glass prism refracting cyan light over geometric titanium square matrix"
                    referrerPolicy="no-referrer"
                    onError={() => markError('qr')}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-[#091225]">
                    <QrCode className="w-16 h-16 text-cyan-400" />
                  </div>
                )}
              </div>
              <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
                <p className="text-xs font-medium text-cyan-300">QR &amp; UPI Protection</p>
                <h3 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
                  Inspect QR codes and payment handles before your camera opens them
                </h3>
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
                  Upload any QR screenshot or scan live with your mobile camera. Zentrix Cyber Shield AI decodes the destination locally, extracts UPI payee handles, amounts, and merchant category codes, and warns you about refund or collect-request lures.
                </p>
                <ul className="space-y-2.5 text-sm text-slate-300">
                  <li className="flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Never launches external URLs or payment apps automatically</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Flags pre-filled debit amounts and unverified merchant codes</span>
                  </li>
                </ul>
              </div>
            </div>

            {/* Spotlight 2: Threat Intelligence */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
              <div className="lg:col-span-6 order-2 lg:order-1 flex flex-col justify-center space-y-5">
                <p className="text-xs font-medium text-cyan-300">India-First, Global Architecture</p>
                <h3 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
                  Transparent verification sources with honest status reporting
                </h3>
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
                  Every scan report discloses exactly which intelligence providers were checked—including optional Google Safe Browsing and VirusTotal integrations—and clearly marks any provider that is not yet configured on your deployment.
                </p>
                <ul className="space-y-2.5 text-sm text-slate-300">
                  <li className="flex items-center gap-2.5">
                    <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Zero fabricated threat scores or simulated provider matches</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Community fraud reporting stored via hashed indicators in PostgreSQL</span>
                  </li>
                </ul>
              </div>
              <div className="lg:col-span-6 order-1 lg:order-2 rounded-xl overflow-hidden border border-slate-800 bg-[#070d1c] min-h-[280px]">
                {!imgErrors['globe'] ? (
                  <img
                    src={GLOBE_IMG}
                    alt="Dark slate global threat network visualization centered on India"
                    referrerPolicy="no-referrer"
                    onError={() => markError('globe')}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-[#091225]">
                    <Globe className="w-16 h-16 text-blue-400" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Enterprise Section */}
        <section id="enterprise" className="max-w-[1280px] mx-auto px-6 py-20 lg:py-24 space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 relative rounded-xl overflow-hidden border border-slate-800 min-h-[300px]">
              {!imgErrors['hq'] ? (
                <img
                  src={HQ_IMG}
                  alt="Modern dark architectural security operations headquarters at dusk"
                  referrerPolicy="no-referrer"
                  onError={() => markError('hq')}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-[#091225]">
                  <Building2 className="w-16 h-16 text-blue-400" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#050914]/80 via-[#050914]/20 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6">
                <p className="text-xs text-cyan-300 font-medium">For SMEs, Institutions &amp; Enterprises</p>
                <p className="text-xl font-semibold text-white mt-1">
                  Shared workspaces, role permissions, hashed API keys, and audit logs
                </p>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between space-y-6 p-6 glass-surface rounded-xl">
              <div className="space-y-4">
                <h3 className="text-2xl font-bold text-white">Business Security Command</h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Designed for e-commerce teams, financial service providers, schools, and growing organizations who need centralized visibility across team scans and employee phishing readiness.
                </p>
                <div className="space-y-3 text-sm text-slate-300 pt-2">
                  <div className="flex justify-between pb-2 border-b border-slate-800">
                    <span className="text-slate-400">Access control</span>
                    <span className="text-white font-medium">Owner / Admin / Analyst / Viewer</span>
                  </div>
                  <div className="flex justify-between pb-2 border-b border-slate-800">
                    <span className="text-slate-400">API credentials</span>
                    <span className="text-white font-medium">SHA-256 hashed keys</span>
                  </div>
                  <div className="flex justify-between pb-2 border-b border-slate-800">
                    <span className="text-slate-400">Employee training</span>
                    <span className="text-white font-medium">Interactive fraud modules</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Compliance exports</span>
                    <span className="text-white font-medium">Branded PDF &amp; audit trail</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => (isAuthenticated ? onEnterApp('business') : onSignIn())}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-100 hover:bg-white text-slate-950 text-sm font-semibold transition-colors cursor-pointer"
              >
                Open Business Dashboard
              </button>
            </div>
          </div>
        </section>

        {/* Pricing Plans */}
        <section id="pricing" className="border-t border-slate-800/70 bg-[#080f20]/40">
          <div className="max-w-[1280px] mx-auto px-6 py-20 lg:py-24 space-y-12">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-medium text-cyan-300">Subscription Architecture</p>
              <h2 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
                Transparent plans for individuals and global teams
              </h2>
              <p className="text-sm sm:text-base text-slate-300">
                Paid tiers remain locked until server-side payment verification completes through Razorpay (India) or Stripe (International).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
              {PLAN_CATALOG.map((plan) => (
                <div
                  key={plan.code}
                  className={`flex flex-col justify-between p-6 rounded-xl border ${
                    plan.code === 'BUSINESS'
                      ? 'bg-[#0c1a36] border-cyan-500/40'
                      : 'bg-[#080f20] border-slate-800'
                  }`}
                >
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold text-white">{plan.name}</h3>
                      <p className="text-xs text-slate-400 mt-1">{plan.audience}</p>
                    </div>
                    <div className="pt-2 pb-4 border-b border-slate-800 font-mono tabular-nums">
                      {plan.priceInrMonthly === null ? (
                        <p className="text-2xl font-semibold text-white">Custom</p>
                      ) : (
                        <div>
                          <span className="text-2xl font-semibold text-white">
                            ₹{plan.priceInrMonthly.toLocaleString('en-IN')}
                          </span>
                          <span className="text-xs text-slate-400"> / mo</span>
                          {plan.priceUsdMonthly !== null && plan.priceUsdMonthly > 0 && (
                            <p className="text-xs text-slate-400 mt-1">Approx. ${plan.priceUsdMonthly}/mo global</p>
                          )}
                        </div>
                      )}
                    </div>
                    <ul className="space-y-2.5 text-sm text-slate-300">
                      {plan.features.map((f, i) => (
                        <li key={i} className="leading-snug flex items-start gap-2">
                          <span className="text-cyan-400 mt-0.5">—</span>
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => (isAuthenticated ? onEnterApp('pricing') : onSignIn())}
                    className={`mt-6 w-full py-2.5 px-4 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      plan.code === 'BUSINESS'
                        ? 'bg-blue-600 hover:bg-blue-500 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                    }`}
                  >
                    {plan.code === 'FREE' ? 'Start Free' : plan.code === 'ENTERPRISE' ? 'Contact Sales' : 'View Plan Details'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Roadmap */}
        <section id="roadmap" className="max-w-[1280px] mx-auto px-6 py-20 lg:py-24 space-y-10">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-medium text-cyan-300">Platform Roadmap</p>
            <h2 className="text-3xl font-bold text-white tracking-tight">
              From web command centre to browser &amp; mobile protection
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-6">
            {ROADMAP_PHASES.map((phase) => (
              <div key={phase.phase} className="pt-4 border-t border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-400">{phase.phase}</span>
                  <span
                    className={
                      phase.status === 'Live'
                        ? 'text-emerald-400 font-medium'
                        : phase.status === 'Gateway Ready'
                          ? 'text-amber-400 font-medium'
                          : 'text-slate-400'
                    }
                  >
                    {phase.status}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-white">{phase.title}</h3>
                <ul className="space-y-1.5 text-xs text-slate-400 leading-relaxed">
                  {phase.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-slate-800/80 bg-[#040711]">
        <div className="max-w-[1280px] mx-auto px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="space-y-1">
            <p className="text-slate-200 font-medium">Zentrix Cyber Shield AI · Zentrix Digital Solutions</p>
            <p>Think Before You Click. Stay Protected with AI. India Cyber Crime Helpline: 1930 (cybercrime.gov.in)</p>
          </div>
          <div className="flex items-center gap-6">
            <a href="#capabilities" className="hover:text-white transition-colors">Capabilities</a>
            <a href="#pricing" className="hover:text-white transition-colors">Pricing</a>
            <button
              type="button"
              onClick={() => (isAuthenticated ? onEnterApp('support') : onSignIn())}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Support
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
