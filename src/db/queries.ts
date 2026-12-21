import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  apiKeys,
  auditLogs,
  notifications,
  paymentTransactions,
  profiles,
  scanResults,
  scans,
  securityAlerts,
  securityReports,
  subscriptions,
  supportTickets,
  threatIntelligence,
  threats,
  users,
  workspaceMembers,
  workspaces,
} from './schema.ts';
import { isAdminEmail } from '../middleware/auth.ts';

function wrapDbError(context: string, error: unknown): never {
  console.error(`Database error [${context}]:`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

export async function ensureUserAccount(params: {
  uid: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
}) {
  try {
    const roleDefault = isAdminEmail(params.email) ? 'admin' : 'user';
    const [user] = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email,
        role: roleDefault,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email,
          updatedAt: new Date(),
        },
      })
      .returning();

    // Ensure profile exists
    await db
      .insert(profiles)
      .values({
        userId: user.id,
        displayName: params.displayName || params.email.split('@')[0] || 'User',
        avatarUrl: params.avatarUrl || '',
      })
      .onConflictDoNothing();

    // Ensure free subscription record exists
    await db
      .insert(subscriptions)
      .values({
        userId: user.id,
        planCode: 'FREE',
        status: 'active',
        monthlyScanLimit: 25,
      })
      .onConflictDoNothing();

    // Ensure personal workspace exists
    const existingWorkspaces = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.ownerUserId, user.id))
      .limit(1);

    if (existingWorkspaces.length === 0) {
      const slug = `personal-${user.id}-${Date.now().toString(36)}`;
      const [ws] = await db
        .insert(workspaces)
        .values({
          name: 'Personal Shield',
          slug,
          workspaceType: 'personal',
          ownerUserId: user.id,
          industry: 'Personal',
        })
        .returning();

      await db
        .insert(workspaceMembers)
        .values({
          workspaceId: ws.id,
          userId: user.id,
          invitedEmail: user.email,
          role: 'owner',
          status: 'active',
        })
        .onConflictDoNothing();
    }

    return user;
  } catch (error) {
    wrapDbError('ensureUserAccount', error);
  }
}

export async function logAuditEvent(params: {
  userId: number | null;
  workspaceId?: number | null;
  action: string;
  resourceType: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId,
      workspaceId: params.workspaceId ?? null,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId || '',
      metadata: params.metadata || {},
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export async function getMonthlyScanCount(userId: number): Promise<number> {
  try {
    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(scans)
      .where(and(eq(scans.userId, userId), gte(scans.createdAt, startOfMonth)));
    return row?.count ?? 0;
  } catch (error) {
    wrapDbError('getMonthlyScanCount', error);
  }
}

export async function getAccountBootstrap(userId: number) {
  try {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId));
    const [subscription] = await db.select().from(subscriptions).where(eq(subscriptions.userId, userId));
    const monthlyScansUsed = await getMonthlyScanCount(userId);

    const ownedWorkspaces = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.ownerUserId, userId))
      .orderBy(desc(workspaces.createdAt));

    const memberWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        workspaceType: workspaces.workspaceType,
        ownerUserId: workspaces.ownerUserId,
        industry: workspaces.industry,
        createdAt: workspaces.createdAt,
        memberRole: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.invitedEmail, user.email));

    const wsMap = new Map<number, {
      id: number;
      name: string;
      slug: string;
      workspaceType: string;
      ownerUserId: number;
      industry: string;
      createdAt: Date;
      role: string;
    }>();

    for (const w of ownedWorkspaces) {
      wsMap.set(w.id, { ...w, role: 'owner' });
    }
    for (const w of memberWorkspaces) {
      if (!wsMap.has(w.id)) {
        wsMap.set(w.id, {
          id: w.id,
          name: w.name,
          slug: w.slug,
          workspaceType: w.workspaceType,
          ownerUserId: w.ownerUserId,
          industry: w.industry,
          createdAt: w.createdAt,
          role: w.memberRole,
        });
      }
    }

    const unreadNotifications = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.read, false)))
      .orderBy(desc(notifications.createdAt))
      .limit(20);

    return {
      user: {
        id: user.id,
        email: user.email,
        role: isAdminEmail(user.email) ? 'admin' : user.role,
        status: user.status,
      },
      profile,
      subscription,
      monthlyScansUsed,
      workspaces: Array.from(wsMap.values()),
      unreadNotifications,
    };
  } catch (error) {
    wrapDbError('getAccountBootstrap', error);
  }
}

