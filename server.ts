import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { and, desc, eq, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';

import { db } from './src/db/index.ts';
import {
  apiKeys,
  auditLogs,
  callerIdentities,
  callerReports,
  notifications,
  profiles,
  scanResults,
  scans,
  securityAlerts,
  securityReports,
  subscriptions,
  supportTickets,
  threatIntelligence,
  users,
  workspaceMembers,
  workspaces,
} from './src/db/schema.ts';
import {
  ensureUserAccount,
  getAccountBootstrap,
  getAdminOverview,
  getMonthlyScanCount,
  getUserDashboardData,
  logAuditEvent,
  lookupCommunityThreatIntel,
  saveScanWithResult,
} from './src/db/queries.ts';
import { isAdminEmail, requireAdmin, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { safelyInspectUrl } from './src/server/ssrf.ts';
import {
  createSafeTargetLabel,
  generateApiKeyPair,
  parseUpiUri,
  redactSensitiveTokens,
  sha256,
} from './src/server/sanitize.ts';
import { runAssistantChat, runStructuredSecurityAnalysis } from './src/server/gemini.ts';
import {
  checkGoogleSafeBrowsing,
  checkVirusTotalHash,
  getIntegrationAvailability,
  type ExternalSourceCheck,
} from './src/server/integrations.ts';
import {
  CALLER_CATEGORIES,
  computeCallerSpamScore,
  getCallerLabel,
  normalizeAndAnalyzePhone,
} from './src/server/phone.ts';
import {
  analyzeEmailIdentity,
  analyzeLinkIdentity,
  analyzeSmsSpam,
} from './src/server/identifier.ts';
import { PLAN_CATALOG, TRAINING_MODULES, type LanguageCode, type ScanType } from './src/lib/domain.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Security headers for non-iframe-breaking protection
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
});

const scanLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Scan rate limit reached. Please pause briefly before scanning again.' },
});

app.use('/api', apiLimiter);

// Attach database user record after Firebase token verification
async function attachDbUser(req: AuthRequest, res: express.Response, next: express.NextFunction) {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const dbUser = await ensureUserAccount({
      uid: req.user.uid,
      email: req.user.email || '',
      displayName: req.user.name || undefined,
      avatarUrl: req.user.picture || undefined,
    });
    if (dbUser.status === 'suspended') {
      res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
      return;
    }
    req.dbUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      role: isAdminEmail(dbUser.email) ? 'admin' : dbUser.role,
      status: dbUser.status,
    };
    next();
  } catch (error) {
    console.error('Failed to sync user account:', error);
    res.status(500).json({ error: 'Unable to load account details. Please try again.' });
  }
}

async function verifyWorkspaceAccess(userId: number, userEmail: string, workspaceId: number): Promise<string | null> {
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!ws) return null;
  if (ws.ownerUserId === userId) return 'owner';
  const [membership] = await db
    .select({ role: workspaceMembers.role, status: workspaceMembers.status })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.invitedEmail, userEmail)))
    .limit(1);
  if (membership && membership.status !== 'removed') return membership.role;
  return null;
}

// ---------- PUBLIC ENDPOINTS ----------
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Zentrix CyberShield X', timestamp: new Date().toISOString() });
});

app.get('/api/public/plans', (_req, res) => {
  res.json({
    plans: PLAN_CATALOG,
    integrations: getIntegrationAvailability(),
  });
});

// ---------- AUTH / ACCOUNT BOOTSTRAP ----------
app.get('/api/me', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const data = await getAccountBootstrap(req.dbUser!.id);
    res.json({ ...data, integrations: getIntegrationAvailability() });
  } catch (error) {
    console.error('GET /api/me failed:', error);
    res.status(500).json({ error: 'Failed to load account profile.' });
  }
});

const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  preferredLanguage: z.enum(['en', 'hi', 'gu']).optional(),
  country: z.string().trim().min(2).max(4).optional(),
  accountType: z.enum(['personal', 'business']).optional(),
  marketingConsent: z.boolean().optional(),
  retentionDays: z.number().int().min(7).max(365).optional(),
});

app.patch('/api/me/profile', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile settings provided.' });
    return;
  }
  try {
    const [updated] = await db
      .update(profiles)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(profiles.userId, req.dbUser!.id))
      .returning();

    await logAuditEvent({
      userId: req.dbUser!.id,
      action: 'profile.updated',
      resourceType: 'profile',
      resourceId: String(req.dbUser!.id),
    });

    res.json({ profile: updated });
  } catch (error) {
    console.error('PATCH /api/me/profile failed:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// ---------- DASHBOARD ----------
app.get('/api/dashboard', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const data = await getUserDashboardData(req.dbUser!.id);
    res.json({ ...data, integrations: getIntegrationAvailability() });
  } catch (error) {
    console.error('GET /api/dashboard failed:', error);
    res.status(500).json({ error: 'Failed to load dashboard overview.' });
  }
});

app.patch('/api/alerts/:id/acknowledge', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const alertId = Number(req.params['id']);
  if (!Number.isInteger(alertId) || alertId <= 0) {
    res.status(400).json({ error: 'Invalid alert ID.' });
    return;
  }
  try {
    const [updated] = await db
      .update(securityAlerts)
      .set({ acknowledged: true })
      .where(and(eq(securityAlerts.id, alertId), eq(securityAlerts.userId, req.dbUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    res.json({ alert: updated });
  } catch (error) {
    console.error('Acknowledge alert failed:', error);
    res.status(500).json({ error: 'Failed to acknowledge alert.' });
  }
});

app.post('/api/notifications/read-all', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ read: true })
      .where(eq(notifications.userId, req.dbUser!.id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark notifications read failed:', error);
    res.status(500).json({ error: 'Failed to clear notifications.' });
  }
});

// ---------- SECURITY SCANNERS ----------
async function enforceQuota(userId: number): Promise<{ allowed: boolean; used: number; limit: number }> {
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).limit(1);
  const limit = sub?.monthlyScanLimit ?? 25;
  const used = await getMonthlyScanCount(userId);
  return { allowed: used < limit, used, limit };
}

const urlScanSchema = z.object({
  url: z.string().trim().min(3).max(2048),
  language: z.enum(['en', 'hi', 'gu']).default('en'),
  workspaceId: z.number().int().positive().nullable().optional(),
});

