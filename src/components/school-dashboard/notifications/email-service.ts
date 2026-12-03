// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import type { NotificationPriority, NotificationType } from "@prisma/client"
import { Resend } from "resend"

import { env } from "@/env.mjs"
import { db } from "@/lib/db"
import { resolveActionUrl } from "@/lib/dispatch-notification"
import { audienceUserIds } from "@/lib/teaching-scope"
import { prewarm } from "@/components/translation/prewarm"

// Lazy-init to avoid crashing on import if RESEND_API_KEY is not set
// (e.g. in test collection, where importing this module must not throw).
let _resend: Resend | null = null
function getResend(): Resend {
  if (!_resend) {
    if (!env.RESEND_API_KEY) {
      throw new Error("RESEND_API_KEY is not configured")
    }
    _resend = new Resend(env.RESEND_API_KEY)
  }
  return _resend
}

// ============================================================================
// Types
// ============================================================================

export interface NotificationEmailParams {
  notificationId: string
  to: string
  locale: "ar" | "en"
  type: NotificationType
  priority: NotificationPriority
  title: string
  body: string
  metadata?: Record<string, unknown> | null
  actorName?: string | null
}

export interface EmailDeliveryResult {
  success: boolean
  messageId?: string
  error?: string
}

// ============================================================================
// Helpers
// ============================================================================

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
}

// ============================================================================
// Email Templates
// ============================================================================

/**
 * Generate notification email HTML
 * Supports RTL for Arabic locale
 */
