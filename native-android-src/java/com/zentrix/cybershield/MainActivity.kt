package com.zentrix.cybershield

import android.app.role.RoleManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.activity.result.contract.ActivityResultContracts
import com.getcapacitor.BridgeActivity
import org.json.JSONObject

class MainActivity : BridgeActivity() {

    private val roleRequestLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { /* Role dialog closed */ }

    private val incomingCallReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != CyberShieldCallScreeningService.ACTION_INCOMING_CALL) return

            val payload = JSONObject().apply {
                put("phoneNumber", intent.getStringExtra(CyberShieldCallScreeningService.EXTRA_PHONE_NUMBER) ?: "")
                put("callerName", intent.getStringExtra(CyberShieldCallScreeningService.EXTRA_CALLER_NAME) ?: "Unknown Caller")
                put("category", intent.getStringExtra(CyberShieldCallScreeningService.EXTRA_CATEGORY) ?: "Unknown")
                put("reportCount", intent.getIntExtra(CyberShieldCallScreeningService.EXTRA_REPORT_COUNT, 0))
                put("riskScore", intent.getIntExtra(CyberShieldCallScreeningService.EXTRA_RISK_SCORE, 0))
            }

            val jsPayload = JSONObject.quote(payload.toString())
            bridge?.webView?.post {
                bridge?.webView?.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('zentrix:incoming-call', { detail: JSON.parse($jsPayload) }));",
                    null
                )
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        bridge?.webView?.addJavascriptInterface(AndroidBridge(), "AndroidBridge")
    }

    override fun onResume() {
        super.onResume()
        val filter = IntentFilter(CyberShieldCallScreeningService.ACTION_INCOMING_CALL)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(incomingCallReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(incomingCallReceiver, filter)
        }
    }

    override fun onPause() {
        super.onPause()
        try {
            unregisterReceiver(incomingCallReceiver)
        } catch (_: IllegalArgumentException) {
            // Already unregistered
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun isCallScreeningRoleHeld(): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = getSystemService(Context.ROLE_SERVICE) as? RoleManager
                roleManager?.isRoleHeld(RoleManager.ROLE_CALL_SCREENING) == true
            } else {
                false
            }
        }

        @JavascriptInterface
        fun requestCallScreeningRole() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = getSystemService(Context.ROLE_SERVICE) as? RoleManager ?: return
                if (roleManager.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING) &&
                    !roleManager.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)
                ) {
                    val intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING)
                    runOnUiThread { roleRequestLauncher.launch(intent) }
                }
            }
        }

        @JavascriptInterface
        fun canDrawOverlays(): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Settings.canDrawOverlays(this@MainActivity)
            } else {
                true
            }
        }

        @JavascriptInterface
        fun requestOverlayPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this@MainActivity)) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:$packageName")
                )
                runOnUiThread { startActivity(intent) }
            }
        }

        @JavascriptInterface
        fun onCallerResolved(jsonResult: String) {
            if (jsonResult.isBlank()) return
        }
    }
}