app.post('/api/scans/url', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = urlScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid URL to scan.' });
    return;
  }

  try {
    const quota = await enforceQuota(req.dbUser!.id);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Monthly scan limit reached (${quota.used}/${quota.limit}). View plans to increase your allowance.`,
      });
      return;
    }

    let workspaceId: number | null = null;
    if (parsed.data.workspaceId) {
      const access = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, parsed.data.workspaceId);
      if (access) workspaceId = parsed.data.workspaceId;
    }

    const inspection = await safelyInspectUrl(parsed.data.url);
    const targetHash = sha256(inspection.normalizedUrl.toLowerCase());
    const targetLabel = createSafeTargetLabel('url', inspection.normalizedUrl);

    const sourcesChecked: ExternalSourceCheck[] = [];
    if (!inspection.ssrfBlocked) {
      const gsb = await checkGoogleSafeBrowsing(inspection.normalizedUrl);
      sourcesChecked.push(gsb);
    } else {
      sourcesChecked.push({
        provider: 'Google Safe Browsing',
        status: 'not_configured',
        note: 'Skipped because target resolved to a blocked private/internal address.',
      });
    }

    const intelMatch = await lookupCommunityThreatIntel('url', targetHash);
    if (intelMatch) {
      sourcesChecked.push({
        provider: 'Zentrix Threat Intel Database',
        status: 'checked_flagged',
        note: `Matched ${intelMatch.reportCount} report(s) under ${intelMatch.threatCategory}.`,
      });
    } else {
      sourcesChecked.push({
        provider: 'Zentrix Threat Intel Database',
        status: 'checked_clean',
        note: 'No prior community threat reports recorded for this exact URL hash.',
      });
    }

    const domainIntelNote: ExternalSourceCheck = {
      provider: 'WHOIS / Domain Age Provider',
      status: 'not_configured',
      note: 'External WHOIS provider is not configured on this server.',
    };
    sourcesChecked.push(domainIntelNote);

    const analysis = await runStructuredSecurityAnalysis({
      scanType: 'url',
      language: parsed.data.language as LanguageCode,
      evidencePayload: {
        normalizedUrl: inspection.normalizedUrl,
        hostname: inspection.hostname,
        protocol: inspection.protocol,
        ssrfBlocked: inspection.ssrfBlocked,
        ssrfReason: inspection.ssrfReason,
        resolvedIps: inspection.resolvedIps,
        heuristics: inspection.heuristics,
        tls: inspection.tls,
        httpStatus: inspection.httpStatus,
        redirectChain: inspection.redirectChain,
        securityHeaders: inspection.securityHeaders,
        fetchError: inspection.fetchError,
        externalSources: sourcesChecked,
        communityIntelMatch: intelMatch
          ? { category: intelMatch.threatCategory, reportCount: intelMatch.reportCount, verified: intelMatch.verified }
          : null,
      },
    });

    const evidenceSignals: Array<{ name: string; status: string; detail: string }> = [
      ...inspection.heuristics.map((h) => ({ name: h.name, status: h.status, detail: h.detail })),
    ];

    if (inspection.ssrfBlocked) {
      evidenceSignals.unshift({
        name: 'Network Safety Guard',
        status: 'risk',
        detail: inspection.ssrfReason || 'Blocked private/internal network address.',
      });
    }

    if (inspection.tls.checked) {
      evidenceSignals.push({
        name: 'SSL/TLS Certificate',
        status: inspection.tls.valid ? 'pass' : 'risk',
        detail: inspection.tls.valid
          ? `Trusted certificate (${inspection.tls.protocol || 'TLS'}) issued by ${inspection.tls.issuer || 'Unknown CA'}${inspection.tls.daysRemaining !== null ? `, ${inspection.tls.daysRemaining} days remaining` : ''}.`
          : `TLS issue: ${inspection.tls.error || 'Certificate could not be verified'}.`,
      });
    }

    if (inspection.redirectChain.length > 1) {
      evidenceSignals.push({
        name: 'Redirect Analysis',
        status: inspection.redirectChain.length > 2 ? 'warning' : 'info',
        detail: `Observed ${inspection.redirectChain.length - 1} redirect hop(s).`,
      });
    }

    const saved = await saveScanWithResult({
      userId: req.dbUser!.id,
      workspaceId,
      scanType: 'url',
      targetLabel,
      targetHash,
      riskScore: analysis.riskScore,
      riskLevel: analysis.riskLevel,
      language: parsed.data.language,
      verdictTitle: analysis.verdictTitle,
      summary: analysis.summary,
      evidenceSignals,
      redFlags: analysis.redFlags,
      recommendations: analysis.recommendations,
      technicalDetails: {
        hostname: inspection.hostname,
        protocol: inspection.protocol,
        httpStatus: inspection.httpStatus,
        redirectCount: inspection.redirectChain.length - 1,
        redirectChain: inspection.redirectChain,
        tls: inspection.tls,
        securityHeaders: inspection.securityHeaders,
        ssrfBlocked: inspection.ssrfBlocked,
      },
      sourcesChecked,
      disclaimer: analysis.disclaimer,
      category: analysis.category,
    });

    res.json(saved);
  } catch (error) {
    console.error('URL scan error:', error);
    const message = error instanceof Error ? error.message : 'Unable to complete URL scan.';
    res.status(error instanceof Error && message.includes('valid web URL') ? 400 : 500).json({ error: message });
  }
});

const contentScanSchema = z.object({
  scanType: z.enum(['sms', 'email', 'job', 'investment', 'social', 'upi', 'phone']),
  content: z.string().trim().min(3).max(8000),
  sender: z.string().trim().max(300).optional(),
  replyTo: z.string().trim().max(300).optional(),
  subject: z.string().trim().max(300).optional(),
  language: z.enum(['en', 'hi', 'gu']).default('en'),
  workspaceId: z.number().int().positive().nullable().optional(),
});

app.post('/api/scans/content', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = contentScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide content to analyze.' });
    return;
  }

  try {
    const quota = await enforceQuota(req.dbUser!.id);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Monthly scan limit reached (${quota.used}/${quota.limit}). View plans to increase your allowance.`,
      });
      return;
    }

    let workspaceId: number | null = null;
    if (parsed.data.workspaceId) {
      const access = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, parsed.data.workspaceId);
      if (access) workspaceId = parsed.data.workspaceId;
    }

    const sanitizedContent = redactSensitiveTokens(parsed.data.content);
    const targetHash = sha256(`${parsed.data.scanType}:${sanitizedContent.toLowerCase()}`);
    const targetLabel = createSafeTargetLabel(parsed.data.scanType, sanitizedContent);

    const evidenceSignals: Array<{ name: string; status: string; detail: string }> = [];
    const technicalDetails: Record<string, unknown> = {};
    const sourcesChecked: ExternalSourceCheck[] = [];

    // Extract embedded URLs for structural check (never fetched automatically in content scan)
    const extractedUrls = Array.from(
      new Set((sanitizedContent.match(/https?:\/\/[^\s"'<>]+/gi) || []).slice(0, 5)),
    );
    if (extractedUrls.length > 0) {
      evidenceSignals.push({
        name: 'Embedded Links Found',
        status: 'warning',
        detail: `Detected ${extractedUrls.length} link(s) inside text. Inspect them separately using the URL Scanner before clicking.`,
      });
      technicalDetails['extractedUrlsCount'] = extractedUrls.length;
    }

    // Specific checks per scan type
    if (parsed.data.scanType === 'email') {
      const sender = (parsed.data.sender || '').trim();
      const replyTo = (parsed.data.replyTo || '').trim();
      if (sender && replyTo) {
        const senderDomain = sender.split('@')[1]?.replace(/[>\s]/g, '').toLowerCase();
        const replyDomain = replyTo.split('@')[1]?.replace(/[>\s]/g, '').toLowerCase();
        if (senderDomain && replyDomain && senderDomain !== replyDomain) {
          evidenceSignals.push({
            name: 'Reply-To Domain Mismatch',
            status: 'risk',
            detail: `Sender domain (${senderDomain}) does not match Reply-To domain (${replyDomain}).`,
          });
        } else if (senderDomain && replyDomain) {
          evidenceSignals.push({
            name: 'Sender Alignment',
            status: 'pass',
            detail: `Sender and Reply-To share domain (${senderDomain}).`,
          });
        }
      }
      technicalDetails['senderProvided'] = Boolean(sender);
      technicalDetails['replyToProvided'] = Boolean(replyTo);
      technicalDetails['subjectProvided'] = Boolean(parsed.data.subject);
    }

    if (parsed.data.scanType === 'upi') {
      const upiInfo = parseUpiUri(parsed.data.content);
      technicalDetails['upiParsed'] = upiInfo;
      if (upiInfo.isUpi) {
        evidenceSignals.push({
          name: 'UPI Format Detected',
          status: upiInfo.warnings.length > 0 ? 'warning' : 'info',
          detail: upiInfo.pa ? `Parsed payee handle: ${upiInfo.pa}` : 'Detected UPI URI scheme.',
        });
        for (const w of upiInfo.warnings) {
          evidenceSignals.push({ name: 'UPI Risk Signal', status: 'risk', detail: w });
        }
      }
    }

    if (parsed.data.scanType === 'phone') {
      const digits = parsed.data.content.replace(/\D/g, '');
      technicalDetails['digitLength'] = digits.length;
      sourcesChecked.push({
        provider: 'Telecom Spam Registry',
        status: 'not_configured',
        note: 'External telecom carrier reputation API is not configured. Using local community reports and pattern analysis.',
      });
    }

    const intelMatch = await lookupCommunityThreatIntel(parsed.data.scanType, targetHash);
    if (intelMatch) {
      sourcesChecked.push({
        provider: 'Zentrix Threat Intel Database',
        status: 'checked_flagged',
        note: `Matched ${intelMatch.reportCount} report(s) under ${intelMatch.threatCategory}.`,
      });
    } else {
      sourcesChecked.push({
        provider: 'Zentrix Threat Intel Database',
        status: 'checked_clean',
        note: 'No prior community reports matched this exact indicator hash.',
      });
    }

    const analysis = await runStructuredSecurityAnalysis({
      scanType: parsed.data.scanType as ScanType,
      language: parsed.data.language as LanguageCode,
      evidencePayload: {
        scanType: parsed.data.scanType,
        redactedContent: sanitizedContent,
        sender: parsed.data.sender || null,
        replyTo: parsed.data.replyTo || null,
        subject: parsed.data.subject || null,
        extractedUrlsCount: extractedUrls.length,
        structuralSignals: evidenceSignals,
        technicalDetails,
        communityIntelMatch: intelMatch
          ? { category: intelMatch.threatCategory, reportCount: intelMatch.reportCount }
          : null,
      },
    });

    const saved = await saveScanWithResult({
      userId: req.dbUser!.id,
      workspaceId,
      scanType: parsed.data.scanType,
      targetLabel,
      targetHash,
      riskScore: analysis.riskScore,
      riskLevel: analysis.riskLevel,
      language: parsed.data.language,
      verdictTitle: analysis.verdictTitle,
      summary: analysis.summary,
      evidenceSignals,
      redFlags: analysis.redFlags,
      recommendations: analysis.recommendations,
      technicalDetails,
      sourcesChecked,
      disclaimer: analysis.disclaimer,
      category: analysis.category,
    });

    res.json(saved);
  } catch (error) {
    console.error('Content scan error:', error);
    const message = error instanceof Error ? error.message : 'Unable to complete content scan.';
    res.status(500).json({ error: message });
  }
});

const qrScanSchema = z.object({
  payload: z.string().trim().min(1).max(4096),
  language: z.enum(['en', 'hi', 'gu']).default('en'),
  workspaceId: z.number().int().positive().nullable().optional(),
});

app.post('/api/scans/qr', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = qrScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'QR payload is missing or invalid.' });
    return;
  }

  try {
    const quota = await enforceQuota(req.dbUser!.id);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Monthly scan limit reached (${quota.used}/${quota.limit}). View plans to increase your allowance.`,
      });
      return;
    }

    let workspaceId: number | null = null;
    if (parsed.data.workspaceId) {
      const access = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, parsed.data.workspaceId);
      if (access) workspaceId = parsed.data.workspaceId;
    }

    const rawPayload = parsed.data.payload.trim();
    const isUrl = /^https?:\/\//i.test(rawPayload);
    const upiInfo = parseUpiUri(rawPayload);

    let urlInspection = null;
    const sourcesChecked: ExternalSourceCheck[] = [];
    const evidenceSignals: Array<{ name: string; status: string; detail: string }> = [];

    if (isUrl) {
      urlInspection = await safelyInspectUrl(rawPayload);
      evidenceSignals.push(...urlInspection.heuristics.map((h) => ({ name: h.name, status: h.status, detail: h.detail })));
      if (!urlInspection.ssrfBlocked) {
        sourcesChecked.push(await checkGoogleSafeBrowsing(urlInspection.normalizedUrl));
      }
    } else if (upiInfo.isUpi) {
      evidenceSignals.push({
        name: 'QR Destination Type',
        status: 'warning',
        detail: `Payment QR targeting UPI handle ${upiInfo.pa || '(missing)'}${upiInfo.pn ? ` (${upiInfo.pn})` : ''}.`,
      });
      for (const w of upiInfo.warnings) {
        evidenceSignals.push({ name: 'Payment Warning', status: 'risk', detail: w });
      }
    } else {
      evidenceSignals.push({
        name: 'QR Destination Type',
        status: 'info',
        detail: 'Plain text or non-HTTP QR payload detected. Never execute unknown commands or install APKs from QR codes.',
      });
    }

    const sanitizedPayload = redactSensitiveTokens(rawPayload);
    const targetHash = sha256(`qr:${sanitizedPayload.toLowerCase()}`);
    const targetLabel = createSafeTargetLabel('qr', upiInfo.isUpi && upiInfo.pa ? `UPI: ${upiInfo.pa}` : sanitizedPayload);

    const analysis = await runStructuredSecurityAnalysis({
      scanType: 'qr',
      language: parsed.data.language as LanguageCode,
      evidencePayload: {
        qrDestinationType: isUrl ? 'url' : upiInfo.isUpi ? 'upi_payment' : 'other_text',
        redactedPayload: sanitizedPayload,
        upiDetails: upiInfo.isUpi ? upiInfo : null,
        urlInspection,
        externalSources: sourcesChecked,
      },
    });

    const saved = await saveScanWithResult({
      userId: req.dbUser!.id,
      workspaceId,
      scanType: 'qr',
      targetLabel,
      targetHash,
      riskScore: analysis.riskScore,
      riskLevel: analysis.riskLevel,
      language: parsed.data.language,
      verdictTitle: analysis.verdictTitle,
      summary: analysis.summary,
      evidenceSignals,
      redFlags: analysis.redFlags,
      recommendations: analysis.recommendations,
      technicalDetails: {
        destinationType: isUrl ? 'URL' : upiInfo.isUpi ? 'UPI Payment' : 'Text',
        safePreview: sanitizedPayload.slice(0, 200),
        upiParsed: upiInfo.isUpi ? upiInfo : undefined,
        urlHostname: urlInspection?.hostname,
        httpStatus: urlInspection?.httpStatus,
        tls: urlInspection?.tls,
      },
      sourcesChecked,
      disclaimer: analysis.disclaimer,
      category: analysis.category,
    });

    res.json(saved);
  } catch (error) {
    console.error('QR scan error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to analyze QR code.' });
  }
});

const fileScanSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  fileSizeBytes: z.number().int().nonnegative().max(2 * 1024 * 1024 * 1024),
  mimeType: z.string().trim().max(150).default('application/octet-stream'),
  sha256Hash: z.string().regex(/^[a-fA-F0-9]{64}$/),
  language: z.enum(['en', 'hi', 'gu']).default('en'),
  workspaceId: z.number().int().positive().nullable().optional(),
});

app.post('/api/scans/file', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = fileScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid file metadata or SHA-256 hash.' });
    return;
  }

  try {
    const quota = await enforceQuota(req.dbUser!.id);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Monthly scan limit reached (${quota.used}/${quota.limit}). View plans to increase your allowance.`,
      });
      return;
    }

    const { fileName, fileSizeBytes, mimeType, sha256Hash } = parsed.data;
    const lowerName = fileName.toLowerCase();
    const parts = lowerName.split('.');
    const ext = parts.length > 1 ? parts[parts.length - 1] : '';
    const hasDoubleExtension = parts.length >= 3 && /\.(pdf|doc|docx|jpg|png|txt|xlsx)\.(exe|apk|bat|cmd|scr|js|vbs|ps1|msi|zip)$/i.test(lowerName);
    const highRiskExts = new Set(['exe', 'apk', 'bat', 'cmd', 'scr', 'vbs', 'ps1', 'msi', 'jar', 'hta', 'lnk', 'iso']);

    const evidenceSignals: Array<{ name: string; status: string; detail: string }> = [
      { name: 'Static Analysis Isolation', status: 'pass', detail: 'File bytes were never uploaded or executed. Only SHA-256 hash and metadata were analyzed.' },
    ];

    if (hasDoubleExtension) {
      evidenceSignals.push({ name: 'Double Extension', status: 'risk', detail: 'Filename disguises an executable behind a document/image extension.' });
    }
    if (highRiskExts.has(ext)) {
      evidenceSignals.push({ name: 'Executable Extension', status: 'warning', detail: `File type (.${ext}) can run code or install apps directly on devices.` });
    }

    const vtCheck = await checkVirusTotalHash(sha256Hash);
    const sourcesChecked: ExternalSourceCheck[] = [vtCheck];

    const analysis = await runStructuredSecurityAnalysis({
      scanType: 'file',
      language: parsed.data.language as LanguageCode,
      evidencePayload: {
        fileName,
        extension: ext,
        fileSizeBytes,
        mimeType,
        sha256Hash,
        hasDoubleExtension,
        isHighRiskExtension: highRiskExts.has(ext),
        virusTotalCheck: vtCheck,
      },
    });

    const saved = await saveScanWithResult({
      userId: req.dbUser!.id,
      workspaceId: parsed.data.workspaceId ?? null,
      scanType: 'file',
      targetLabel: `${fileName.slice(0, 54)} (${sha256Hash.slice(0, 10)}…)`,
      targetHash: sha256Hash.toLowerCase(),
      riskScore: analysis.riskScore,
      riskLevel: analysis.riskLevel,
      language: parsed.data.language,
      verdictTitle: analysis.verdictTitle,
      summary: analysis.summary,
      evidenceSignals,
      redFlags: analysis.redFlags,
      recommendations: analysis.recommendations,
      technicalDetails: {
        fileName,
        fileSizeBytes,
        mimeType,
        sha256Hash,
        extension: ext,
        hasDoubleExtension,
      },
      sourcesChecked,
      disclaimer: analysis.disclaimer,
      category: analysis.category,
    });

    res.json(saved);
  } catch (error) {
    console.error('File scan error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to analyze file hash.' });
  }
});