function generateNotificationEmailHtml(
  params: NotificationEmailParams
): string {
  const { locale, type, priority, title, body, metadata, actorName } = params
  const isRtl = locale === "ar"
  const direction = isRtl ? "rtl" : "ltr"
  const align = isRtl ? "right" : "left"

  // Priority colors
  const priorityColors: Record<NotificationPriority, string> = {
    low: "#6b7280",
    normal: "#3b82f6",
    high: "#f59e0b",
    urgent: "#ef4444",
  }
  const priorityColor = priorityColors[priority]

  // Type labels for email display
  const typeLabels: Record<string, Record<string, string>> = {
    ar: {
      message: "رسالة جديدة",
      message_mention: "تمت الإشارة إليك",
      assignment_created: "واجب جديد",
      assignment_due: "موعد تسليم الواجب",
      assignment_graded: "تم تقييم الواجب",
      grade_posted: "درجة جديدة",
      attendance_marked: "تسجيل الحضور",
      attendance_alert: "تنبيه غياب",
      fee_due: "رسوم مستحقة",
      fee_overdue: "رسوم متأخرة",
      fee_paid: "تم استلام الدفعة",
      announcement: "إعلان جديد",
      event_reminder: "تذكير بحدث",
      class_cancelled: "إلغاء الحصة",
      class_rescheduled: "إعادة جدولة",
      system_alert: "تنبيه النظام",
      account_created: "حساب جديد",
      password_reset: "إعادة تعيين كلمة المرور",
      login_alert: "تنبيه تسجيل الدخول",
      document_shared: "مستند مشترك",
      report_ready: "التقرير جاهز",
      absence_intention: "نية الغياب",
      absence_intention_decision: "مراجعة نية الغياب",
      absence_unreported_followup: "متابعة غياب غير مبلغ عنه",
      setup_guide: "دليل الإعداد",
      live_class_scheduled: "تم جدولة فصل مباشر",
      live_class_starting_soon: "فصل مباشر يبدأ قريباً",
      live_class_started: "الفصل المباشر يبث الآن",
      live_class_cancelled: "تم إلغاء الفصل المباشر",
      live_class_recording_ready: "تسجيل الفصل جاهز",
      live_class_no_teacher: "حصة بلا معلم",
      live_class_makeup_booked: "حصة تعويضية جديدة",
      live_class_makeup_moved: "تغيّر موعد الحصة التعويضية",
      live_class_makeup_cancelled: "أُلغيت الحصة التعويضية",
      content_review: "محتوى بانتظار المراجعة",
      content_approved: "تمت الموافقة على المحتوى",
      content_rejected: "المحتوى يحتاج تعديلاً",
      podcast_episode: "حلقة جديدة من الإذاعة",
      magazine_issue: "عدد جديد من المجلة",
    },
    en: {
      message: "New Message",
      message_mention: "Mentioned You",
      assignment_created: "New Assignment",
      assignment_due: "Assignment Due",
      assignment_graded: "Assignment Graded",
      grade_posted: "Grade Posted",
      attendance_marked: "Attendance Marked",
      attendance_alert: "Absence Alert",
      fee_due: "Fee Due",
      fee_overdue: "Fee Overdue",
      fee_paid: "Fee Paid",
      announcement: "Announcement",
      event_reminder: "Event Reminder",
      class_cancelled: "Class Cancelled",
      class_rescheduled: "Class Rescheduled",
      system_alert: "System Alert",
      account_created: "Account Created",
      password_reset: "Password Reset",
      login_alert: "Login Alert",
      document_shared: "Document Shared",
      report_ready: "Report Ready",
      absence_intention: "Absence Intention",
      absence_intention_decision: "Absence Decision",
      absence_unreported_followup: "Unreported Absence Follow-up",
      setup_guide: "Setup Guide",
      live_class_scheduled: "Live Class Scheduled",
      live_class_starting_soon: "Live Class Starting Soon",
      live_class_started: "Live Class Live",
      live_class_cancelled: "Live Class Cancelled",
      live_class_recording_ready: "Recording Ready",
      live_class_no_teacher: "Class without a teacher",
      live_class_makeup_booked: "Make-up class booked",
      live_class_makeup_moved: "Make-up class moved",
      live_class_makeup_cancelled: "Make-up class cancelled",
      content_review: "Pending Platform Review",
      content_approved: "Content Approved",
      content_rejected: "Content Needs Changes",
      podcast_episode: "New Radio Episode",
      magazine_issue: "New Magazine Issue",
    },
  }
  const typeLabel =
    typeLabels[locale]?.[type] ??
    type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())

  // Action URL from metadata (only allow http/https)
  const rawUrl =
    metadata && typeof metadata === "object" && "url" in metadata
      ? (metadata.url as string)
      : null
  const actionUrl = rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : null

  return `
    <!DOCTYPE html>
    <html lang="${locale}" dir="${direction}">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHtml(title)}</title>
        <style>
          body {
            font-family: ${isRtl ? "'Rubik', 'Segoe UI', Roboto, Arial, sans-serif" : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"};
            line-height: 1.6;
            color: #333;
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            direction: ${direction};
            text-align: ${align};
          }
          .card {
            background: #ffffff;
            border-radius: 12px;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
            overflow: hidden;
          }
          .header {
            background: linear-gradient(135deg, #1e293b 0%, #334155 100%);
            padding: 24px;
            color: white;
          }
          .content {
            padding: 24px;
          }
          .priority-badge {
            display: inline-block;
            padding: 4px 12px;
            border-radius: 16px;
            font-size: 12px;
            font-weight: 500;
            background: ${priorityColor}20;
            color: ${priorityColor};
            margin-bottom: 12px;
          }
          .title {
            font-size: 20px;
            font-weight: 600;
            color: #111827;
            margin: 0 0 16px;
          }
          .body-text {
            font-size: 16px;
            color: #4b5563;
            margin: 0 0 20px;
          }
          .actor {
            font-size: 14px;
            color: #6b7280;
            margin-bottom: 16px;
          }
          .action-button {
            display: inline-block;
            padding: 12px 24px;
            background: #3b82f6;
            color: white !important;
            text-decoration: none;
            border-radius: 8px;
            font-weight: 500;
          }
          .footer {
            text-align: center;
            padding: 20px;
            color: #9ca3af;
            font-size: 12px;
          }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <span style="font-size: 14px; opacity: 0.8;">${escapeHtml(typeLabel)}</span>
          </div>
          <div class="content">
            <span class="priority-badge">${escapeHtml(priority)}</span>
            <h1 class="title">${escapeHtml(title)}</h1>
            ${actorName ? `<p class="actor">${isRtl ? "من:" : "From:"} ${escapeHtml(actorName)}</p>` : ""}
            <p class="body-text">${escapeHtml(body)}</p>
            ${
              actionUrl
                ? `
              <a href="${actionUrl}" class="action-button">
                ${isRtl ? "عرض التفاصيل" : "View Details"}
              </a>
            `
                : ""
            }
          </div>
        </div>
        <div class="footer">
          ${isRtl ? "تم إرسال هذا الإشعار من بوابة المدرسة" : "This notification was sent from School Portal"}
          <br>
          ${isRtl ? "يمكنك إدارة تفضيلات الإشعارات من إعدادات حسابك" : "You can manage notification preferences in your account settings"}
        </div>
      </body>
    </html>
  `
}