export async function saveScanWithResult(params: {
  userId: number;
  workspaceId: number | null;
  scanType: string;
  targetLabel: string;
  targetHash: string;
  riskScore: number;
  riskLevel: string;
  language: string;
  verdictTitle: string;
  summary: string;
  evidenceSignals: Array<{ name: string; status: string; detail: string }>;
  redFlags: string[];
  recommendations: string[];
  technicalDetails: Record<string, unknown>;
  sourcesChecked: Array<{ provider: string; status: string; note: string }>;
  disclaimer: string;
  category: string;
}) {
  try {
    const [scan] = await db
      .insert(scans)
      .values({
        userId: params.userId,
        workspaceId: params.workspaceId,
        scanType: params.scanType,
        targetLabel: params.targetLabel,
        targetHash: params.targetHash,
        riskScore: params.riskScore,
        riskLevel: params.riskLevel,
        language: params.language,
        status: 'completed',
      })
      .returning();

    const [result] = await db
      .insert(scanResults)
      .values({
        scanId: scan.id,
        verdictTitle: params.verdictTitle,
        summary: params.summary,
        evidenceSignals: params.evidenceSignals,
        redFlags: params.redFlags,
        recommendations: params.recommendations,
        technicalDetails: params.technicalDetails,
        sourcesChecked: params.sourcesChecked,
        disclaimer: params.disclaimer,
      })
      .returning();

    if (params.riskLevel === 'high' || params.riskLevel === 'critical') {
      await db.insert(threats).values({
        scanId: scan.id,
        workspaceId: params.workspaceId,
        indicatorHash: params.targetHash,
        indicatorType: params.scanType,
        category: params.category,
        severity: params.riskLevel,
        safeDescriptor: params.targetLabel,
        status: 'active',
        reportedByUserId: params.userId,
      });

      await db.insert(securityAlerts).values({
        userId: params.userId,
        workspaceId: params.workspaceId,
        scanId: scan.id,
        severity: params.riskLevel === 'critical' ? 'critical' : 'warning',
        title: params.verdictTitle,
        message: `${params.scanType.toUpperCase()} scan scored ${params.riskScore}/100 (${params.riskLevel}). Review red flags before interacting.`,
      });

      await db.insert(notifications).values({
        userId: params.userId,
        title: `Risk Alert: ${params.verdictTitle}`,
        body: `Your ${params.scanType.toUpperCase()} scan of "${params.targetLabel}" scored ${params.riskScore}/100.`,
        category: 'security',
      });
    }

    await logAuditEvent({
      userId: params.userId,
      workspaceId: params.workspaceId,
      action: 'scan.completed',
      resourceType: 'scan',
      resourceId: String(scan.id),
      metadata: {
        scanType: params.scanType,
        riskScore: params.riskScore,
        riskLevel: params.riskLevel,
      },
    });

    return { scan, result };
  } catch (error) {
    wrapDbError('saveScanWithResult', error);
  }
}

export async function lookupCommunityThreatIntel(indicatorType: string, valueHash: string) {
  try {
    const [match] = await db
      .select()
      .from(threatIntelligence)
      .where(
        and(
          eq(threatIntelligence.indicatorType, indicatorType),
          eq(threatIntelligence.indicatorValueHash, valueHash),
        ),
      )
      .limit(1);
    return match ?? null;
  } catch (error) {
    wrapDbError('lookupCommunityThreatIntel', error);
  }
}

