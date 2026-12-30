import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bot,
  Building2,
  CreditCard,
  FileSearch,
  FileText,
  Globe,
  GraduationCap,
  History,
  Laptop,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquareWarning,
  Phone,
  QrCode,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, readJsonResponse } from './lib/firebase.ts';
import type { LanguageCode } from './lib/domain.ts';
import { LandingPage } from './components/LandingPage.tsx';
import { AuthView } from './components/AuthView.tsx';
import { CyberShieldEmblem } from './components/CyberShieldLogo.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ScannerPanel } from './components/ScannerPanel.tsx';
import { QrScannerView } from './components/QrScannerView.tsx';
import { AssistantView } from './components/AssistantView.tsx';
import { HistoryAndReportsView } from './components/HistoryAndReportsView.tsx';
import { BusinessDashboardView } from './components/BusinessDashboardView.tsx';
import { PricingView, TrainingView } from './components/TrainingAndPricingViews.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { SettingsView, SupportView } from './components/SettingsAndSupportViews.tsx';
import { PhoneCallerIdHub } from './components/PhoneCallerIdHub.tsx';
import { ScamSmsAnalyzerView } from './components/ScamSmsAnalyzerView.tsx';
import { IncomingCallOverlay } from './components/IncomingCallOverlay.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAWidgets.tsx';
import { DeviceScanView } from './components/DeviceScanView.tsx';
import { UnifiedIdentifierView } from './components/UnifiedIdentifierView.tsx';
import { EthicalHackingLab } from './components/EthicalHackingLab.tsx';

type NavTab =
  | 'dashboard'
  | 'url-scanner'
  | 'message-scanner'
  | 'email-scanner'
  | 'caller-id'
  | 'scam-sms'
  | 'identifier'
  | 'qr-scanner'
  | 'file-scanner'
  | 'device-scanner'
  | 'ethical-lab'
  | 'assistant'
  | 'history'
  | 'reports'
  | 'business'
  | 'training'
  | 'pricing'
  | 'settings'
  | 'support'
  | 'admin';

interface BootstrapData {
  user: { id: number; email: string; role: string; status: string };
  profile: {
    displayName: string;
    preferredLanguage: string;
    country: string;
    accountType: string;
    trainingCompletedIds: string[];
    marketingConsent: boolean;
    retentionDays: number;
  };
  subscription: { planCode: string; monthlyScanLimit: number; status: string };
  monthlyScansUsed: number;
  workspaces: Array<{ id: number; name: string; workspaceType: string; industry: string; role: string }>;
  integrations: Record<string, boolean>;
}

