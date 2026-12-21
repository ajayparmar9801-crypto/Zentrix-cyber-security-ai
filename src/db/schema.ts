import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. users (synced with Firebase Auth UID)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    role: text('role').notNull().default('user'), // 'user' | 'admin'
    status: text('status').notNull().default('active'), // 'active' | 'suspended'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('users_uid_idx').on(t.uid),
    index('users_email_idx').on(t.email),
  ],
);

// 2. profiles
export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  preferredLanguage: text('preferred_language').notNull().default('en'), // 'en' | 'hi' | 'gu'
  country: text('country').notNull().default('IN'),
  accountType: text('account_type').notNull().default('personal'), // 'personal' | 'business'
  trainingCompletedIds: jsonb('training_completed_ids').$type<string[]>().notNull().default([]),
  marketingConsent: boolean('marketing_consent').notNull().default(false),
  retentionDays: integer('retention_days').notNull().default(90),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. workspaces
export const workspaces = pgTable(
  'workspaces',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    workspaceType: text('workspace_type').notNull().default('personal'), // 'personal' | 'business' | 'enterprise'
    ownerUserId: integer('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    industry: text('industry').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('workspaces_owner_idx').on(t.ownerUserId)],
);

// 4. workspace_members
export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    invitedEmail: text('invited_email').notNull(),
    role: text('role').notNull().default('analyst'), // 'owner' | 'admin' | 'analyst' | 'viewer'
    status: text('status').notNull().default('active'), // 'active' | 'invited' | 'removed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('wm_workspace_idx').on(t.workspaceId),
    index('wm_email_idx').on(t.invitedEmail),
    uniqueIndex('wm_workspace_email_unique').on(t.workspaceId, t.invitedEmail),
  ],
);

// 5. scans (stores sanitized preview & hash — never raw OTPs, passwords, or card data)
export const scans = pgTable(
  'scans',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    scanType: text('scan_type').notNull(), // 'url' | 'sms' | 'email' | 'qr' | 'upi' | 'phone' | 'file' | 'job' | 'investment' | 'social'
    targetLabel: text('target_label').notNull(), // redacted/safe short summary label
    targetHash: text('target_hash').notNull(), // SHA-256 fingerprint for deduplication
    riskScore: integer('risk_score').notNull(), // 0..100
    riskLevel: text('risk_level').notNull(), // 'low' | 'moderate' | 'high' | 'critical' | 'insufficient_evidence'
    language: text('language').notNull().default('en'),
    status: text('status').notNull().default('completed'), // 'completed' | 'failed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('scans_user_idx').on(t.userId),
    index('scans_workspace_idx').on(t.workspaceId),
    index('scans_type_idx').on(t.scanType),
    index('scans_created_idx').on(t.createdAt),
  ],
);