export async function getUserDashboardData(userId: number) {
  try {
    const recentScans = await db
      .select()
      .from(scans)
      .where(eq(scans.userId, userId))
      .orderBy(desc(scans.createdAt))
      .limit(8);

    const allUserScans = await db
      .select({
        id: scans.id,
        scanType: scans.scanType,
        riskScore: scans.riskScore,
        riskLevel: scans.riskLevel,
        createdAt: scans.createdAt,
      })
      .from(scans)
      .where(eq(scans.userId, userId))
      .orderBy(desc(scans.createdAt))
      .limit(200);

    const alerts = await db
      .select()
      .from(securityAlerts)
      .where(eq(securityAlerts.userId, userId))
      .orderBy(desc(securityAlerts.createdAt))
      .limit(12);

    const reports = await db
      .select()
      .from(securityReports)
      .where(eq(securityReports.userId, userId))
      .orderBy(desc(securityReports.createdAt))
      .limit(10);

    const totalScans = allUserScans.length;
    const highRiskCount = allUserScans.filter(
      (s) => s.riskLevel === 'high' || s.riskLevel === 'critical',
    ).length;
    const avgRiskScore =
      totalScans > 0
        ? Math.round(allUserScans.reduce((sum, s) => sum + s.riskScore, 0) / totalScans)
        : 0;

    // Group by scanType
    const byTypeMap = new Map<string, number>();
    const byDayMap = new Map<string, { date: string; scans: number; flagged: number }>();

    for (const s of allUserScans) {
      byTypeMap.set(s.scanType, (byTypeMap.get(s.scanType) ?? 0) + 1);
      const dayKey = new Date(s.createdAt).toISOString().slice(0, 10);
      const existing = byDayMap.get(dayKey) || { date: dayKey, scans: 0, flagged: 0 };
      existing.scans += 1;
      if (s.riskLevel === 'high' || s.riskLevel === 'critical') existing.flagged += 1;
      byDayMap.set(dayKey, existing);
    }

    const typeBreakdown = Array.from(byTypeMap.entries()).map(([type, count]) => ({
      type: type.toUpperCase(),
      count,
    }));

    const dailyTimeline = Array.from(byDayMap.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    return {
      stats: {
        totalScans,
        highRiskCount,
        avgRiskScore,
        savedReports: reports.length,
        openAlerts: alerts.filter((a) => !a.acknowledged).length,
      },
      typeBreakdown,
      dailyTimeline,
      recentScans,
      alerts,
      reports,
    };
  } catch (error) {
    wrapDbError('getUserDashboardData', error);
  }
}

export async function getAdminOverview() {
  try {
    const [userCount] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const [workspaceCount] = await db.select({ count: sql<number>`count(*)::int` }).from(workspaces);
    const [scanCount] = await db.select({ count: sql<number>`count(*)::int` }).from(scans);
    const [threatCount] = await db.select({ count: sql<number>`count(*)::int` }).from(threats);
    const [ticketCount] = await db.select({ count: sql<number>`count(*)::int` }).from(supportTickets);
    const [apiKeyCount] = await db.select({ count: sql<number>`count(*)::int` }).from(apiKeys);

    const userRows = await db
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        status: users.status,
        createdAt: users.createdAt,
        planCode: subscriptions.planCode,
      })
      .from(users)
      .leftJoin(subscriptions, eq(subscriptions.userId, users.id))
      .orderBy(desc(users.createdAt))
      .limit(50);

    const workspaceRows = await db
      .select()
      .from(workspaces)
      .orderBy(desc(workspaces.createdAt))
      .limit(50);

    const ticketRows = await db
      .select()
      .from(supportTickets)
      .orderBy(desc(supportTickets.createdAt))
      .limit(50);

    const logRows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(60);

    const txRows = await db
      .select()
      .from(paymentTransactions)
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(30);

    const recentThreats = await db
      .select()
      .from(threats)
      .orderBy(desc(threats.createdAt))
      .limit(30);

    const intelRows = await db
      .select()
      .from(threatIntelligence)
      .orderBy(desc(threatIntelligence.createdAt))
      .limit(30);

    return {
      totals: {
        users: userCount?.count ?? 0,
        workspaces: workspaceCount?.count ?? 0,
        scans: scanCount?.count ?? 0,
        threats: threatCount?.count ?? 0,
        tickets: ticketCount?.count ?? 0,
        apiKeys: apiKeyCount?.count ?? 0,
      },
      users: userRows,
      workspaces: workspaceRows,
      tickets: ticketRows,
      auditLogs: logRows,
      transactions: txRows,
      threats: recentThreats,
      threatIntelligence: intelRows,
    };
  } catch (error) {
    wrapDbError('getAdminOverview', error);
  }
}
