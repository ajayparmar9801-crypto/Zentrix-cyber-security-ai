package com.zentrix.cybershield

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.telecom.Call
import android.telecom.CallScreeningService
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class CallerOverlaySummary(
    val normalizedNumber: String,
    val callerName: String,
    val category: String,
    val riskBadge: String,
    val reportCount: Int,
    val riskScore: Int
)

/**
 * Truecaller-style CallScreeningService for Zentrix CyberShield AI.
 *
 * Queries Supabase `phone_reports` table using BuildConfig values injected by
 * GitHub Actions (or res/values/strings.xml placeholders for local builds) and
 * renders a floating WindowManager TYPE_APPLICATION_OVERLAY card with Close (X).
 */
class CyberShieldCallScreeningService : CallScreeningService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeOverlayView: View? = null
    private var autoDismissRunnable: Runnable? = null

    override fun onDestroy() {
        removeOverlay()
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onScreenCall(callDetails: Call.Details) {
        val rawNumber = callDetails.handle?.schemeSpecificPart ?: return
        val digitsOnly = rawNumber.replace(Regex("\\D"), "")
        val local10 = if (digitsOnly.length >= 10) digitsOnly.takeLast(10) else digitsOnly
        val normalizedE164 = if (rawNumber.trim().startsWith("+")) {
            "+$digitsOnly"
        } else if (local10.length == 10) {
            "+91$local10"
        } else {
            digitsOnly
        }

        // Respond immediately so the carrier call ring screen is never delayed.
        val response = CallResponse.Builder()
            .setDisallowCall(false)
            .setSkipCallLog(false)
            .setSkipNotification(false)
            .build()
        respondToCall(callDetails, response)

        serviceScope.launch {
            val summary = checkNumberInSupabase(normalizedE164, local10)

            // Forward event to Capacitor MainActivity WebView listener
            val broadcast = Intent(ACTION_INCOMING_CALL).apply {
                setPackage(packageName)
                putExtra(EXTRA_PHONE_NUMBER, summary.normalizedNumber)
                putExtra(EXTRA_CALLER_NAME, summary.callerName)
                putExtra(EXTRA_CATEGORY, summary.category)
                putExtra(EXTRA_REPORT_COUNT, summary.reportCount)
                putExtra(EXTRA_RISK_SCORE, summary.riskScore)
            }
            sendBroadcast(broadcast)

            withContext(Dispatchers.Main) {
                if (canDisplayOverlay()) {
                    showCallerOverlay(summary)
                } else {
                    val text = if (summary.reportCount > 0) {
                        "CyberShield [${summary.riskBadge} ${summary.riskScore}/100]: ${summary.callerName} (${summary.reportCount} reports)"
                    } else {
                        "CyberShield: ${summary.callerName} (${summary.normalizedNumber}) - No reports"
                    }
                    Toast.makeText(applicationContext, text, Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun canDisplayOverlay(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(this)
        } else {
            true
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private fun showCallerOverlay(summary: CallerOverlaySummary) {
        removeOverlay()

        val windowManager = getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return
        val accentHex = when (summary.riskBadge) {
            "FRAUD" -> "#ef4444"
            "SPAM" -> "#f59e0b"
            else -> "#10b981"
        }
        val bgHex = when (summary.riskBadge) {
            "FRAUD" -> "#1b0b12"
            "SPAM" -> "#1d1508"
            else -> "#081726"
        }
        val accentColor = Color.parseColor(accentHex)

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(18).toFloat()
                setColor(Color.parseColor(bgHex))
                setStroke(dp(2), accentColor)
            }
            elevation = dp(12).toFloat()
        }

        // Header Row: Brand + Risk Badge + Close (X)
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        val brandText = TextView(this).apply {
            text = "ZENTRIX CYBERSHIELD"
            setTextColor(Color.parseColor("#94a3b8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
            typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val badgeText = TextView(this).apply {
            text = "${summary.riskBadge} · ${summary.riskScore}/100"
            setTextColor(accentColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
            typeface = Typeface.DEFAULT_BOLD
            setPadding(dp(8), dp(3), dp(8), dp(3))
            background = GradientDrawable().apply {
                cornerRadius = dp(999).toFloat()
                setColor(Color.argb(40, Color.red(accentColor), Color.green(accentColor), Color.blue(accentColor)))
                setStroke(dp(1), accentColor)
            }
        }

        val closeBtn = TextView(this).apply {
            text = "X"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setPadding(dp(10), dp(4), dp(6), dp(4))
            setOnClickListener { removeOverlay() }
        }

        headerRow.addView(brandText)
        headerRow.addView(badgeText)
        headerRow.addView(closeBtn)

        // Caller Name
        val nameText = TextView(this).apply {
            text = summary.callerName
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            typeface = Typeface.DEFAULT_BOLD
            setPadding(0, dp(8), 0, dp(2))
        }

        // Number + Category + Reports
        val metaText = TextView(this).apply {
            text = "${summary.normalizedNumber}  •  ${summary.category}  •  ${summary.reportCount} report(s)"
            setTextColor(Color.parseColor("#cbd5e1"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        }

        card.addView(headerRow)
        card.addView(nameText)
        card.addView(metaText)

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val layoutParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = dp(48)
            horizontalMargin = 0.04f
        }

        try {
            windowManager.addView(card, layoutParams)
            activeOverlayView = card

            // Auto-dismiss after 18 seconds
            val runnable = Runnable { removeOverlay() }
            autoDismissRunnable = runnable
            mainHandler.postDelayed(runnable, 18_000L)
        } catch (_: Exception) {
            activeOverlayView = null
        }
    }

    private fun removeOverlay() {
        autoDismissRunnable?.let { mainHandler.removeCallbacks(it) }
        autoDismissRunnable = null

        val view = activeOverlayView ?: return
        activeOverlayView = null
        try {
            val windowManager = getSystemService(Context.WINDOW_SERVICE) as? WindowManager
            windowManager?.removeView(view)
        } catch (_: Exception) {
            // View already detached
        }
    }

    private fun getSupabaseConfig(): Pair<String, String> {
        val buildUrl = try { BuildConfig.SUPABASE_URL.trim() } catch (_: Exception) { "" }
        val buildKey = try { BuildConfig.SUPABASE_ANON_KEY.trim() } catch (_: Exception) { "" }
        val resUrl = try { getString(R.string.supabase_url).trim() } catch (_: Exception) { "" }
        val resKey = try { getString(R.string.supabase_anon_key).trim() } catch (_: Exception) { "" }
        val url = (if (buildUrl.isNotEmpty()) buildUrl else resUrl).trimEnd('/')
        val key = if (buildKey.isNotEmpty()) buildKey else resKey
        return url to key
    }

    private fun checkNumberInSupabase(normalizedE164: String, local10: String): CallerOverlaySummary {
        val (supabaseUrl, supabaseKey) = getSupabaseConfig()
        if (supabaseUrl.isEmpty() || supabaseKey.isEmpty()) {
            return CallerOverlaySummary(
                normalizedNumber = normalizedE164,
                callerName = "Unknown Caller",
                category = "Configure Supabase Keys",
                riskBadge = "SAFE",
                reportCount = 0,
                riskScore = 20
            )
        }

        var conn: HttpURLConnection? = null
        return try {
            val candidates = listOf(normalizedE164, local10).distinct()
                .joinToString(",") { "\"${it.replace("\"", "")}\"" }
            val encodedIn = URLEncoder.encode("in.($candidates)", "UTF-8")
            val endpoint = "$supabaseUrl/rest/v1/phone_reports?phone_number=$encodedIn&select=caller_name,category"

            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 4000
                readTimeout = 4000
                setRequestProperty("apikey", supabaseKey)
                setRequestProperty("Authorization", "Bearer $supabaseKey")
                setRequestProperty("Accept", "application/json")
            }

            if (conn.responseCode !in 200..299) {
                return CallerOverlaySummary(normalizedE164, "Unknown Caller", "Lookup Unavailable", "SAFE", 0, 20)
            }

            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val array = JSONArray(body)
            if (array.length() == 0) {
                return CallerOverlaySummary(normalizedE164, "Unknown Caller", "No Spam Reports", "SAFE", 0, 15)
            }

            val nameCounts = mutableMapOf<String, Int>()
            val categoryCounts = mutableMapOf<String, Int>()
            var weightedTotal = 0

            for (i in 0 until array.length()) {
                val obj = array.getJSONObject(i)
                val name = obj.optString("caller_name", "Unknown Caller").trim().ifEmpty { "Unknown Caller" }
                val cat = obj.optString("category", "Spam/Telemarketer").trim().ifEmpty { "Spam/Telemarketer" }
                nameCounts[name] = (nameCounts[name] ?: 0) + 1
                categoryCounts[cat] = (categoryCounts[cat] ?: 0) + 1
                weightedTotal += when (cat) {
                    "Safe" -> 5
                    "Spam/Telemarketer" -> 62
                    "Harassment" -> 82
                    "Financial Fraud" -> 94
                    else -> 50
                }
            }

            val count = array.length()
            val score = (weightedTotal.toDouble() / count.toDouble()).toInt().coerceIn(0, 100)
            val badge = when {
                score >= 71 -> "FRAUD"
                score >= 31 -> "SPAM"
                else -> "SAFE"
            }
            CallerOverlaySummary(
                normalizedNumber = normalizedE164,
                callerName = nameCounts.maxByOrNull { it.value }?.key ?: "Unknown Caller",
                category = categoryCounts.maxByOrNull { it.value }?.key ?: "Unverified",
                riskBadge = badge,
                reportCount = count,
                riskScore = score
            )
        } catch (_: Exception) {
            CallerOverlaySummary(normalizedE164, "Unknown Caller", "Offline / Scan Pending", "SAFE", 0, 20)
        } finally {
            conn?.disconnect()
        }
    }

    companion object {
        const val ACTION_INCOMING_CALL = "com.zentrix.cybershield.INCOMING_CALL"
        const val EXTRA_PHONE_NUMBER = "phone_number"
        const val EXTRA_CALLER_NAME = "caller_name"
        const val EXTRA_CATEGORY = "category"
        const val EXTRA_REPORT_COUNT = "report_count"
        const val EXTRA_RISK_SCORE = "risk_score"
    }
}