// 6. scan_results
export const scanResults = pgTable('scan_results', {
  id: serial('id').primaryKey(),
  scanId: integer('scan_id')
    .notNull()
    .unique()
    .references(() => scans.id, { onDelete: 'cascade' }),
  verdictTitle: text('verdict_title').notNull(),
  summary: text('summary').notNull(),
  evidenceSignals: jsonb('evidence_signals').$type<Array<{ name: string; status: string; detail: string }>>().notNull().default([]),
  redFlags: jsonb('red_flags').$type<string[]>().notNull().default([]),
  recommendations: jsonb('recommendations').$type<string[]>().notNull().default([]),
  technicalDetails: jsonb('technical_details').$type<Record<string, unknown>>().notNull().default({}),
  sourcesChecked: jsonb('sources_checked').$type<Array<{ provider: string; status: string; note: string }>>().notNull().default([]),
  disclaimer: text('disclaimer').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. threats (flagged high/critical indicators from real scans)
export const threats = pgTable(
  'threats',
  {
    id: serial('id').primaryKey(),
    scanId: integer('scan_id').references(() => scans.id, { onDelete: 'set null' }),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    indicatorHash: text('indicator_hash').notNull(),
    indicatorType: text('indicator_type').notNull(), // 'url' | 'domain' | 'upi' | 'phone' | 'email' | 'file_hash' | 'message_pattern'
    category: text('category').notNull(),
    severity: text('severity').notNull(), // 'moderate' | 'high' | 'critical'
    safeDescriptor: text('safe_descriptor').notNull(),
    status: text('status').notNull().default('active'), // 'active' | 'resolved' | 'false_positive'
    reportedByUserId: integer('reported_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('threats_hash_idx').on(t.indicatorHash),
    index('threats_severity_idx').on(t.severity),
  ],
);

// 8. threat_intelligence (community/admin verified indicators + external feed records)
export const threatIntelligence = pgTable(
  'threat_intelligence',
  {
    id: serial('id').primaryKey(),
    indicatorType: text('indicator_type').notNull(),
    indicatorValueHash: text('indicator_value_hash').notNull(),
    displayMask: text('display_mask').notNull(),
    threatCategory: text('threat_category').notNull(),
    source: text('source').notNull().default('zentrix_community_report'),
    confidence: integer('confidence').notNull().default(60),
    reportCount: integer('report_count').notNull().default(1),
    verified: boolean('verified').notNull().default(false),
    notes: text('notes').notNull().default(''),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('ti_type_hash_idx').on(t.indicatorType, t.indicatorValueHash),
    index('ti_source_idx').on(t.source),
  ],
);

// 9. security_alerts
export const securityAlerts = pgTable(
  'security_alerts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    scanId: integer('scan_id').references(() => scans.id, { onDelete: 'set null' }),
    severity: text('severity').notNull(), // 'info' | 'warning' | 'critical'
    title: text('title').notNull(),
    message: text('message').notNull(),
    acknowledged: boolean('acknowledged').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('alerts_user_idx').on(t.userId)],
);

// 10. subscriptions
export const subscriptions = pgTable('subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
  planCode: text('plan_code').notNull().default('FREE'), // 'FREE' | 'PERSONAL_PRO' | 'BUSINESS' | 'ENTERPRISE'
  status: text('status').notNull().default('active'), // 'active' | 'pending_payment' | 'cancelled'
  monthlyScanLimit: integer('monthly_scan_limit').notNull().default(25),
  billingProvider: text('billing_provider').notNull().default('none'), // 'none' | 'razorpay' | 'stripe'
  externalSubscriptionId: text('external_subscription_id').notNull().default(''),
  currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
  currentPeriodEnd: timestamp('current_period_end'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 11. payment_transactions
export const paymentTransactions = pgTable(
  'payment_transactions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subscriptionId: integer('subscription_id').references(() => subscriptions.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(), // 'razorpay' | 'stripe'
    amountMinor: integer('amount_minor').notNull(), // paise or cents
    currency: text('currency').notNull().default('INR'),
    planCode: text('plan_code').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'verified' | 'failed'
    externalOrderId: text('external_order_id').notNull().default(''),
    externalPaymentId: text('external_payment_id').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('pay_tx_user_idx').on(t.userId)],
);

// 12. api_keys (SHA-256 hash stored, never plaintext)
export const apiKeys = pgTable(
  'api_keys',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdByUserId: integer('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    status: text('status').notNull().default('active'), // 'active' | 'revoked'
    requestCount: integer('request_count').notNull().default(0),
    lastUsedAt: timestamp('last_used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('api_keys_ws_idx').on(t.workspaceId)],
);

// 13. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull().default(''),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('audit_user_idx').on(t.userId),
    index('audit_ws_idx').on(t.workspaceId),
    index('audit_created_idx').on(t.createdAt),
  ],
);

// 14. notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    category: text('category').notNull().default('security'),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('notif_user_idx').on(t.userId)],
);

// 15. security_reports
export const securityReports = pgTable(
  'security_reports',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    scanId: integer('scan_id').references(() => scans.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    reportType: text('report_type').notNull().default('scan_pdf'), // 'scan_pdf' | 'monthly_summary' | 'workspace_audit'
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('reports_user_idx').on(t.userId)],
);

// 16. support_tickets
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subject: text('subject').notNull(),
    category: text('category').notNull().default('general'), // 'general' | 'fraud_report' | 'billing' | 'enterprise' | 'technical'
    priority: text('priority').notNull().default('normal'), // 'low' | 'normal' | 'high' | 'urgent'
    description: text('description').notNull(),
    status: text('status').notNull().default('open'), // 'open' | 'in_progress' | 'resolved' | 'closed'
    adminResponse: text('admin_response').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('tickets_user_idx').on(t.userId), index('tickets_status_idx').on(t.status)],
);

// 17. caller_identities (Truecaller-style spam caller manifest; stores hashed & masked numbers only)
export const callerIdentities = pgTable(
  'caller_identities',
  {
    id: serial('id').primaryKey(),
    phoneHash: text('phone_hash').notNull().unique(),
    maskedNumber: text('masked_number').notNull(),
    last4: text('last4').notNull().default(''),
    countryCode: text('country_code').notNull().default('IN'),
    displayName: text('display_name').notNull().default('Unknown Caller'),
    category: text('category').notNull().default('unknown'), // 'bank_kyc_scam' | 'telemarketer' | 'robocall' | 'courier_scam' | 'loan_harassment' | 'job_scam' | 'verified_business' | 'personal' | 'unknown'
    spamScore: integer('spam_score').notNull().default(0), // 0..100
    spamVotes: integer('spam_votes').notNull().default(0),
    safeVotes: integer('safe_votes').notNull().default(0),
    totalReports: integer('total_reports').notNull().default(0),
    verified: boolean('verified').notNull().default(false),
    carrierHint: text('carrier_hint').notNull().default('Standard Numbering Plan'),
    lastReportedAt: timestamp('last_reported_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('caller_phone_hash_idx').on(t.phoneHash),
    index('caller_category_idx').on(t.category),
    index('caller_score_idx').on(t.spamScore),
    index('caller_last4_idx').on(t.last4),
  ],
);

// 18. caller_reports (one vote per user per caller identity to prevent vote stuffing)
export const callerReports = pgTable(
  'caller_reports',
  {
    id: serial('id').primaryKey(),
    callerId: integer('caller_id')
      .notNull()
      .references(() => callerIdentities.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    suggestedName: text('suggested_name').notNull().default(''),
    verdict: text('verdict').notNull(), // 'spam' | 'safe'
    category: text('category').notNull().default('unknown'),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('caller_reports_unique_vote').on(t.callerId, t.userId),
    index('caller_reports_caller_idx').on(t.callerId),
  ],
);