const deviceScanSchema = z.object({
  language: z.enum(['en', 'hi', 'gu']).default('en'),
  workspaceId: z.number().int().positive().nullable().optional(),
  platform: z.string().trim().min(1).max(80).default('Web Browser'),
  checks: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        group: z.enum(['security', 'permissions', 'environment']),
        status: z.enum(['pass', 'warning', 'risk', 'info']),
        detail: z.string().trim().max(400),
      }),
    )
    .max(40)
    .default([]),
  filesSummary: z
    .object({
      totalScanned: z.number().int().nonnegative().max(500).default(0),
      riskCount: z.number().int().nonnegative().max(500).default(0),
      warningCount: z.number().int().nonnegative().max(500).default(0),
      doubleExtensionCount: z.number().int().nonnegative().max(500).default(0),
      executableCount: z.number().int().nonnegative().max(500).default(0),
      suspiciousNameCount: z.number().int().nonnegative().max(500).default(0),
      flaggedSamples: z
        .array(
          z.object({
            name: z.string().trim().max(120),
            sha256Prefix: z.string().trim().max(24).default(''),
            flags: z.array(z.string().trim().max(120)).max(6).default([]),
          }),
        )
        .max(15)
        .default([]),
    })
    .default({
      totalScanned: 0,
      riskCount: 0,
      warningCount: 0,
      doubleExtensionCount: 0,
      executableCount: 0,
      suspiciousNameCount: 0,
      flaggedSamples: [],
    }),
});

