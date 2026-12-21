import { useState } from 'react';
import { CheckCircle2, GraduationCap, Lock, ShieldAlert } from 'lucide-react';
import { PLAN_CATALOG, ROADMAP_PHASES, TRAINING_MODULES } from '../lib/domain.ts';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';

export function TrainingView({
  completedIds,
  onCompletedUpdated,
}: {
  completedIds: string[];
  onCompletedUpdated: (nextIds: string[]) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [pickedOption, setPickedOption] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  const activeModule = TRAINING_MODULES[selectedIdx];
  const isCorrect = pickedOption === activeModule.correctIndex;
  const alreadyDone = completedIds.includes(activeModule.id);

  const handleSubmit = async () => {
    if (pickedOption === null) return;
    setSubmitted(true);
    if (pickedOption === activeModule.correctIndex && !alreadyDone) {
      setSaving(true);
      try {
        const resp = await authFetch('/api/training/complete', {
          method: 'POST',
          body: JSON.stringify({ moduleId: activeModule.id }),
        });
        if (resp.ok) {
          onCompletedUpdated(Array.from(new Set([...completedIds, activeModule.id])));
        }
      } finally {
        setSaving(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 glass-surface rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-white font-semibold">
            <GraduationCap className="w-5 h-5 text-cyan-400" />
            <h2>Phishing Awareness Training</h2>
          </div>
          <p className="text-xs text-slate-400 tabular-nums">
            Progress saved: {completedIds.length} / {TRAINING_MODULES.length} completed
          </p>
          <div className="space-y-1.5 pt-2">
            {TRAINING_MODULES.map((m, idx) => {
              const done = completedIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedIdx(idx);
                    setPickedOption(null);
                    setSubmitted(false);
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    idx === selectedIdx
                      ? 'bg-[#0c1a36] border-cyan-500/40'
                      : 'bg-[#080f20] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">{m.category}</span>
                    {done && (
                      <span className="text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Done
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-white mt-1">{m.title}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 glass-surface rounded-xl p-6 space-y-5">
          <div className="space-y-1.5">
            <p className="text-xs text-cyan-300">
              {activeModule.category} · {activeModule.duration}
            </p>
            <h3 className="text-xl font-semibold text-white">{activeModule.title}</h3>
          </div>

          <p className="text-sm text-slate-200 leading-relaxed">{activeModule.question}</p>

          <div className="space-y-2.5">
            {activeModule.options.map((opt, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setPickedOption(idx);
                  setSubmitted(false);
                }}
                className={`w-full text-left p-4 rounded-lg border text-sm transition-colors cursor-pointer ${
                  pickedOption === idx
                    ? 'bg-[#0c1a36] border-cyan-400 text-white'
                    : 'bg-[#080f20] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              disabled={pickedOption === null || saving}
              onClick={() => void handleSubmit()}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving progress...' : 'Submit Answer'}
            </button>
          </div>

          {submitted && (
            <div
              className={`p-4 rounded-lg border text-sm leading-relaxed ${
                isCorrect
                  ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                  : 'bg-amber-950/30 border-amber-500/30 text-amber-200'
              }`}
            >
              <p className="font-semibold mb-1">
                {isCorrect ? 'Correct decision' : 'Review this risk carefully'}
              </p>
              <p className="text-xs leading-relaxed opacity-90">{activeModule.explanation}</p>
            </div>
          )}
        </div>
      </div>

      {/* Browser Extension Roadmap Reference */}
      <div className="glass-surface rounded-xl p-6 space-y-4">
        <h3 className="text-base font-semibold text-white">Platform &amp; Browser Extension Roadmap</h3>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-5">
          {ROADMAP_PHASES.map((phase) => (
            <div key={phase.phase} className="pt-3 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-slate-400">{phase.phase}</span>
                <span className={phase.status === 'Live' ? 'text-emerald-400' : 'text-amber-400'}>
                  {phase.status}
                </span>
              </div>
              <p className="text-sm font-semibold text-white">{phase.title}</p>
              <ul className="space-y-1 text-xs text-slate-400">
                {phase.items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function PricingView({
  currentPlanCode,
  integrations,
}: {
  currentPlanCode: string;
  integrations?: Record<string, boolean>;
}) {
  const [provider, setProvider] = useState<'razorpay' | 'stripe'>('razorpay');
  const [message, setMessage] = useState<string | null>(null);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

  const handleCheckout = async (planCode: string) => {
    setMessage(null);
    setBusyPlan(planCode);
    try {
      const resp = await authFetch('/api/billing/checkout-intent', {
        method: 'POST',
        body: JSON.stringify({ planCode, provider }),
      });
      const json = await readJsonResponse<any>(resp);
      setMessage(json.error || 'Checkout verification required.');
    } catch {
      setMessage('Could not reach billing service.');
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Subscription Plans &amp; Quotas</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Current plan: <span className="text-cyan-300 font-medium">{currentPlanCode.replace('_', ' ')}</span> · Paid features unlock only after server-side payment verification.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#080f20] border border-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setProvider('razorpay')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              provider === 'razorpay' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            India (INR · Razorpay)
          </button>
          <button
            type="button"
            onClick={() => setProvider('stripe')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              provider === 'stripe' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Global (USD · Stripe)
          </button>
        </div>
      </div>

      {message && (
        <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
        {PLAN_CATALOG.map((plan) => {
          const isCurrent = plan.code === currentPlanCode;
          const isPro = plan.code === 'PERSONAL_PRO';
          return (
            <div
              key={plan.code}
              className={`flex flex-col justify-between p-6 rounded-xl border ${
                isCurrent
                  ? 'bg-[#0c1a36] border-cyan-500/50'
                  : isPro
                    ? 'bg-[#0a162e] border-blue-500/50'
                    : 'bg-[#080f20] border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-white">{plan.name}</h3>
                    {isPro && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
                        Best Value
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{plan.audience}</p>
                </div>
                <div className="pb-4 border-b border-slate-800 font-mono tabular-nums">
                  {plan.priceInrMonthly === null ? (
                    <span className="text-2xl font-semibold text-white">Custom</span>
                  ) : provider === 'razorpay' ? (
                    <>
                      <span className="text-2xl font-semibold text-white">
                        ₹{plan.priceInrMonthly.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-slate-400"> / month</span>
                    </>
                  ) : (
                    <>
                      <span className="text-2xl font-semibold text-white">${plan.priceUsdMonthly}</span>
                      <span className="text-xs text-slate-400"> / month</span>
                    </>
                  )}
                </div>
                <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                  {plan.features.map((f, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-cyan-400">—</span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                disabled={isCurrent || plan.code === 'FREE' || busyPlan === plan.code}
                onClick={() => void handleCheckout(plan.code)}
                className="mt-6 w-full py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {!isCurrent && plan.code !== 'FREE' && <Lock className="w-3.5 h-3.5" />}
                {isCurrent
                  ? 'Current Plan'
                  : plan.code === 'FREE'
                    ? 'Base Tier'
                    : busyPlan === plan.code
                      ? 'Checking...'
                      : `Upgrade via ${provider === 'razorpay' ? 'Razorpay' : 'Stripe'}`}
              </button>
            </div>
          );
        })}
      </div>

      <p className="text-xs text-slate-400">
        Gateway status: Razorpay is {integrations?.['razorpay'] ? 'configured' : 'not configured'} · Stripe is{' '}
        {integrations?.['stripe'] ? 'configured' : 'not configured'}. Configure merchant secrets in environment settings before enabling live billing.
      </p>
    </div>
  );
}
