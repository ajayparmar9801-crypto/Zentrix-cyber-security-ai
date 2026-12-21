import { useEffect, useState } from 'react';
import { PhoneIncoming, Radio, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { subscribeIncomingCalls, type ResolvedIncomingCall } from '../lib/nativeCallBridge.ts';
import { getScoreBand } from './RiskScoreGauge.tsx';

export function IncomingCallOverlay({
  onInspectNumber,
}: {
  onInspectNumber: (phoneNumber: string) => void;
}) {
  const [activeCall, setActiveCall] = useState<ResolvedIncomingCall | null>(null);

  useEffect(() => {
    return subscribeIncomingCalls((resolved) => {
      setActiveCall(resolved);
    });
  }, []);

  if (!activeCall) return null;

  const band = getScoreBand(activeCall.riskScore);
  const borderClass =
    activeCall.riskScore >= 71
      ? 'border-red-500/60 bg-[#1a0a10]/95'
      : activeCall.riskScore >= 31
        ? 'border-amber-500/55 bg-[#1b1407]/95'
        : 'border-emerald-500/50 bg-[#071a15]/95';

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-label="Incoming call identity alert"
      className="fixed top-4 left-4 right-4 sm:left-auto sm:right-5 sm:w-[380px] z-[60]"
    >
      <div className={`rounded-2xl border p-4 shadow-2xl backdrop-blur-md space-y-3 ${borderClass}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`p-2 rounded-xl border ${band.badgeClass} shrink-0`}>
              {activeCall.riskScore >= 31 ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <ShieldCheck className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-300 flex items-center gap-1">
                <PhoneIncoming className="w-3 h-3 text-cyan-400" />
                Incoming Call · CyberShield
              </p>
              <p className="text-base font-bold text-white truncate">{activeCall.callerName}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveCall(null)}
            aria-label="Dismiss incoming call banner"
            className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-slate-200">{activeCall.phoneNumber}</span>
          <span className={`font-mono font-semibold border rounded-full px-2.5 py-0.5 ${band.badgeClass}`}>
            Risk {activeCall.riskScore}/100 · {activeCall.category}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-white/10">
          <span className="inline-flex items-center gap-1 truncate">
            <Radio className="w-3 h-3 text-cyan-400 shrink-0" />
            {activeCall.telecom.operator} · {activeCall.reportCount} report(s)
          </span>
          <button
            type="button"
            onClick={() => {
              const phone = activeCall.phoneNumber;
              setActiveCall(null);
              onInspectNumber(phone);
            }}
            className="text-cyan-300 hover:text-cyan-200 font-semibold whitespace-nowrap cursor-pointer"
          >
            View Details
          </button>
        </div>
      </div>
    </div>
  );
}