app.post('/api/scans/device', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = deviceScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid device audit payload.' });
    return;
  }

  try {
    const quota = await enforceQuota(req.dbUser!.id);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Monthly scan limit reached (${quota.used}/${quota.limit}). View plans to increase your allowance.`,
      });
      return;
    }

    let workspaceId: number | null = null;
    if (parsed.data.workspaceId) {
      const access = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, parsed.data.workspaceId);
      if (access) workspaceId = parsed.data.workspaceId;
    }

    const { platform, checks, filesSummary, language } = parsed.data;
    const browserRisks = checks.filter((c) => c.status === 'risk').length;
    const browserWarnings = checks.filter((c) => c.status === 'warning').length;

    // Deterministic server-side risk score strictly from real observed checks & file flags
    let score = 8;
    score += browserRisks * 22;
    score += browserWarnings * 8;
    score += filesSummary.doubleExtensionCount * 28;
    score += Math.min(24, filesSummary.executableCount * 8);
    score += Math.min(20, filesSummary.suspiciousNameCount * 10);
    score = Math.max(0, Math.min(100, Math.round(score)));

    const riskLevel =
      score >= 80
        ? 'critical'
        : score >= 60
          ? 'high'
          : score >= 35
            ? 'moderate'
            : checks.length > 0 || filesSummary.totalScanned > 0
              ? 'low'
              : 'insufficient_evidence';

    const evidenceSignals: Array<{ name: string; status: string; detail: string }> = [
      {
        name: 'Browser Sandbox Scope',
        status: 'info',
        detail:
          'This audit checks browser security posture, permissions, and user-selected file hashes locally. It cannot scan OS kernel files or hidden installed apps.',
      },
      ...checks.map((c) => ({ name: c.name, status: c.status, detail: c.detail })),
    ];

    if (filesSummary.totalScanned > 0) {
      evidenceSignals.push({
        name: 'Local Folder Hash Audit',
        status: filesSummary.riskCount > 0 ? 'risk' : filesSummary.warningCount > 0 ? 'warning' : 'pass',
        detail: `Hashed ${filesSummary.totalScanned} local file(s) with zero upload (${filesSummary.riskCount} high-risk, ${filesSummary.warningCount} warning).`,
      });
    }

    const fallbackRedFlags: string[] = [];
    for (const c of checks) {
      if (c.status === 'risk' || c.status === 'warning') {
        fallbackRedFlags.push(`${c.name}: ${c.detail}`);
      }
    }
    for (const sample of filesSummary.flaggedSamples) {
      fallbackRedFlags.push(`${sample.name}: ${sample.flags.join(', ')}`);
    }

    const fallbackRecommendations = [
      'Run your built-in OS malware scanner (Google Play Protect on Android, Microsoft Defender on Windows, or XProtect/updates on macOS/iOS) for full system coverage.',
      'Revoke unnecessary browser permissions (Camera, Microphone, Location, Clipboard) for untrusted websites.',
      'Avoid opening executables, APKs, or double-extension files from WhatsApp, SMS, or unknown email senders.',
      'Keep your browser, operating system, and device screen lock / 2FA enabled.',
    ];

    let verdictTitle =
      riskLevel === 'critical'
        ? 'Critical Device Hygiene Risks Found'
        : riskLevel === 'high'
          ? 'High-Risk Device or File Signals'
          : riskLevel === 'moderate'
            ? 'Device Posture Needs Attention'
            : 'Low Observed Browser & File Risk';
    let summary = `Completed a browser-sandboxed security audit on ${platform}: ${checks.length} environment/permission check(s) (${browserRisks} risk, ${browserWarnings} warning) and ${filesSummary.totalScanned} local file(s) hashed privately with SHA-256 (${filesSummary.riskCount} flagged high-risk).`;
    let redFlags = fallbackRedFlags.slice(0, 12);
    let recommendations = fallbackRecommendations;
    let disclaimer =
      'Web browsers cannot inspect hidden OS files, background processes, or installed apps directly. Run your native OS security scanner for full-device malware detection.';

    try {
      const analysis = await runStructuredSecurityAnalysis({
        scanType: 'device',
        language: language as LanguageCode,
        timeoutMs: 8000,
        evidencePayload: {
          platform,
          browserRisks,
          browserWarnings,
          totalChecks: checks.length,
          flaggedChecks: checks.filter((c) => c.status === 'risk' || c.status === 'warning'),
          filesSummary,
          computedScore: score,
        },
      });
      verdictTitle = analysis.verdictTitle;
      summary = analysis.summary;
      if (analysis.redFlags.length > 0) redFlags = analysis.redFlags;
      if (analysis.recommendations.length > 0) recommendations = analysis.recommendations;
      if (analysis.disclaimer) disclaimer = analysis.disclaimer;
    } catch (aiErr) {
      console.error('Device audit optional AI summary failed (using deterministic fallback):', aiErr);
    }

    const targetLabel = `${platform} · ${checks.length} checks, ${filesSummary.totalScanned} file(s)`;
    const targetHash = sha256(`device:${platform}:${checks.length}:${filesSummary.totalScanned}:${Date.now()}`);

    const saved = await saveScanWithResult({
      userId: req.dbUser!.id,
      workspaceId,
      scanType: 'device',
      targetLabel: targetLabel.slice(0, 80),
      targetHash,
      riskScore: score,
      riskLevel,
      language,
      verdictTitle,
      summary,
      evidenceSignals,
      redFlags,
      recommendations,
      technicalDetails: {
        platform,
        checksCount: checks.length,
        browserRisks,
        browserWarnings,
        filesSummary,
        scope: 'browser_sandbox_plus_local_file_hashes',
      },
      sourcesChecked: [
        {
          provider: 'Browser Security & Permissions API',
          status: browserRisks > 0 ? 'checked_flagged' : 'checked_clean',
          note: `Inspected ${checks.length} live browser posture and permission signal(s).`,
        },
        {
          provider: 'Client-Side SHA-256 Static Analyzer',
          status: filesSummary.riskCount > 0 ? 'checked_flagged' : 'checked_clean',
          note:
            filesSummary.totalScanned > 0
              ? `Hashed ${filesSummary.totalScanned} selected file(s) locally without uploading file contents.`
              : 'No local files selected for this audit.',
        },
        {
          provider: 'OS Kernel / Installed Apps Scanner',
          status: 'not_configured',
          note: 'Web browsers are sandboxed and cannot scan OS system files or installed apps directly.',
        },
      ],
      disclaimer,
      category: 'Device Security Audit',
    });

    res.json(saved);
  } catch (error) {
    console.error('Device scan error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to save device security audit.' });
  }
});

// ---------- SCAN HISTORY & DETAILS ----------
app.get('/api/scans', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const typeFilter = typeof req.query['type'] === 'string' ? req.query['type'].trim() : '';
    const levelFilter = typeof req.query['riskLevel'] === 'string' ? req.query['riskLevel'].trim() : '';

    const conditions = [eq(scans.userId, req.dbUser!.id)];
    if (typeFilter && typeFilter !== 'all') conditions.push(eq(scans.scanType, typeFilter));
    if (levelFilter && levelFilter !== 'all') conditions.push(eq(scans.riskLevel, levelFilter));

    const rows = await db
      .select({
        id: scans.id,
        scanType: scans.scanType,
        targetLabel: scans.targetLabel,
        targetHash: scans.targetHash,
        riskScore: scans.riskScore,
        riskLevel: scans.riskLevel,
        language: scans.language,
        createdAt: scans.createdAt,
        verdictTitle: scanResults.verdictTitle,
        summary: scanResults.summary,
      })
      .from(scans)
      .leftJoin(scanResults, eq(scanResults.scanId, scans.id))
      .where(and(...conditions))
      .orderBy(desc(scans.createdAt))
      .limit(100);

    res.json({ scans: rows });
  } catch (error) {
    console.error('GET /api/scans failed:', error);
    res.status(500).json({ error: 'Failed to load scan history.' });
  }
});

app.get('/api/scans/:id', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const scanId = Number(req.params['id']);
  if (!Number.isInteger(scanId) || scanId <= 0) {
    res.status(400).json({ error: 'Invalid scan ID.' });
    return;
  }
  try {
    const [scan] = await db
      .select()
      .from(scans)
      .where(and(eq(scans.id, scanId), eq(scans.userId, req.dbUser!.id)))
      .limit(1);
    if (!scan) {
      res.status(404).json({ error: 'Scan record not found.' });
      return;
    }
    const [result] = await db.select().from(scanResults).where(eq(scanResults.scanId, scan.id)).limit(1);
    res.json({ scan, result });
  } catch (error) {
    console.error('GET /api/scans/:id failed:', error);
    res.status(500).json({ error: 'Failed to load scan details.' });
  }
});

app.delete('/api/scans/:id', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const scanId = Number(req.params['id']);
  if (!Number.isInteger(scanId) || scanId <= 0) {
    res.status(400).json({ error: 'Invalid scan ID.' });
    return;
  }
  try {
    const deleted = await db
      .delete(scans)
      .where(and(eq(scans.id, scanId), eq(scans.userId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) {
      res.status(404).json({ error: 'Scan record not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('DELETE /api/scans/:id failed:', error);
    res.status(500).json({ error: 'Failed to delete scan.' });
  }
});

// ---------- REPORTS ----------
app.get('/api/reports', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(securityReports)
      .where(eq(securityReports.userId, req.dbUser!.id))
      .orderBy(desc(securityReports.createdAt))
      .limit(50);
    res.json({ reports: rows });
  } catch (error) {
    console.error('GET /api/reports failed:', error);
    res.status(500).json({ error: 'Failed to load reports.' });
  }
});

const saveReportSchema = z.object({
  scanId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  reportType: z.enum(['scan_pdf', 'monthly_summary', 'workspace_audit']).default('scan_pdf'),
  summary: z.string().trim().min(2).max(1000),
});

app.post('/api/reports', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const parsed = saveReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid report fields.' });
    return;
  }
  try {
    const [report] = await db
      .insert(securityReports)
      .values({
        userId: req.dbUser!.id,
        scanId: parsed.data.scanId ?? null,
        title: parsed.data.title,
        reportType: parsed.data.reportType,
        summary: parsed.data.summary,
      })
      .returning();

    await logAuditEvent({
      userId: req.dbUser!.id,
      action: 'report.generated',
      resourceType: 'security_report',
      resourceId: String(report.id),
    });

    res.json({ report });
  } catch (error) {
    console.error('POST /api/reports failed:', error);
    res.status(500).json({ error: 'Failed to record security report.' });
  }
});

// ---------- AI SECURITY ASSISTANT ----------
const chatSchema = z.object({
  language: z.enum(['en', 'hi', 'gu']).default('en'),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(3500),
      }),
    )
    .min(1)
    .max(16),
});

app.post('/api/assistant/chat', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a message for the security assistant.' });
    return;
  }
  try {
    const reply = await runAssistantChat({
      language: parsed.data.language as LanguageCode,
      messages: parsed.data.messages.map((m) => ({
        role: m.role,
        content: redactSensitiveTokens(m.content),
      })),
    });
    res.json({ reply });
  } catch (error) {
    console.error('Assistant chat error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to reach AI Security Assistant.',
    });
  }
});

// ---------- TRAINING PROGRESS ----------
app.post('/api/training/complete', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const moduleId = typeof req.body?.moduleId === 'string' ? req.body.moduleId.trim() : '';
  const validModule = TRAINING_MODULES.find((m) => m.id === moduleId);
  if (!validModule) {
    res.status(400).json({ error: 'Invalid training module.' });
    return;
  }
  try {
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, req.dbUser!.id)).limit(1);
    const current = Array.isArray(profile?.trainingCompletedIds) ? profile.trainingCompletedIds : [];
    const next = Array.from(new Set([...current, moduleId]));
    const [updated] = await db
      .update(profiles)
      .set({ trainingCompletedIds: next, updatedAt: new Date() })
      .where(eq(profiles.userId, req.dbUser!.id))
      .returning();
    res.json({ profile: updated });
  } catch (error) {
    console.error('Training completion failed:', error);
    res.status(500).json({ error: 'Failed to save training progress.' });
  }
});

// ---------- BUSINESS WORKSPACES, TEAM & API KEYS ----------
const workspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  workspaceType: z.enum(['business', 'enterprise']).default('business'),
  industry: z.string().trim().max(80).default(''),
});

app.post('/api/workspaces', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const parsed = workspaceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid workspace name.' });
    return;
  }
  try {
    const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Date.now().toString(36)}`;
    const [ws] = await db
      .insert(workspaces)
      .values({
        name: parsed.data.name,
        slug,
        workspaceType: parsed.data.workspaceType,
        industry: parsed.data.industry,
        ownerUserId: req.dbUser!.id,
      })
      .returning();

    await db.insert(workspaceMembers).values({
      workspaceId: ws.id,
      userId: req.dbUser!.id,
      invitedEmail: req.dbUser!.email,
      role: 'owner',
      status: 'active',
    });

    await logAuditEvent({
      userId: req.dbUser!.id,
      workspaceId: ws.id,
      action: 'workspace.created',
      resourceType: 'workspace',
      resourceId: String(ws.id),
      metadata: { name: ws.name },
    });

    res.json({ workspace: ws });
  } catch (error) {
    console.error('Create workspace failed:', error);
    res.status(500).json({ error: 'Failed to create workspace.' });
  }
});

app.get('/api/workspaces/:id/details', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const wsId = Number(req.params['id']);
  if (!Number.isInteger(wsId) || wsId <= 0) {
    res.status(400).json({ error: 'Invalid workspace ID.' });
    return;
  }
  try {
    const role = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, wsId);
    if (!role) {
      res.status(403).json({ error: 'You do not have access to this workspace.' });
      return;
    }

    const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, wsId)).limit(1);
    const members = await db
      .select()
      .from(workspaceMembers)
      .where(eq(workspaceMembers.workspaceId, wsId))
      .orderBy(desc(workspaceMembers.createdAt));

    const keys = await db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        status: apiKeys.status,
        requestCount: apiKeys.requestCount,
        lastUsedAt: apiKeys.lastUsedAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.workspaceId, wsId))
      .orderBy(desc(apiKeys.createdAt));

    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.workspaceId, wsId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(40);

    const wsScans = await db
      .select()
      .from(scans)
      .where(eq(scans.workspaceId, wsId))
      .orderBy(desc(scans.createdAt))
      .limit(30);

    res.json({ workspace: ws, role, members, apiKeys: keys, auditLogs: logs, scans: wsScans });
  } catch (error) {
    console.error('GET workspace details failed:', error);
    res.status(500).json({ error: 'Failed to load workspace details.' });
  }
});

const inviteMemberSchema = z.object({
  email: z.string().email(),
  role: z.enum(['admin', 'analyst', 'viewer']).default('analyst'),
});

