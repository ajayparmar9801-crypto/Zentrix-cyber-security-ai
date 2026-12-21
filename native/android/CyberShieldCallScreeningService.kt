package com.zentrix.cybershield

import android.content.Intent
import android.telecom.Call
import android.telecom.CallScreeningService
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

data class CallerLookupSummary(
    val normalizedNumber: String,
    val callerName: String,
    val category: String,
    val reportCount: Int,
    val riskScore: Int
)

/**
 * Native Android CallScreeningService for Zentrix CyberShield AI.
 *
 * Credentials are injected at build time via BuildConfig.SUPABASE_URL and
 * BuildConfig.SUPABASE_ANON_KEY (never hardcoded in source).
 */
class CyberShieldCallScreeningService : CallScreeningService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onDestroy() {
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

        // Respond promptly to avoid delaying the incoming call ring screen.
        val response = CallResponse.Builder()
            .setDisallowCall(false)
            .setSkipCallLog(false)
            .setSkipNotification(false)
            .build()
        respondToCall(callDetails, response)

        serviceScope.launch {
            val summary = checkNumberInSupabase(normalizedE164, local10)

            // Forward incoming call event to Capacitor MainActivity / WebView bridge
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
                val badge = when {
                    summary.riskScore >= 71 -> "HIGH RISK SPAM"
                    summary.riskScore >= 31 -> "SUSPICIOUS"
                    else -> "SAFE / LOW RISK"
                }
                val message = if (summary.reportCount > 0) {
                    "CyberShield [$badge ${summary.riskScore}/100]: ${summary.callerName} (${summary.category}) - ${summary.reportCount} report(s)"
                } else {
                    "CyberShield: ${summary.callerName} (${summary.normalizedNumber}) - No spam reports yet"
                }
                Toast.makeText(applicationContext, message, Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun checkNumberInSupabase(normalizedE164: String, local10: String): CallerLookupSummary {
        val supabaseUrl = BuildConfig.SUPABASE_URL.trim().trimEnd('/')
        val supabaseKey = BuildConfig.SUPABASE_ANON_KEY.trim()

        if (supabaseUrl.isEmpty() || supabaseKey.isEmpty()) {
            return CallerLookupSummary(
                normalizedNumber = normalizedE164,
                callerName = "Unknown Caller",
                category = "Configure Supabase Keys",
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

            val code = conn.responseCode
            if (code !in 200..299) {
                return CallerLookupSummary(normalizedE164, "Unknown Caller", "Lookup Unavailable", 0, 20)
            }

            val responseText = conn.inputStream.bufferedReader().use { it.readText() }
            val jsonArray = JSONArray(responseText)
            if (jsonArray.length() == 0) {
                return CallerLookupSummary(normalizedE164, "Unknown Caller", "No Reports", 0, 18)
            }

            val nameCounts = mutableMapOf<String, Int>()
            val categoryCounts = mutableMapOf<String, Int>()
            var weightedRiskTotal = 0

            for (i in 0 until jsonArray.length()) {
                val obj = jsonArray.getJSONObject(i)
                val name = obj.optString("caller_name", "Unknown Caller").trim().ifEmpty { "Unknown Caller" }
                val cat = obj.optString("category", "Spam/Telemarketer").trim().ifEmpty { "Spam/Telemarketer" }
                nameCounts[name] = (nameCounts[name] ?: 0) + 1
                categoryCounts[cat] = (categoryCounts[cat] ?: 0) + 1
                weightedRiskTotal += when (cat) {
                    "Safe" -> 5
                    "Spam/Telemarketer" -> 62
                    "Harassment" -> 82
                    "Financial Fraud" -> 94
                    else -> 50
                }
            }

            val topName = nameCounts.maxByOrNull { it.value }?.key ?: "Unknown Caller"
            val dominantCategory = categoryCounts.maxByOrNull { it.value }?.key ?: "Spam/Telemarketer"
            val count = jsonArray.length()
            val score = (weightedRiskTotal.toDouble() / count.toDouble()).toInt().coerceIn(0, 100)

            CallerLookupSummary(
                normalizedNumber = normalizedE164,
                callerName = topName,
                category = dominantCategory,
                reportCount = count,
                riskScore = score
            )
        } catch (_: Exception) {
            CallerLookupSummary(
                normalizedNumber = normalizedE164,
                callerName = "Unknown Caller",
                category = "Offline / Scan Pending",
                reportCount = 0,
                riskScore = 20
            )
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
