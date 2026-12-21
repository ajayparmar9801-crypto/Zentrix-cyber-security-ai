import { Capacitor } from '@capacitor/core';
import {
  detectIndianTelecomHint,
  fetchPhoneReportsConsensus,
  normalizePhoneKey,
  type TelecomInfo,
} from './supabasePhoneReports.ts';

export interface IncomingCallEventDetail {
  phoneNumber: string;
  callerName?: string;
  category?: string;
  reportCount?: number;
  riskScore?: number;
}

export interface ResolvedIncomingCall {
  phoneNumber: string;
  callerName: string;
  category: string;
  riskScore: number;
  reportCount: number;
  source: 'supabase' | 'local_demo';
  telecom: TelecomInfo;
  receivedAt: string;
}

interface AndroidBridgeWindow extends Window {
  AndroidBridge?: {
    isCallScreeningRoleHeld?: () => boolean;
    requestCallScreeningRole?: () => void;
    canDrawOverlays?: () => boolean;
    requestOverlayPermission?: () => void;
    onCallerResolved?: (jsonResult: string) => void;
  };
}

export const INCOMING_CALL_EVENT = 'zentrix:incoming-call';

export function isNativeAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isCallScreeningRoleHeld(): boolean {
  try {
    const win = window as AndroidBridgeWindow;
    return Boolean(win.AndroidBridge?.isCallScreeningRoleHeld?.());
  } catch {
    return false;
  }
}

export function requestCallScreeningRole(): boolean {
  try {
    const win = window as AndroidBridgeWindow;
    if (win.AndroidBridge?.requestCallScreeningRole) {
      win.AndroidBridge.requestCallScreeningRole();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function canDrawOverlays(): boolean {
  try {
    const win = window as AndroidBridgeWindow;
    if (win.AndroidBridge?.canDrawOverlays) {
      return Boolean(win.AndroidBridge.canDrawOverlays());
    }
    return false;
  } catch {
    return false;
  }
}

export function requestOverlayPermission(): boolean {
  try {
    const win = window as AndroidBridgeWindow;
    if (win.AndroidBridge?.requestOverlayPermission) {
      win.AndroidBridge.requestOverlayPermission();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function resolveIncomingCall(
  detail: IncomingCallEventDetail,
): Promise<ResolvedIncomingCall> {
  const normalized = normalizePhoneKey(detail.phoneNumber || '', '+91');
  const telecom = detectIndianTelecomHint(normalized);

  // Query Supabase phone_reports table (auto-falls back to localStorage demo records)
  const consensus = await fetchPhoneReportsConsensus(normalized);

  const callerName =
    consensus.topCallerName !== 'Unknown Caller'
      ? consensus.topCallerName
      : detail.callerName || 'Unknown Caller';

  const category =
    consensus.dominantCategory !== 'Unknown'
      ? consensus.dominantCategory
      : detail.category || 'Unknown';

  const riskScore =
    consensus.totalReports > 0
      ? consensus.spamScore
      : typeof detail.riskScore === 'number'
        ? Math.max(0, Math.min(100, Math.round(detail.riskScore)))
        : consensus.spamScore;

  const resolved: ResolvedIncomingCall = {
    phoneNumber: normalized,
    callerName,
    category,
    riskScore,
    reportCount: Math.max(consensus.totalReports, detail.reportCount || 0),
    source: consensus.source,
    telecom,
    receivedAt: new Date().toISOString(),
  };

  // Send resolved identity back to native Android bridge (if running inside Capacitor APK)
  try {
    const win = window as AndroidBridgeWindow;
    win.AndroidBridge?.onCallerResolved?.(JSON.stringify(resolved));
  } catch {
    // Ignore when not running inside Android WebView
  }

  return resolved;
}

export function subscribeIncomingCalls(
  onResolved: (call: ResolvedIncomingCall) => void,
): () => void {
  const handler = (event: Event) => {
    const custom = event as CustomEvent<IncomingCallEventDetail>;
    const phoneNumber = custom.detail?.phoneNumber;
    if (!phoneNumber) return;

    void resolveIncomingCall(custom.detail).then(onResolved);
  };

  window.addEventListener(INCOMING_CALL_EVENT, handler);
  return () => window.removeEventListener(INCOMING_CALL_EVENT, handler);
}

export function simulateIncomingCall(phoneNumber: string) {
  window.dispatchEvent(
    new CustomEvent<IncomingCallEventDetail>(INCOMING_CALL_EVENT, {
      detail: { phoneNumber },
    }),
  );
}