app.post('/api/workspaces/:id/members', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const wsId = Number(req.params['id']);
  const parsed = inviteMemberSchema.safeParse(req.body);
  if (!Number.isInteger(wsId) || wsId <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Valid workspace ID and email address are required.' });
    return;
  }
  try {
    const role = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, wsId);
    if (role !== 'owner' && role !== 'admin') {
      res.status(403).json({ error: 'Only workspace owners or admins can invite members.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const [existingUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);

    const [member] = await db
      .insert(workspaceMembers)
      .values({
        workspaceId: wsId,
        userId: existingUser?.id ?? null,
        invitedEmail: email,
        role: parsed.data.role,
        status: existingUser ? 'active' : 'invited',
      })
      .onConflictDoUpdate({
        target: [workspaceMembers.workspaceId, workspaceMembers.invitedEmail],
        set: { role: parsed.data.role, status: existingUser ? 'active' : 'invited' },
      })
      .returning();

    await logAuditEvent({
      userId: req.dbUser!.id,
      workspaceId: wsId,
      action: 'member.invited',
      resourceType: 'workspace_member',
      resourceId: String(member.id),
      metadata: { invitedEmail: email, role: parsed.data.role },
    });

    res.json({ member });
  } catch (error) {
    console.error('Invite member failed:', error);
    res.status(500).json({ error: 'Failed to invite team member.' });
  }
});

const createApiKeySchema = z.object({
  name: z.string().trim().min(2).max(80),
});

app.post('/api/workspaces/:id/api-keys', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const wsId = Number(req.params['id']);
  const parsed = createApiKeySchema.safeParse(req.body);
  if (!Number.isInteger(wsId) || wsId <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Valid workspace ID and key name required.' });
    return;
  }
  try {
    const role = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, wsId);
    if (role !== 'owner' && role !== 'admin') {
      res.status(403).json({ error: 'Only workspace owners or admins can create API keys.' });
      return;
    }

    const { rawKey, prefix, hash } = generateApiKeyPair();
    const [record] = await db
      .insert(apiKeys)
      .values({
        workspaceId: wsId,
        createdByUserId: req.dbUser!.id,
        name: parsed.data.name,
        keyPrefix: prefix,
        keyHash: hash,
      })
      .returning({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        status: apiKeys.status,
        createdAt: apiKeys.createdAt,
      });

    await logAuditEvent({
      userId: req.dbUser!.id,
      workspaceId: wsId,
      action: 'api_key.created',
      resourceType: 'api_key',
      resourceId: String(record.id),
      metadata: { name: record.name, prefix },
    });

    // Return plaintext key only once at creation time
    res.json({ apiKey: record, rawKey });
  } catch (error) {
    console.error('Create API key failed:', error);
    res.status(500).json({ error: 'Failed to create API key.' });
  }
});

app.delete('/api/workspaces/:id/api-keys/:keyId', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const wsId = Number(req.params['id']);
  const keyId = Number(req.params['keyId']);
  if (!Number.isInteger(wsId) || !Number.isInteger(keyId)) {
    res.status(400).json({ error: 'Invalid ID.' });
    return;
  }
  try {
    const role = await verifyWorkspaceAccess(req.dbUser!.id, req.dbUser!.email, wsId);
    if (role !== 'owner' && role !== 'admin') {
      res.status(403).json({ error: 'Only workspace owners or admins can revoke API keys.' });
      return;
    }
    await db
      .update(apiKeys)
      .set({ status: 'revoked' })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.workspaceId, wsId)));

    await logAuditEvent({
      userId: req.dbUser!.id,
      workspaceId: wsId,
      action: 'api_key.revoked',
      resourceType: 'api_key',
      resourceId: String(keyId),
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Revoke API key failed:', error);
    res.status(500).json({ error: 'Failed to revoke API key.' });
  }
});

// ---------- SUPPORT TICKETS & COMMUNITY FRAUD REPORTING ----------
app.get('/api/tickets', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.userId, req.dbUser!.id))
      .orderBy(desc(supportTickets.createdAt))
      .limit(50);
    res.json({ tickets: rows });
  } catch (error) {
    console.error('GET /api/tickets failed:', error);
    res.status(500).json({ error: 'Failed to load support tickets.' });
  }
});

const ticketSchema = z.object({
  subject: z.string().trim().min(3).max(150),
  category: z.enum(['general', 'fraud_report', 'billing', 'enterprise', 'technical']).default('general'),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  description: z.string().trim().min(10).max(2500),
});

app.post('/api/tickets', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const parsed = ticketSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete the subject and description (at least 10 characters).' });
    return;
  }
  try {
    const [ticket] = await db
      .insert(supportTickets)
      .values({
        userId: req.dbUser!.id,
        subject: parsed.data.subject,
        category: parsed.data.category,
        priority: parsed.data.priority,
        description: redactSensitiveTokens(parsed.data.description),
      })
      .returning();
    res.json({ ticket });
  } catch (error) {
    console.error('POST /api/tickets failed:', error);
    res.status(500).json({ error: 'Failed to submit support ticket.' });
  }
});

const reportThreatIntelSchema = z.object({
  indicatorType: z.enum(['url', 'phone', 'upi', 'email', 'sms']),
  indicatorValue: z.string().trim().min(3).max(500),
  threatCategory: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(500).default(''),
});

app.post('/api/threat-intel/report', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const parsed = reportThreatIntelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide valid indicator details.' });
    return;
  }
  try {
    const cleanVal = redactSensitiveTokens(parsed.data.indicatorValue);
    const hash = sha256(`${parsed.data.indicatorType}:${cleanVal.toLowerCase()}`);
    const displayMask = createSafeTargetLabel(parsed.data.indicatorType, cleanVal);

    const [entry] = await db
      .insert(threatIntelligence)
      .values({
        indicatorType: parsed.data.indicatorType,
        indicatorValueHash: hash,
        displayMask,
        threatCategory: parsed.data.threatCategory,
        source: 'zentrix_community_report',
        confidence: 55,
        reportCount: 1,
        verified: false,
        notes: redactSensitiveTokens(parsed.data.notes),
      })
      .onConflictDoUpdate({
        target: [threatIntelligence.indicatorType, threatIntelligence.indicatorValueHash],
        set: {
          reportCount: sql`${threatIntelligence.reportCount} + 1`,
          lastSeenAt: new Date(),
        },
      })
      .returning();

    res.json({ entry });
  } catch (error) {
    console.error('Threat intel report failed:', error);
    res.status(500).json({ error: 'Failed to submit fraud indicator.' });
  }
});

// ---------- BILLING CHECKOUT GATE (NO UNVERIFIED ACTIVATION) ----------
app.post('/api/billing/checkout-intent', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  const planCode = typeof req.body?.planCode === 'string' ? req.body.planCode : '';
  const provider = req.body?.provider === 'stripe' ? 'stripe' : 'razorpay';
  const plan = PLAN_CATALOG.find((p) => p.code === planCode);
  if (!plan || plan.code === 'FREE') {
    res.status(400).json({ error: 'Please select a valid paid plan.' });
    return;
  }
  const availability = getIntegrationAvailability();
  const isConfigured = provider === 'razorpay' ? availability.razorpay : availability.stripe;
  if (!isConfigured) {
    res.status(503).json({
      error:
        provider === 'razorpay'
          ? 'Razorpay checkout is not yet configured on this server. Paid features remain locked until server-side payment verification is completed.'
          : 'Stripe checkout is not yet configured on this server. Paid features remain locked until server-side payment verification is completed.',
      configured: false,
    });
    return;
  }
  // When payment keys are added, server-side order creation & webhook signature verification go here
  res.status(501).json({
    error: 'Payment gateway webhook verification handler must be connected with live merchant credentials before activating paid plans.',
    configured: true,
  });
});

// ---------- SUPER ADMIN ROUTES ----------
app.get('/api/admin/overview', requireAuth, attachDbUser, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const overview = await getAdminOverview();
    res.json({ ...overview, integrations: getIntegrationAvailability() });
  } catch (error) {
    console.error('GET /api/admin/overview failed:', error);
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

const adminTicketUpdateSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
  adminResponse: z.string().trim().max(1000).default(''),
});

app.patch('/api/admin/tickets/:id', requireAuth, attachDbUser, requireAdmin, async (req: AuthRequest, res) => {
  const ticketId = Number(req.params['id']);
  const parsed = adminTicketUpdateSchema.safeParse(req.body);
  if (!Number.isInteger(ticketId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid ticket update request.' });
    return;
  }
  try {
    const [ticket] = await db
      .update(supportTickets)
      .set({
        status: parsed.data.status,
        adminResponse: parsed.data.adminResponse,
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, ticketId))
      .returning();
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    await logAuditEvent({
      userId: req.dbUser!.id,
      action: 'admin.ticket_updated',
      resourceType: 'support_ticket',
      resourceId: String(ticket.id),
      metadata: { status: ticket.status },
    });
    res.json({ ticket });
  } catch (error) {
    console.error('Admin ticket update failed:', error);
    res.status(500).json({ error: 'Failed to update ticket.' });
  }
});

app.patch('/api/admin/users/:id/status', requireAuth, attachDbUser, requireAdmin, async (req: AuthRequest, res) => {
  const targetUserId = Number(req.params['id']);
  const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  if (targetUserId === req.dbUser!.id && status === 'suspended') {
    res.status(400).json({ error: 'You cannot suspend your own administrator account.' });
    return;
  }
  try {
    const [updated] = await db
      .update(users)
      .set({ status, updatedAt: new Date() })
      .where(eq(users.id, targetUserId))
      .returning({ id: users.id, email: users.email, role: users.role, status: users.status });
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await logAuditEvent({
      userId: req.dbUser!.id,
      action: 'admin.user_status_changed',
      resourceType: 'user',
      resourceId: String(targetUserId),
      metadata: { status },
    });
    res.json({ user: updated });
  } catch (error) {
    console.error('Admin user status update failed:', error);
    res.status(500).json({ error: 'Failed to update user status.' });
  }
});

app.patch('/api/admin/threat-intel/:id/verify', requireAuth, attachDbUser, requireAdmin, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid indicator ID.' });
    return;
  }
  try {
    const [updated] = await db
      .update(threatIntelligence)
      .set({ verified: true, confidence: 90 })
      .where(eq(threatIntelligence.id, id))
      .returning();
    res.json({ entry: updated });
  } catch (error) {
    console.error('Admin verify threat intel failed:', error);
    res.status(500).json({ error: 'Failed to verify indicator.' });
  }
});