/**
 * Generate plain text version for email
 */
function generateNotificationEmailText(
  params: NotificationEmailParams
): string {
  const { locale, title, body, actorName, metadata } = params
  const isRtl = locale === "ar"

  const actionUrl =
    metadata && typeof metadata === "object" && "url" in metadata
      ? (metadata.url as string)
      : null

  return `
${title}
${"-".repeat(title.length)}

${actorName ? `${isRtl ? "من:" : "From:"} ${actorName}\n` : ""}
${body}

${actionUrl ? `\n${isRtl ? "عرض التفاصيل:" : "View Details:"} ${actionUrl}` : ""}

---
${isRtl ? "تم إرسال هذا الإشعار من بوابة المدرسة" : "This notification was sent from School Portal"}
  `.trim()
}

// ============================================================================
// Email Sending Functions
// ============================================================================

/**
 * Send a notification email
 */
export async function sendNotificationEmail(
  params: NotificationEmailParams
): Promise<EmailDeliveryResult> {
  const from = env.EMAIL_FROM ?? "School Portal <noreply@school.databayt.org>"

  // In development, use Resend's tests recipient
  const recipient =
    process.env.NODE_ENV === "development" ? "delivered@resend.dev" : params.to

  try {
    const html = generateNotificationEmailHtml(params)
    const text = generateNotificationEmailText(params)

    const { data, error } = await getResend().emails.send({
      from,
      to: recipient,
      subject: params.title,
      html,
      text,
      headers: {
        "X-Entity-Ref-ID": params.notificationId,
        "X-Notification-Type": params.type,
        "X-Notification-Priority": params.priority,
      },
    })

    if (error) {
      console.error("[NotificationEmail] Resend error:", error)

      // Log delivery failure
      await logDeliveryAttempt({
        notificationId: params.notificationId,
        channel: "email",
        status: "failed",
        error: error.message,
      })

      return {
        success: false,
        error: error.message,
      }
    }

    // Log successful delivery
    await logDeliveryAttempt({
      notificationId: params.notificationId,
      channel: "email",
      status: "sent",
      providerId: data?.id,
    })

    // Update notification emailSent flag
    await db.notification.update({
      where: { id: params.notificationId },
      data: {
        emailSent: true,
        emailSentAt: new Date(),
      },
    })

    return {
      success: true,
      messageId: data?.id,
    }
  } catch (error) {
    console.error("[NotificationEmail] Failed to send:", error)

    await logDeliveryAttempt({
      notificationId: params.notificationId,
      channel: "email",
      status: "failed",
      error: error instanceof Error ? error.message : "Unknown error",
    })

    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to send email",
    }
  }
}

/**
 * Send a raw, pre-rendered transactional email (custom subject + HTML), bypassing
 * the notification-template pipeline. For dedicated emails like the admission
 * offer letter that carry their own HTML. Honours the dev test-recipient guard.
 */
export async function sendRawEmail(params: {
  to: string
  subject: string
  html: string
}): Promise<{ success: boolean; error?: string }> {
  const from = env.EMAIL_FROM ?? "School Portal <noreply@school.databayt.org>"
  const recipient =
    process.env.NODE_ENV === "development" ? "delivered@resend.dev" : params.to
  try {
    const { error } = await getResend().emails.send({
      from,
      to: recipient,
      subject: params.subject,
      html: params.html,
    })
    if (error) return { success: false, error: error.message }
    return { success: true }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to send email",
    }
  }
}