const NAV_TITLES: Record<NavTab, string> = {
  dashboard: 'Personal Dashboard',
  'url-scanner': 'URL Security Scanner',
  'message-scanner': 'Message & Scam Detector',
  'email-scanner': 'Email Phishing Detector',
  'caller-id': 'Phone & Caller ID',
  'scam-sms': 'Scam SMS / WhatsApp Check',
  identifier: 'Spam Identifier',
  'qr-scanner': 'QR Code Protection',
  'file-scanner': 'File Hash Analysis',
  'device-scanner': 'Device Security Audit',
  'ethical-lab': 'Ethical Hacking Toolkit',
  assistant: 'AI Security Assistant',
  history: 'Scan History',
  reports: 'Security Reports',
  business: 'Business Dashboard',
  training: 'Awareness Training',
  pricing: 'Plans & Billing',
  settings: 'Settings & Privacy',
  support: 'Help & Support',
  admin: 'Admin Governance',
};

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [viewMode, setViewMode] = useState<'landing' | 'auth' | 'app'>('landing');
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [prefillUrl, setPrefillUrl] = useState('');
  const [prefillPhone, setPrefillPhone] = useState('');
  const [selectedScanId, setSelectedScanId] = useState<number | null>(null);

  const [account, setAccount] = useState<BootstrapData | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<number | null>(null);
  const [language, setLanguage] = useState<LanguageCode>('en');

  // Support PWA share_target and shortcut deep links (?tab=caller-id&phone=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedPhone = params.get('phone');
    const sharedTab = params.get('tab');
    if (sharedPhone) {
      setPrefillPhone(sharedPhone);
      setActiveTab('caller-id');
      setViewMode('app');
    } else if (sharedTab && sharedTab in NAV_TITLES) {
      setActiveTab(sharedTab as NavTab);
      setViewMode('app');
    }
  }, []);

  const fetchAccount = useCallback(async () => {
    setAccountError(null);
    try {
      const resp = await authFetch('/api/me');
      const json = await readJsonResponse<BootstrapData & { error?: string }>(resp);
      if (!resp.ok) throw new Error(json.error || 'Could not load account.');
      setAccount(json);
      if (json.profile?.preferredLanguage) {
        setLanguage(json.profile.preferredLanguage as LanguageCode);
      }
      if (json.workspaces?.length > 0) {
        setActiveWorkspaceId((prev) => prev ?? json.workspaces[0].id);
      }
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Unable to connect to Zentrix Cyber Shield AI API.');
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void fetchAccount();
      } else {
        setAccount(null);
        setActiveWorkspaceId(null);
      }
    });
    return () => unsub();
  }, [fetchAccount]);

  const handleEnterApp = (tab?: string) => {
    if (tab && tab in NAV_TITLES) {
      setActiveTab(tab as NavTab);
    }
    setViewMode('app');
  };

  const handleInspectUrlFromOtherTool = (url: string) => {
    setPrefillUrl(url);
    setActiveTab('url-scanner');
  };

  const handleOpenScanDetail = (scanId: number) => {
    setSelectedScanId(scanId);
    setActiveTab('history');
  };

  const handleSignOut = async () => {
    await logOut();
    setViewMode('landing');
    setActiveTab('dashboard');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#050914] flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-300 text-sm">
          <CyberShieldEmblem size={28} />
          <span>Loading Zentrix Cyber Shield AI...</span>
        </div>
      </div>
    );
  }

  if (viewMode === 'landing') {
    return (
      <LandingPage
        isAuthenticated={Boolean(firebaseUser)}
        onEnterApp={handleEnterApp}
        onSignIn={() => setViewMode('auth')}
      />
    );
  }

  if (viewMode === 'auth' || !firebaseUser) {
    return (
      <AuthView
        onBack={() => setViewMode('landing')}
        onSuccess={() => {
          setViewMode('app');
          void fetchAccount();
        }}
      />
    );
  }

  const isAdmin = account?.user.role === 'admin';

  const navGroups: Array<{
    heading: string;
    items: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }>;
  }> = [
    {
      heading: 'Overview',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'assistant', label: 'AI Assistant', icon: Bot },
      ],
    },
    {
      heading: 'Scanners',
      items: [
        { id: 'caller-id', label: 'Phone & Caller ID', icon: Phone },
        { id: 'scam-sms', label: 'Scam SMS / WhatsApp', icon: MessageSquareWarning },
        { id: 'identifier', label: 'Email & Link ID', icon: Search },
        { id: 'url-scanner', label: 'URL Scanner', icon: Globe },
        { id: 'qr-scanner', label: 'QR Scanner', icon: QrCode },
        { id: 'file-scanner', label: 'File Hash Check', icon: FileSearch },
        { id: 'device-scanner', label: 'Device Scan', icon: Laptop },
        { id: 'ethical-lab', label: 'Ethical Hacking Lab', icon: ShieldCheck },
      ],
    },
    {
      heading: 'Records',
      items: [
        { id: 'history', label: 'Scan History', icon: History },
        { id: 'reports', label: 'Reports', icon: FileText },
      ],
    },
    {
      heading: 'Organization',
      items: [
        { id: 'business', label: 'Business Hub', icon: Building2 },
        { id: 'training', label: 'Training', icon: GraduationCap },
        { id: 'pricing', label: 'Plans & Billing', icon: CreditCard },
        ...(isAdmin ? [{ id: 'admin' as NavTab, label: 'Admin Console', icon: ShieldAlert }] : []),
      ],
    },
    {
      heading: 'Account',
      items: [
        { id: 'settings', label: 'Settings', icon: Settings },
        { id: 'support', label: 'Help & Support', icon: LifeBuoy },
      ],
    },
  ];

  const selectTab = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (tab !== 'history') setSelectedScanId(null);
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#070d1b] border-r border-slate-800/80">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80 shrink-0">
        <button
          type="button"
          onClick={() => setViewMode('landing')}
          className="flex items-center gap-2.5 text-sm font-bold text-white whitespace-nowrap cursor-pointer font-display"
        >
          <CyberShieldEmblem size={22} />
          <span>Zentrix Cyber Shield AI</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.heading} className="space-y-1">
            <p className="px-3 text-[11px] font-medium text-slate-500">{group.heading}</p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0e1e3d] text-cyan-300 font-medium'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/50'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-800/80 space-y-3 shrink-0">
        <div className="text-xs min-w-0">
          <p className="text-slate-200 font-medium truncate">
            {account?.profile?.displayName || firebaseUser.displayName || 'Account'}
          </p>
          <p className="text-slate-500 truncate">{firebaseUser.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-700 hover:border-slate-500 text-xs text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050914] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{SidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{SidebarContent}</div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 pb-24 lg:pb-0">
        {/* Contextual Workspace Header */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#050914]/90 backdrop-blur-md border-b border-slate-800/80 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/60 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline">Cyber Shield AI</span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <h1 className="font-semibold text-white truncate">{NAV_TITLES[activeTab]}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton />
            <select
              aria-label="Analysis language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="px-2.5 py-1.5 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-slate-200 focus:outline-none"
            >
              <option value="en">EN</option>
              <option value="hi">हिन्दी</option>
              <option value="gu">ગુજરાતી</option>
            </select>
            {account && account.workspaces.length > 0 && (
              <select
                aria-label="Active workspace"
                value={activeWorkspaceId ?? ''}
                onChange={(e) => setActiveWorkspaceId(Number(e.target.value))}
                className="hidden sm:block max-w-[160px] truncate px-2.5 py-1.5 rounded-lg bg-[#080f20] border border-slate-700 text-xs text-slate-200 focus:outline-none"
              >
                {account.workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {accountError && (
            <div className="mb-6 p-4 rounded-xl bg-red-950/40 border border-red-500/30 text-sm text-red-300 flex items-center justify-between gap-4">
              <span>{accountError}</span>
              <button
                type="button"
                onClick={() => void fetchAccount()}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              monthlyUsed={account?.monthlyScansUsed ?? 0}
              monthlyLimit={account?.subscription?.monthlyScanLimit ?? 25}
              planCode={account?.subscription?.planCode ?? 'FREE'}
              onNavigate={(t) => selectTab(t as NavTab)}
              onOpenScan={handleOpenScanDetail}
            />
          )}

          {activeTab === 'url-scanner' && (
            <ScannerPanel
              key={`url-${prefillUrl}`}
              mode="url"
              language={language}
              activeWorkspaceId={activeWorkspaceId}
              prefillUrl={prefillUrl}
              onScanCompleted={() => void fetchAccount()}
              onSwitchToUrl={handleInspectUrlFromOtherTool}
            />
          )}

          {activeTab === 'message-scanner' && (
            <ScannerPanel
              key="message"
              mode="message"
              language={language}
              activeWorkspaceId={activeWorkspaceId}
              onScanCompleted={() => void fetchAccount()}
              onSwitchToUrl={handleInspectUrlFromOtherTool}
            />
          )}

          {activeTab === 'email-scanner' && (
            <ScannerPanel
              key="email"
              mode="email"
              language={language}
              activeWorkspaceId={activeWorkspaceId}
              onScanCompleted={() => void fetchAccount()}
              onSwitchToUrl={handleInspectUrlFromOtherTool}
            />
          )}

          {activeTab === 'file-scanner' && (
            <ScannerPanel
              key="file"
              mode="file"
              language={language}
              activeWorkspaceId={activeWorkspaceId}
              onScanCompleted={() => void fetchAccount()}
              onSwitchToUrl={handleInspectUrlFromOtherTool}
            />
          )}

          {activeTab === 'caller-id' && (
            <PhoneCallerIdHub language={language} initialPhone={prefillPhone} />
          )}

          {activeTab === 'scam-sms' && (
            <ScamSmsAnalyzerView
              language={language}
              onInspectUrl={handleInspectUrlFromOtherTool}
            />
          )}

          {activeTab === 'identifier' && (
            <UnifiedIdentifierView
              language={language}
              onOpenCallerId={() => selectTab('caller-id')}
              onDeepScanUrl={handleInspectUrlFromOtherTool}
            />
          )}

          {activeTab === 'ethical-lab' && <EthicalHackingLab />}

          {activeTab === 'device-scanner' && (
            <DeviceScanView
              language={language}
              activeWorkspaceId={activeWorkspaceId}
              onScanCompleted={() => void fetchAccount()}
            />
          )}

          {activeTab === 'qr-scanner' && (
            <QrScannerView
              language={language}
              activeWorkspaceId={activeWorkspaceId}
              onScanCompleted={() => void fetchAccount()}
              onInspectUrl={handleInspectUrlFromOtherTool}
            />
          )}

          {activeTab === 'assistant' && (
            <AssistantView language={language} onLanguageChange={setLanguage} />
          )}

          {activeTab === 'history' && (
            <HistoryAndReportsView
              mode="history"
              selectedScanId={selectedScanId}
              onSelectScanId={setSelectedScanId}
              onNavigate={(t) => selectTab(t as NavTab)}
            />
          )}

          {activeTab === 'reports' && (
            <HistoryAndReportsView
              mode="reports"
              selectedScanId={null}
              onSelectScanId={() => {}}
              onNavigate={(t) => selectTab(t as NavTab)}
            />
          )}

          {activeTab === 'business' && (
            <BusinessDashboardView
              workspaces={account?.workspaces || []}
              activeWorkspaceId={activeWorkspaceId}
              onSelectWorkspace={(id) => setActiveWorkspaceId(id)}
              onRefreshAccount={fetchAccount}
            />
          )}

          {activeTab === 'training' && (
            <TrainingView
              completedIds={account?.profile?.trainingCompletedIds || []}
              onCompletedUpdated={(nextIds) =>
                setAccount((prev) =>
                  prev
                    ? { ...prev, profile: { ...prev.profile, trainingCompletedIds: nextIds } }
                    : prev,
                )
              }
            />
          )}

          {activeTab === 'pricing' && (
            <PricingView
              currentPlanCode={account?.subscription?.planCode || 'FREE'}
              integrations={account?.integrations}
            />
          )}

          {activeTab === 'admin' && isAdmin && <AdminDashboardView />}

          {activeTab === 'settings' && account?.profile && (
            <SettingsView
              profile={account.profile}
              email={firebaseUser.email || ''}
              onProfileUpdated={(nextProfile) => {
                setAccount((prev) =>
                  prev
                    ? {
                        ...prev,
                        profile: { ...prev.profile, ...nextProfile },
                      }
                    : prev,
                );
                if (nextProfile.preferredLanguage) {
                  setLanguage(nextProfile.preferredLanguage as LanguageCode);
                }
              }}
            />
          )}

          {activeTab === 'support' && <SupportView />}
        </main>
      </div>

      {/* Compact Mobile Bottom Thumb Navigation (<= 15% viewport height) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 min-h-14 pb-[env(safe-area-inset-bottom)] bg-[#070d1b]/95 backdrop-blur-md border-t border-slate-800/90 grid grid-cols-5">
        {[
          { id: 'dashboard' as NavTab, label: 'Home', icon: LayoutDashboard },
          { id: 'caller-id' as NavTab, label: 'Caller ID', icon: Phone },
          { id: 'scam-sms' as NavTab, label: 'SMS Check', icon: MessageSquareWarning },
          { id: 'qr-scanner' as NavTab, label: 'QR', icon: QrCode },
          { id: 'assistant' as NavTab, label: 'AI Help', icon: Bot },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] cursor-pointer ${
                active ? 'text-cyan-300' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      <IncomingCallOverlay
        onInspectNumber={(phone) => {
          setPrefillPhone(phone);
          selectTab('caller-id');
        }}
      />
      <OfflineIndicator />
    </div>
  );
}