// ---------- SPAM CALLER IDENTITY MANIFEST (TRUECALLER-STYLE) ----------
app.get('/api/callers', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const filter = typeof req.query['filter'] === 'string' ? req.query['filter'].trim() : 'all';
    const search = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';

    const rows = await db
      .select({
        id: callerIdentities.id,
        maskedNumber: callerIdentities.maskedNumber,
        last4: callerIdentities.last4,
        countryCode: callerIdentities.countryCode,
        displayName: callerIdentities.displayName,
        category: callerIdentities.category,
        spamScore: callerIdentities.spamScore,
        spamVotes: callerIdentities.spamVotes,
        safeVotes: callerIdentities.safeVotes,
        totalReports: callerIdentities.totalReports,
        verified: callerIdentities.verified,
        carrierHint: callerIdentities.carrierHint,
        lastReportedAt: callerIdentities.lastReportedAt,
      })
      .from(callerIdentities)
      .orderBy(desc(callerIdentities.lastReportedAt))
      .limit(100);

    const filtered = rows.filter((row) => {
      if (filter === 'high_risk' && row.spamScore < 60) return false;
      if (filter === 'scam' && !['bank_kyc_scam', 'courier_scam', 'loan_harassment', 'job_scam'].includes(row.category)) {
        return false;
      }
      if (filter === 'telemarketer' && !['telemarketer', 'robocall'].includes(row.category)) return false;
      if (filter === 'verified' && !row.verified) return false;

      if (search) {
        return (
          row.displayName.toLowerCase().includes(search) ||
          row.maskedNumber.toLowerCase().includes(search) ||
          row.last4.includes(search) ||
          row.category.toLowerCase().includes(search) ||
          row.carrierHint.toLowerCase().includes(search)
        );
      }
      return true;
    });

    const stats = {
      totalEntries: rows.length,
      highRiskCount: rows.filter((r) => r.spamScore >= 60).length,
      verifiedCount: rows.filter((r) => r.verified).length,
      totalReports: rows.reduce((sum, r) => sum + r.totalReports, 0),
    };

    res.json({
      callers: filtered,
      stats,
      telecomIntegrationConfigured: false,
    });
  } catch (error) {
    console.error('GET /api/callers failed:', error);
    res.status(500).json({ error: 'Failed to load caller identity manifest.' });
  }
});

// Export real hashed spam blocklist for Android CallScreeningService / iOS CallKit companion sync
app.get('/api/callers/blocklist', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const rawMin = Number(req.query['minScore']);
    const minScore = Number.isFinite(rawMin) ? Math.max(0, Math.min(100, Math.round(rawMin))) : 60;
    const format = req.query['format'] === 'csv' ? 'csv' : 'json';

    const rows = await db
      .select({
        phoneHash: callerIdentities.phoneHash,
        maskedNumber: callerIdentities.maskedNumber,
        countryCode: callerIdentities.countryCode,
        displayName: callerIdentities.displayName,
        category: callerIdentities.category,
        spamScore: callerIdentities.spamScore,
        spamVotes: callerIdentities.spamVotes,
        safeVotes: callerIdentities.safeVotes,
        verified: callerIdentities.verified,
        lastReportedAt: callerIdentities.lastReportedAt,
      })
      .from(callerIdentities)
      .orderBy(desc(callerIdentities.spamScore), desc(callerIdentities.lastReportedAt))
      .limit(500);

    const blocked = rows.filter((r) => !r.verified && r.spamScore >= minScore);

    if (format === 'csv') {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = 'phone_hash,masked_number,country_code,display_name,category,spam_score,spam_votes,safe_votes,last_reported_at';
      const lines = blocked.map((r) =>
        [
          r.phoneHash,
          r.maskedNumber,
          r.countryCode,
          r.displayName,
          r.category,
          r.spamScore,
          r.spamVotes,
          r.safeVotes,
          r.lastReportedAt ? new Date(r.lastReportedAt).toISOString() : '',
        ]
          .map(esc)
          .join(','),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="zentrix-spam-blocklist.csv"');
      res.send([header, ...lines].join('\n'));
      return;
    }

    res.setHeader('Content-Disposition', 'attachment; filename="zentrix-spam-blocklist.json"');
    res.json({
      schemaVersion: '1.0',
      publisher: 'Zentrix Digital Solutions',
      product: 'Zentrix Cyber Shield AI',
      generatedAt: new Date().toISOString(),
      minScore,
      privacyNote: 'Raw phone numbers are never stored or exported. Matching uses SHA-256 E.164 hashes (caller:+CCXXXXXXXXXX).',
      totalEntries: blocked.length,
      entries: blocked,
    });
  } catch (error) {
    console.error('GET /api/callers/blocklist failed:', error);
    res.status(500).json({ error: 'Failed to export spam caller blocklist.' });
  }
});

const callerLookupSchema = z.object({
  phoneNumber: z.string().trim().min(5).max(32),
  countryCode: z.enum(['IN', 'US', 'UK', 'INTL']).default('IN'),
  language: z.enum(['en', 'hi', 'gu']).default('en'),
  includeAiInsight: z.boolean().default(false),
});

app.post('/api/callers/lookup', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = callerLookupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid phone number.' });
    return;
  }

  try {
    const info = normalizeAndAnalyzePhone(parsed.data.phoneNumber, parsed.data.countryCode);

    const [existing] = await db
      .select()
      .from(callerIdentities)
      .where(eq(callerIdentities.phoneHash, info.phoneHash))
      .limit(1);

    let myVote: { verdict: string; category: string; suggestedName: string; note: string } | null = null;
    let recentNotes: Array<{ category: string; verdict: string; note: string; createdAt: Date }> = [];

    if (existing) {
      const [voteRow] = await db
        .select({
          verdict: callerReports.verdict,
          category: callerReports.category,
          suggestedName: callerReports.suggestedName,
          note: callerReports.note,
        })
        .from(callerReports)
        .where(and(eq(callerReports.callerId, existing.id), eq(callerReports.userId, req.dbUser!.id)))
        .limit(1);
      myVote = voteRow ?? null;

      recentNotes = await db
        .select({
          category: callerReports.category,
          verdict: callerReports.verdict,
          note: callerReports.note,
          createdAt: callerReports.createdAt,
        })
        .from(callerReports)
        .where(eq(callerReports.callerId, existing.id))
        .orderBy(desc(callerReports.updatedAt))
        .limit(5);
    }

    const spamScore = existing
      ? computeCallerSpamScore({
          spamVotes: existing.spamVotes,
          safeVotes: existing.safeVotes,
          verified: existing.verified,
          prefixRiskBaseline: info.prefixRiskBaseline,
        })
      : info.prefixRiskBaseline;

    let aiInsight: { verdictTitle: string; summary: string; recommendations: string[] } | null = null;
    let aiInsightNotice: string | null = null;
    if (parsed.data.includeAiInsight) {
      try {
        const analysis = await runStructuredSecurityAnalysis({
          scanType: 'phone',
          language: parsed.data.language as LanguageCode,
          timeoutMs: 10000,
          evidencePayload: {
            maskedNumber: info.maskedNumber,
            countryCode: info.countryCode,
            carrierHint: info.carrierHint,
            prefixSignals: info.prefixSignals,
            communityRecordFound: Boolean(existing),
            displayName: existing?.displayName ?? 'Unknown Caller',
            category: existing?.category ?? 'unknown',
            spamScore,
            spamVotes: existing?.spamVotes ?? 0,
            safeVotes: existing?.safeVotes ?? 0,
            verified: existing?.verified ?? false,
            noteSamples: recentNotes.filter((n) => n.note).map((n) => n.note),
          },
        });
        aiInsight = {
          verdictTitle: analysis.verdictTitle,
          summary: analysis.summary,
          recommendations: analysis.recommendations,
        };
      } catch (aiErr) {
        console.error('Optional caller AI insight failed:', aiErr);
        aiInsightNotice = aiErr instanceof Error
          ? aiErr.message
          : 'Live AI safety insight is temporarily unavailable. Showing instant Caller ID manifest results.';
      }
    }

    // Optional server-side external carrier lookup via PHONE_LOOKUP_API_KEY (never exposed to browser)
    const externalPhoneKey = (process.env['PHONE_LOOKUP_API_KEY'] || '').trim();
    let externalCarrierInfo: { carrier?: string; location?: string; lineType?: string; valid?: boolean } | null = null;
    let externalSourceStatus: 'checked_clean' | 'not_configured' | 'error' = 'not_configured';
    let externalSourceNote =
      'PHONE_LOOKUP_API_KEY is not configured on this server. Using numbering-series heuristics and community reports.';

    if (externalPhoneKey) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const lookupUrl = `https://apilayer.net/api/validate?access_key=${encodeURIComponent(
          externalPhoneKey,
        )}&number=${encodeURIComponent(info.normalizedE164.replace(/^\+/, ''))}`;
        const extResp = await fetch(lookupUrl, { signal: controller.signal });
        if (extResp.ok) {
          const extJson = (await extResp.json()) as {
            valid?: boolean;
            carrier?: string;
            location?: string;
            line_type?: string;
          };
          externalCarrierInfo = {
            valid: extJson.valid,
            carrier: extJson.carrier || undefined,
            location: extJson.location || undefined,
            lineType: extJson.line_type || undefined,
          };
          externalSourceStatus = 'checked_clean';
          externalSourceNote = extJson.carrier
            ? `Carrier API returned ${extJson.carrier}${extJson.location ? ` (${extJson.location})` : ''}.`
            : 'Carrier API responded without a registered entity name.';
        } else {
          externalSourceStatus = 'error';
          externalSourceNote = `Carrier lookup provider returned HTTP ${extResp.status}.`;
        }
      } catch {
        externalSourceStatus = 'error';
        externalSourceNote = 'External carrier API timed out; showing community and prefix intelligence.';
      } finally {
        clearTimeout(timer);
      }
    }

    res.json({
      foundInManifest: Boolean(existing),
      caller: {
        id: existing?.id ?? null,
        maskedNumber: info.maskedNumber,
        last4: info.last4,
        countryCode: info.countryCode,
        displayName: existing?.displayName ?? 'Unknown Caller',
        category: existing?.category ?? 'unknown',
        categoryLabel: getCallerLabel(existing?.category ?? 'unknown'),
        spamScore,
        spamVotes: existing?.spamVotes ?? 0,
        safeVotes: existing?.safeVotes ?? 0,
        totalReports: existing?.totalReports ?? 0,
        verified: existing?.verified ?? false,
        carrierHint: externalCarrierInfo?.carrier
          ? `${externalCarrierInfo.carrier}${externalCarrierInfo.location ? ` · ${externalCarrierInfo.location}` : ''}`
          : info.carrierHint,
        lastReportedAt: existing?.lastReportedAt ?? null,
      },
      externalCarrierInfo,
      prefixSignals: info.prefixSignals,
      myVote,
      recentNotes: recentNotes.filter((n) => Boolean(n.note)),
      aiInsight,
      aiInsightNotice,
      sourcesChecked: [
        {
          provider: 'Zentrix Caller Manifest',
          status: existing ? (spamScore >= 60 ? 'checked_flagged' : 'checked_clean') : 'checked_clean',
          note: existing
            ? `Found ${existing.totalReports} community report(s) for this number hash.`
            : 'No community reports yet for this number hash.',
        },
        {
          provider: 'External Carrier Lookup (PHONE_LOOKUP_API_KEY)',
          status: externalSourceStatus,
          note: externalSourceNote,
        },
      ],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to look up phone number.';
    res.status(message.includes('valid phone number') ? 400 : 500).json({ error: message });
  }
});