/**
 * Log delivery attempt to NotificationDeliveryLog
 */
async function logDeliveryAttempt(data: {
  notificationId: string
  channel: "email" | "push" | "sms" | "in_app"
  status: string
  error?: string
  providerId?: string
}): Promise<void> {
  try {
    await db.notificationDeliveryLog.create({
      data: {
        notificationId: data.notificationId,
        channel: data.channel,
        status: data.status,
        statusMessage: data.error,
        provider: "resend",
        providerId: data.providerId,
        sentAt: data.status === "sent" ? new Date() : null,
      },
    })
  } catch (error) {
    console.error("[NotificationEmail] Failed to log delivery:", error)
  }
}

// ============================================================================
// Batch Processing
// ============================================================================

/**
 * Process pending email notifications in batch
 * Called by cron job
 */
/**
 * Age gate for the email queue. A notification older than this is no longer
 * worth an email — a fee reminder, an offer nudge or an enrollment notice from
 * weeks ago is at best noise and at worst wrong — so the drain marks it
 * processed instead of sending it.
 *
 * This exists because the drain had never run in production (the cron array
 * is empty on the Hobby plan; see DEPLOYMENT.md) and ~20,000 unsent rows had
 * piled up since April addressed to real families at live schools. Turning the
 * job on without this would have sent months-old mail for days. The sweep
 * below makes the cutoff self-enforcing rather than a one-off SQL statement.
 */
export const EMAIL_QUEUE_MAX_AGE_DAYS = 2

export async function processPendingEmailNotifications(
  schoolId?: string,
  limit = 50
): Promise<{
  processed: number
  succeeded: number
  failed: number
  /** Rows older than the age gate marked processed without a send. */
  expired: number
}> {
  const cutoff = new Date(
    Date.now() - EMAIL_QUEUE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000
  )

  // Retire anything past the age gate first — cheap when nothing matches.
  let expired = 0
  try {
    const swept = await db.notification.updateMany({
      where: {
        ...(schoolId && { schoolId }),
        emailSent: false,
        channels: { has: "email" },
        createdAt: { lt: cutoff },
      },
      data: {
        emailSent: true,
        emailError: `Expired: older than ${EMAIL_QUEUE_MAX_AGE_DAYS} days when the email drain ran`,
      },
    })
    // And anything past its own `expiresAt`: a "class starting soon" email
    // that drains after the class has ended is noise, and it costs a send.
    const lapsed = await db.notification.updateMany({
      where: {
        ...(schoolId && { schoolId }),
        emailSent: false,
        channels: { has: "email" },
        expiresAt: { lte: new Date() },
      },
      data: { emailSent: true, emailError: "Expired: past expiresAt" },
    })
    expired = swept.count + lapsed.count
  } catch (error) {
    console.error("[NotificationEmail] Age-gate sweep failed:", error)
  }

  // Get pending notifications that should be sent via email
  const pending = await db.notification.findMany({
    where: {
      ...(schoolId && { schoolId }),
      emailSent: false,
      channels: { has: "email" },
      createdAt: { gte: cutoff },
    },
    take: limit,
    orderBy: [
      { priority: "desc" }, // Process urgent first
      { createdAt: "asc" }, // Then by oldest
    ],
    include: {
      user: {
        select: {
          email: true,
          username: true,
        },
      },
      actor: {
        select: {
          username: true,
          email: true,
        },
      },
      // Needed to absolutify the action URL — see the note at the send call.
      school: {
        select: {
          domain: true,
        },
      },
    },
  })

  let succeeded = 0
  let failed = 0

  for (const notification of pending) {
    // Check user preference
    const shouldSend = await checkEmailPreference(
      notification.schoolId,
      notification.userId,
      notification.type
    )

    if (!shouldSend) {
      // Skip and mark as not needed
      await db.notification.update({
        where: { id: notification.id },
        data: {
          emailSent: true, // Mark as processed (skipped)
          emailError: "User preference: email disabled",
        },
      })
      continue
    }

    // Skip if user has no email address
    if (!notification.user.email) {
      await db.notification.update({
        where: { id: notification.id },
        data: {
          emailSent: true, // Mark as processed (skipped)
          emailError: "User has no email address",
        },
      })
      continue
    }

    // `metadata.url` is stored RELATIVE (the in-app bell pushes it as a path on
    // whatever host the reader is on). An email has no such context, and the
    // template only renders an <a> for an http(s) href — so resolve it here,
    // against this school's canonical host, at the moment of sending.
    const metadata = notification.metadata as Record<string, unknown> | null
    const emailMetadata =
      metadata && typeof metadata.url === "string"
        ? {
            ...metadata,
            url: resolveActionUrl(
              metadata.url,
              notification.school?.domain,
              null,
              { locale: notification.lang }
            ),
          }
        : metadata

    const result = await sendNotificationEmail({
      notificationId: notification.id,
      to: notification.user.email,
      locale: (notification.lang ?? "ar") as "ar" | "en",
      type: notification.type,
      priority: notification.priority,
      title: notification.title,
      body: notification.body,
      metadata: emailMetadata,
      actorName: notification.actor?.username || notification.actor?.email,
    })

    if (result.success) {
      succeeded++
    } else {
      failed++
      // Update with error
      await db.notification.update({
        where: { id: notification.id },
        data: {
          emailError: result.error,
        },
      })
    }
  }

  return {
    processed: pending.length,
    succeeded,
    failed,
    expired,
  }
}