const callerReportSchema = z.object({
  phoneNumber: z.string().trim().min(5).max(32),
  countryCode: z.enum(['IN', 'US', 'UK', 'INTL']).default('IN'),
  suggestedName: z.string().trim().min(2).max(80),
  verdict: z.enum(['spam', 'safe']),
  category: z.enum(CALLER_CATEGORIES),
  note: z.string().trim().max(400).default(''),
});

app.post('/api/callers/report', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = callerReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid phone number, caller name (2+ chars), and verdict.' });
    return;
  }

  try {
    const info = normalizeAndAnalyzePhone(parsed.data.phoneNumber, parsed.data.countryCode);
    const cleanName = redactSensitiveTokens(parsed.data.suggestedName).slice(0, 80);
    const cleanNote = redactSensitiveTokens(parsed.data.note).slice(0, 400);

    // Ensure caller identity row exists
    let [caller] = await db
      .select()
      .from(callerIdentities)
      .where(eq(callerIdentities.phoneHash, info.phoneHash))
      .limit(1);

    if (!caller) {
      const initialSpam = parsed.data.verdict === 'spam' ? 1 : 0;
      const initialSafe = parsed.data.verdict === 'safe' ? 1 : 0;
      const initialScore = computeCallerSpamScore({
        spamVotes: initialSpam,
        safeVotes: initialSafe,
        verified: false,
        prefixRiskBaseline: info.prefixRiskBaseline,
      });

      const [inserted] = await db
        .insert(callerIdentities)
        .values({
          phoneHash: info.phoneHash,
          maskedNumber: info.maskedNumber,
          last4: info.last4,
          countryCode: info.countryCode,
          displayName: cleanName,
          category: parsed.data.category,
          spamScore: initialScore,
          spamVotes: initialSpam,
          safeVotes: initialSafe,
          totalReports: 1,
          verified: false,
          carrierHint: info.carrierHint,
        })
        .returning();
      caller = inserted;

      await db.insert(callerReports).values({
        callerId: caller.id,
        userId: req.dbUser!.id,
        suggestedName: cleanName,
        verdict: parsed.data.verdict,
        category: parsed.data.category,
        note: cleanNote,
      });
    } else {
      // Upsert single vote per user to prevent vote stuffing
      await db
        .insert(callerReports)
        .values({
          callerId: caller.id,
          userId: req.dbUser!.id,
          suggestedName: cleanName,
          verdict: parsed.data.verdict,
          category: parsed.data.category,
          note: cleanNote,
        })
        .onConflictDoUpdate({
          target: [callerReports.callerId, callerReports.userId],
          set: {
            suggestedName: cleanName,
            verdict: parsed.data.verdict,
            category: parsed.data.category,
            note: cleanNote,
            updatedAt: new Date(),
          },
        });

      const allVotes = await db
        .select({
          verdict: callerReports.verdict,
          category: callerReports.category,
          suggestedName: callerReports.suggestedName,
        })
        .from(callerReports)
        .where(eq(callerReports.callerId, caller.id));

      const spamVotes = allVotes.filter((v) => v.verdict === 'spam').length;
      const safeVotes = allVotes.filter((v) => v.verdict === 'safe').length;
      const totalReports = allVotes.length;

      // Majority category among reports
      const catCounts = new Map<string, number>();
      const nameCounts = new Map<string, number>();
      for (const v of allVotes) {
        catCounts.set(v.category, (catCounts.get(v.category) ?? 0) + 1);
        if (v.suggestedName) {
          nameCounts.set(v.suggestedName, (nameCounts.get(v.suggestedName) ?? 0) + 1);
        }
      }
      const topCategory = Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || caller.category;
      const topName = Array.from(nameCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || caller.displayName;

      const updatedScore = computeCallerSpamScore({
        spamVotes,
        safeVotes,
        verified: caller.verified,
        prefixRiskBaseline: info.prefixRiskBaseline,
      });

      const [updatedCaller] = await db
        .update(callerIdentities)
        .set({
          displayName: caller.verified ? caller.displayName : topName,
          category: caller.verified ? caller.category : topCategory,
          spamScore: updatedScore,
          spamVotes,
          safeVotes,
          totalReports,
          lastReportedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(callerIdentities.id, caller.id))
        .returning();
      caller = updatedCaller;
    }

    // Mirror high-risk spam callers into threat_intelligence
    if (caller.spamScore >= 60) {
      await db
        .insert(threatIntelligence)
        .values({
          indicatorType: 'phone',
          indicatorValueHash: caller.phoneHash,
          displayMask: caller.maskedNumber,
          threatCategory: getCallerLabel(caller.category),
          source: 'zentrix_caller_manifest',
          confidence: caller.spamScore,
          reportCount: caller.totalReports,
          verified: caller.verified,
          notes: `Community identified as ${caller.displayName}`,
        })
        .onConflictDoUpdate({
          target: [threatIntelligence.indicatorType, threatIntelligence.indicatorValueHash],
          set: {
            threatCategory: getCallerLabel(caller.category),
            confidence: caller.spamScore,
            reportCount: caller.totalReports,
            lastSeenAt: new Date(),
          },
        });
    }

    await logAuditEvent({
      userId: req.dbUser!.id,
      action: 'caller.reported',
      resourceType: 'caller_identity',
      resourceId: String(caller.id),
      metadata: { verdict: parsed.data.verdict, category: parsed.data.category, spamScore: caller.spamScore },
    });

    res.json({ caller: { ...caller, categoryLabel: getCallerLabel(caller.category) } });
  } catch (error) {
    console.error('Caller report failed:', error);
    const message = error instanceof Error ? error.message : 'Unable to save caller report.';
    res.status(message.includes('valid phone number') ? 400 : 500).json({ error: message });
  }
});

app.patch('/api/admin/callers/:id/verify', requireAuth, attachDbUser, requireAdmin, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const verified = Boolean(req.body?.verified);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid caller ID.' });
    return;
  }
  try {
    const [updated] = await db
      .update(callerIdentities)
      .set({
        verified,
        spamScore: verified ? 0 : sql`${callerIdentities.spamScore}`,
        updatedAt: new Date(),
      })
      .where(eq(callerIdentities.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Caller record not found.' });
      return;
    }
    res.json({ caller: updated });
  } catch (error) {
    console.error('Admin caller verify failed:', error);
    res.status(500).json({ error: 'Failed to update caller verification.' });
  }
});

// ---------- TRUECALLER-STYLE UNIFIED IDENTIFIER (SMS, EMAIL, LINK) ----------
const identifySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sms'),
    sender: z.string().trim().max(120).optional().default(''),
    message: z.string().trim().min(3).max(4000),
    language: z.enum(['en', 'hi', 'gu']).default('en'),
    includeAiInsight: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal('email'),
    sender: z.string().trim().min(3).max(300),
    replyTo: z.string().trim().max(300).optional().default(''),
    subject: z.string().trim().max(300).optional().default(''),
    message: z.string().trim().max(4000).optional().default(''),
    language: z.enum(['en', 'hi', 'gu']).default('en'),
    includeAiInsight: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal('link'),
    url: z.string().trim().min(3).max(2048),
    language: z.enum(['en', 'hi', 'gu']).default('en'),
    includeAiInsight: z.boolean().default(false),
  }),
]);

app.post('/api/identify', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = identifySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter valid details to identify.' });
    return;
  }

  try {
    const data = parsed.data;
    const analysis =
      data.kind === 'sms'
        ? analyzeSmsSpam(data.message, data.sender)
        : data.kind === 'email'
          ? analyzeEmailIdentity({
              sender: data.sender,
              replyTo: data.replyTo,
              subject: data.subject,
              body: data.message,
            })
          : analyzeLinkIdentity(data.url);

    const dbType = data.kind === 'link' ? 'url' : data.kind;
    const intelMatch = await lookupCommunityThreatIntel(dbType, analysis.indicatorHash);

    let spamScore = analysis.heuristicScore;
    let communityReports = 0;
    let verified = false;
    let category = analysis.category;

    if (intelMatch) {
      communityReports = intelMatch.reportCount;
      verified = intelMatch.verified;
      if (intelMatch.threatCategory && !intelMatch.threatCategory.toLowerCase().includes('legitimate') && !intelMatch.threatCategory.toLowerCase().includes('verified')) {
        const boost = Math.min(45, intelMatch.reportCount * 15);
        spamScore = Math.min(100, Math.max(spamScore, intelMatch.confidence) + (intelMatch.reportCount > 1 ? Math.round(boost / 3) : 0));
        category = intelMatch.threatCategory;
      } else if (intelMatch.verified) {
        spamScore = Math.min(spamScore, 15);
      }
    }

    const verdict: 'spam' | 'suspicious' | 'low_risk' | 'verified' =
      verified && spamScore < 25
        ? 'verified'
        : spamScore >= 60
          ? 'spam'
          : spamScore >= 35
            ? 'suspicious'
            : 'low_risk';

    const verdictLabel =
      verdict === 'verified'
        ? 'VERIFIED SAFE'
        : verdict === 'spam'
          ? 'LIKELY SPAM'
          : verdict === 'suspicious'
            ? 'SUSPECTED SPAM'
            : 'LOW REPORTED RISK';

    const headline =
      verdict === 'verified'
        ? 'Verified sender/indicator with no active spam risk'
        : verdict === 'spam'
          ? data.kind === 'sms'
            ? 'Warning: Likely scam or spam SMS — do not click links or share OTPs'
            : data.kind === 'email'
              ? 'Warning: Strong phishing or spoofing signals detected'
              : 'Warning: Likely malicious or phishing link — do not open'
          : verdict === 'suspicious'
            ? 'Caution: Suspicious patterns found — verify through an official channel'
            : 'No high-risk spam pattern or report matched yet';

    let aiInsight: { verdictTitle: string; summary: string; recommendations: string[] } | null = null;
    let aiInsightNotice: string | null = null;
    if (data.includeAiInsight) {
      try {
        const ai = await runStructuredSecurityAnalysis({
          scanType: data.kind === 'link' ? 'url' : data.kind,
          language: data.language as LanguageCode,
          timeoutMs: 10000,
          evidencePayload: {
            kind: data.kind,
            identityLabel: analysis.identityLabel,
            spamScore,
            verdict,
            category,
            signals: analysis.signals,
            extractedUrlsCount: analysis.extractedUrls.length,
            communityReports,
          },
        });
        aiInsight = {
          verdictTitle: ai.verdictTitle,
          summary: ai.summary,
          recommendations: ai.recommendations,
        };
      } catch (aiErr) {
        console.error('Optional identifier AI insight failed:', aiErr);
        aiInsightNotice = aiErr instanceof Error
          ? aiErr.message
          : 'AI explanation is temporarily busy. Showing instant detection results.';
      }
    }

    res.json({
      kind: data.kind,
      verdict,
      verdictLabel,
      headline,
      spamScore,
      category,
      identityLabel: analysis.identityLabel,
      subLabel: analysis.subLabel,
      displayMask: analysis.displayMask,
      indicatorHash: analysis.indicatorHash,
      communityReports,
      verified,
      signals: analysis.signals,
      extractedUrls: analysis.extractedUrls,
      aiInsight,
      aiInsightNotice,
      sourcesChecked: [
        {
          provider: 'Zentrix Threat Intel Database',
          status: intelMatch ? (spamScore >= 60 ? 'checked_flagged' : 'checked_clean') : 'checked_clean',
          note: intelMatch
            ? `Matched ${intelMatch.reportCount} community report(s) under ${intelMatch.threatCategory}.`
            : 'No prior community reports recorded for this hashed indicator.',
        },
        {
          provider: 'Zentrix Instant Heuristic Engine',
          status: spamScore >= 60 ? 'checked_flagged' : 'checked_clean',
          note: `Analyzed ${analysis.signals.length} structural & fraud-pattern signal(s).`,
        },
      ],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to identify item.';
    res.status(message.includes('valid URL') ? 400 : 500).json({ error: message });
  }
});

const identifyReportSchema = z.object({
  kind: z.enum(['sms', 'email', 'link']),
  indicatorHash: z.string().regex(/^[a-fA-F0-9]{64}$/),
  displayMask: z.string().trim().min(2).max(120),
  verdict: z.enum(['spam', 'safe']),
  category: z.string().trim().min(2).max(80),
  note: z.string().trim().max(400).optional().default(''),
});

app.post('/api/identify/report', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = identifyReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid report payload.' });
    return;
  }
  try {
    const dbType = parsed.data.kind === 'link' ? 'url' : parsed.data.kind;
    const isSpam = parsed.data.verdict === 'spam';
    const [entry] = await db
      .insert(threatIntelligence)
      .values({
        indicatorType: dbType,
        indicatorValueHash: parsed.data.indicatorHash.toLowerCase(),
        displayMask: redactSensitiveTokens(parsed.data.displayMask),
        threatCategory: isSpam ? parsed.data.category : 'Community Marked Safe',
        source: 'zentrix_community_report',
        confidence: isSpam ? 70 : 15,
        reportCount: 1,
        verified: false,
        notes: redactSensitiveTokens(parsed.data.note),
      })
      .onConflictDoUpdate({
        target: [threatIntelligence.indicatorType, threatIntelligence.indicatorValueHash],
        set: {
          reportCount: sql`${threatIntelligence.reportCount} + 1`,
          threatCategory: isSpam ? parsed.data.category : threatIntelligence.threatCategory,
          confidence: isSpam
            ? sql`LEAST(98, ${threatIntelligence.confidence} + 8)`
            : sql`GREATEST(10, ${threatIntelligence.confidence} - 8)`,
          lastSeenAt: new Date(),
        },
      })
      .returning();

    res.json({ entry, reportCount: entry.reportCount });
  } catch (error) {
    console.error('POST /api/identify/report failed:', error);
    res.status(500).json({ error: 'Failed to record community report.' });
  }
});

app.get('/api/identify/feed', requireAuth, attachDbUser, async (req: AuthRequest, res) => {
  try {
    const filter = typeof req.query['type'] === 'string' ? req.query['type'].trim() : 'all';
    const dbType = filter === 'link' ? 'url' : filter;
    const rows = await db
      .select({
        id: threatIntelligence.id,
        indicatorType: threatIntelligence.indicatorType,
        displayMask: threatIntelligence.displayMask,
        threatCategory: threatIntelligence.threatCategory,
        confidence: threatIntelligence.confidence,
        reportCount: threatIntelligence.reportCount,
        verified: threatIntelligence.verified,
        notes: threatIntelligence.notes,
        lastSeenAt: threatIntelligence.lastSeenAt,
      })
      .from(threatIntelligence)
      .orderBy(desc(threatIntelligence.lastSeenAt))
      .limit(60);

    const filtered = rows.filter((r) => {
      if (filter === 'all') return ['sms', 'email', 'url'].includes(r.indicatorType);
      return r.indicatorType === dbType;
    });

    res.json({ entries: filtered });
  } catch (error) {
    console.error('GET /api/identify/feed failed:', error);
    res.status(500).json({ error: 'Failed to load community spam feed.' });
  }
});

// AI Scam SMS / WhatsApp Analyzer (Gemini AI + Deterministic Red-Flag Highlighter)
const scamAnalyzeSchema = z.object({
  message: z.string().trim().min(5).max(4000),
  sender: z.string().trim().max(80).default(''),
  channel: z.enum(['sms', 'whatsapp']).default('sms'),
  language: z.enum(['en', 'hi', 'gu']).default('en'),
});

const RED_FLAG_PATTERNS = [
  'urgent',
  'immediately',
  'act now',
  'last chance',
  'expires today',
  'blocked',
  'suspended',
  'deactivated',
  'frozen',
  'kyc',
  'pan card',
  'otp',
  'upi pin',
  'electricity bill',
  'power disconnect',
  'disconnect tonight',
  'lottery',
  'jackpot',
  'prize',
  'won rs',
  'work from home',
  'part-time job',
  'daily income',
  'telegram',
  'anydesk',
  'teamviewer',
  'rustdesk',
  'quicksupport',
  'apk',
  'bit.ly',
  'tinyurl',
  'cutt.ly',
  'click here',
  'collect request',
  'cashback',
  'customs',
  'digital arrest',
  'police case',
  'challan',
  'instant loan',
  'guaranteed return',
  'verify now',
  'update now',
];

app.post('/api/ai/scam-analyze', requireAuth, attachDbUser, scanLimiter, async (req: AuthRequest, res) => {
  const parsed = scamAnalyzeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please paste a suspicious message (at least 5 characters).' });
    return;
  }

  try {
    const { message, sender, channel, language } = parsed.data;
    const heuristic = analyzeSmsSpam(message, sender);
    const lower = message.toLowerCase();
    const matchedKeywords = RED_FLAG_PATTERNS.filter((kw) => lower.includes(kw));

    let riskScore = heuristic.heuristicScore;
    let verdict: 'Safe' | 'Scam Alert' = riskScore >= 40 ? 'Scam Alert' : 'Safe';
    let summary =
      verdict === 'Scam Alert'
        ? `Detected ${heuristic.category.toLowerCase()} indicators including urgency, phishing wording, or suspicious links. Do not click links, install APKs, or share OTP/UPI PIN.`
        : 'No common phishing, KYC, electricity bill, or lottery scam triggers were matched automatically. Still verify unexpected senders through official apps.';
    let recommendations: string[] =
      verdict === 'Scam Alert'
        ? [
            'Do not click any link or call phone numbers listed inside this message.',
            'Never share OTPs, UPI PINs, or install remote-access apps like AnyDesk.',
            'Report spam SMS/calls to 1909 (TRAI DND) or cybercrime.gov.in (1930).',
          ]
        : [
            'Confirm sender identity directly inside your official bank, utility, or shopping app.',
            'Avoid tapping shortened URLs even when a message looks familiar.',
          ];
    let verdictTitle = verdict === 'Scam Alert' ? `Scam Alert — ${heuristic.category}` : 'No Strong Scam Indicators';
    let aiPowered = false;
    let aiNotice: string | null = null;

    try {
      const aiAnalysis = await runStructuredSecurityAnalysis({
        scanType: 'sms',
        language: language as LanguageCode,
        timeoutMs: 12000,
        evidencePayload: {
          channel,
          sender: sender || 'Not provided',
          messagePreview: heuristic.displayMask,
          rawRedactedText: message.slice(0, 1200),
          extractedUrls: heuristic.extractedUrls,
          heuristicScore: heuristic.heuristicScore,
          heuristicCategory: heuristic.category,
          matchedKeywords,
          signals: heuristic.signals.map((s) => `${s.name}: ${s.detail}`),
        },
      });
      aiPowered = true;
      riskScore = Math.max(heuristic.heuristicScore, aiAnalysis.riskScore);
      verdict = riskScore >= 40 ? 'Scam Alert' : 'Safe';
      verdictTitle = aiAnalysis.verdictTitle || verdictTitle;
      summary = aiAnalysis.summary || summary;
      if (aiAnalysis.recommendations?.length) {
        recommendations = aiAnalysis.recommendations;
      }
    } catch (aiErr) {
      aiNotice =
        aiErr instanceof Error
          ? `${aiErr.message} Showing instant pattern-based security verdict.`
          : 'Gemini AI analysis is temporarily unavailable. Showing instant rule-based verdict.';
    }

    res.json({
      verdict,
      verdictTitle,
      riskScore: Math.max(0, Math.min(100, Math.round(riskScore))),
      category: heuristic.category,
      summary,
      recommendations,
      redFlagKeywords: matchedKeywords,
      extractedUrls: heuristic.extractedUrls,
      signals: heuristic.signals,
      senderInfo: sender || null,
      channel,
      aiPowered,
      aiNotice,
    });
  } catch (error) {
    console.error('POST /api/ai/scam-analyze failed:', error);
    res.status(500).json({ error: 'Unable to analyze message right now.' });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Ensure API middleware/body-parser/unexpected errors always return JSON (never Express HTML)
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!req.path.startsWith('/api')) {
    next(err);
    return;
  }
  const status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
  if (err instanceof SyntaxError && status === 400) {
    res.status(400).json({ error: 'Invalid JSON request payload.' });
    return;
  }
  if (status === 413) {
    res.status(413).json({ error: 'Request payload is too large.' });
    return;
  }
  console.error('Unhandled API error:', err);
  if (res.headersSent) {
    next(err);
    return;
  }
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: 'Unexpected server error. Please try again.',
  });
});

// ---------- VITE / STATIC SERVING ----------
app.get('/.well-known/assetlinks.json', (_req, res) => {
  const assetLinksPath = isProduction
    ? path.resolve(__dirname, 'dist', '.well-known', 'assetlinks.json')
    : path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.sendFile(assetLinksPath, (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: 'Digital Asset Links file not found.' });
    }
  });
});

async function startServer() {
  if (!isProduction) {
    process.env['DISABLE_HMR'] = 'true';
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // In Cloud Run proxy environments HMR WebSockets are disabled, yet Vite 8's
    // @vite/client still calls transport.connect() against port 24678 and throws
    // an unhandled rejection. Neutralize only that call while keeping all exports.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled in Cloud Run preview */',
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;',
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, { dotfiles: 'allow' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Zentrix Cyber Shield AI running on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env['VERCEL']) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default app;