/**
 * Check if user wants to receive email for this notification type
 */
async function checkEmailPreference(
  schoolId: string,
  userId: string,
  type: NotificationType
): Promise<boolean> {
  const preference = await db.notificationPreference.findFirst({
    where: {
      schoolId,
      userId,
      type,
      channel: "email",
    },
    select: {
      enabled: true,
      quietHoursStart: true,
      quietHoursEnd: true,
    },
  })

  // Default: send if no preference set
  if (!preference) return true

  // Check if disabled
  if (!preference.enabled) return false

  // Check quiet hours
  if (
    preference.quietHoursStart !== null &&
    preference.quietHoursEnd !== null
  ) {
    const now = new Date()
    const currentHour = now.getHours()

    if (preference.quietHoursStart < preference.quietHoursEnd) {
      // Daytime range (e.g., 9-17)
      if (
        currentHour >= preference.quietHoursStart &&
        currentHour < preference.quietHoursEnd
      ) {
        return false
      }
    } else {
      // Overnight range (e.g., 22-8 next day)
      if (
        currentHour >= preference.quietHoursStart ||
        currentHour < preference.quietHoursEnd
      ) {
        return false
      }
    }
  }

  return true
}

// ============================================================================
// Batch Notification Processing
// ============================================================================

/**
 * Sweep due notification batches (cron entry point).
 *
 * Picks up two kinds of stuck `pending` batches:
 * 1. Scheduled broadcasts whose `scheduledFor` has arrived — sendBroadcast
 *    only processes inline when unscheduled, so without this sweep a
 *    scheduled broadcast stayed `pending` forever.
 * 2. Unscheduled batches still `pending` after a grace period — the inline
 *    processing crashed before claiming them (or the creator never had a
 *    processor, like createNotificationBatch).
 *
 * Each batch is claimed atomically (pending → processing via updateMany) so
 * overlapping cron runs can never double-send a broadcast.
 */
const STUCK_BATCH_GRACE_MS = 10 * 60_000
const MAX_BATCHES_PER_SWEEP = 10

export async function processDueNotificationBatches(): Promise<{
  processed: number
  completed: number
  failed: number
  notificationsCreated: number
}> {
  const now = new Date()
  const due = await db.notificationBatch.findMany({
    where: {
      status: "pending",
      OR: [
        { scheduledFor: { lte: now } },
        {
          scheduledFor: null,
          createdAt: { lte: new Date(now.getTime() - STUCK_BATCH_GRACE_MS) },
        },
      ],
    },
    select: { id: true, schoolId: true, createdBy: true },
    orderBy: { scheduledFor: "asc" },
    take: MAX_BATCHES_PER_SWEEP,
  })

  let completed = 0
  let failed = 0
  let notificationsCreated = 0

  for (const batch of due) {
    // Atomic claim — count 0 means another run got there first.
    const claim = await db.notificationBatch.updateMany({
      where: { id: batch.id, status: "pending" },
      data: { status: "processing" },
    })
    if (claim.count === 0) continue

    try {
      const result = await processNotificationBatch(
        batch.id,
        batch.schoolId,
        batch.createdBy
      )
      notificationsCreated += result.created
      if (result.success) {
        completed++
      } else {
        failed++
      }
    } catch (error) {
      failed++
      console.error(
        `[processDueNotificationBatches] Batch ${batch.id} threw:`,
        error
      )
      await db.notificationBatch
        .updateMany({
          where: { id: batch.id },
          data: {
            status: "failed",
            errors: [error instanceof Error ? error.message : "Unknown error"],
          },
        })
        .catch(() => {})
    }
  }

  return { processed: due.length, completed, failed, notificationsCreated }
}

/**
 * Process a notification batch - creates individual notifications and sends emails
 */
export async function processNotificationBatch(
  batchId: string,
  schoolId: string,
  createdById: string
): Promise<{
  success: boolean
  created: number
  errors: string[]
}> {
  const batch = await db.notificationBatch.findFirst({
    where: { id: batchId, schoolId },
  })

  if (!batch) {
    return { success: false, created: 0, errors: ["Batch not found"] }
  }

  // Update status to processing
  await db.notificationBatch.update({
    where: { id: batchId },
    data: { status: "processing" },
  })

  const errors: string[] = []
  let created = 0

  try {
    // Determine target users
    let targetUserIds: string[] = batch.targetUserIds

    if (batch.targetRole) {
      // Get users by role
      const users = await db.user.findMany({
        where: {
          schoolId,
          role: batch.targetRole,
        },
        select: { id: true },
      })
      targetUserIds = [...targetUserIds, ...users.map((u) => u.id)]
    }

    // The students of a section or a whole grade — those with a user account
    if (batch.targetSectionId || batch.targetGradeId) {
      const studentUserIds = await audienceUserIds(
        schoolId,
        {
          gradeId: batch.targetGradeId,
          sectionId: batch.targetSectionId,
        },
        { students: true }
      )
      targetUserIds = [...targetUserIds, ...studentUserIds]
    }

    // Dedupe
    targetUserIds = [...new Set(targetUserIds)]

    // Update total count
    await db.notificationBatch.update({
      where: { id: batchId },
      data: { totalCount: targetUserIds.length },
    })

    // One shared title/body for the whole batch — warm the other-language
    // cache once (fire-and-forget; this runs from cron, no after() available).
    void prewarm(
      "Notification",
      { title: batch.title, body: batch.body },
      { schoolId }
    ).catch(() => {})

    // Create notifications in batches of 100
    const BATCH_SIZE = 100
    for (let i = 0; i < targetUserIds.length; i += BATCH_SIZE) {
      const chunk = targetUserIds.slice(i, i + BATCH_SIZE)

      await db.notification.createMany({
        data: chunk.map((userId) => ({
          schoolId,
          userId,
          type: batch.type,
          priority: "normal",
          title: batch.title,
          body: batch.body,
          actorId: createdById,
          channels: ["in_app", "email"],
        })),
      })

      created += chunk.length

      // Update sent count
      await db.notificationBatch.update({
        where: { id: batchId },
        data: { sentCount: created },
      })
    }

    // Mark batch as completed
    await db.notificationBatch.update({
      where: { id: batchId },
      data: {
        status: "completed",
        processedAt: new Date(),
      },
    })

    return { success: true, created, errors }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error"
    errors.push(errorMessage)

    await db.notificationBatch.update({
      where: { id: batchId },
      data: {
        status: "failed",
        failedCount: 1,
        errors: [errorMessage],
      },
    })

    return { success: false, created, errors }
  }
}
