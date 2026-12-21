package com.cemilkorkmaz.risktakip

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Tek aktivite: yerel HTTP sunucusundan arayüzü yükleyen WebView.
 * - Dosya seçimi: WebChromeClient.onShowFileChooser ile PDF/JSON içe aktarma
 * - Kalıcı depolama: JavaScript arayüzü (AndroidBridge) -> filesDir/risk_data.json
 */
class MainActivity : Activity() {

    companion object {
        private const val FILE_CHOOSER_REQ = 4107
        private const val NOTIF_PERM_REQ = 4108
        private const val EDEVLET_PKG = "tr.gov.turkiye.edevlet.kapisi"
    }

    private lateinit var webView: WebView
    private var server: AssetServer? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val srv = AssetServer(assets)
        srv.isDaemon = true
        srv.start()
        // Port açılana kadar kısa süre bekle
        var waited = 0
        while (srv.port == 0 && waited < 3000) {
            try {
                Thread.sleep(10)
            } catch (e: InterruptedException) {
                break
            }
            waited += 10
        }
        server = srv

        webView = WebView(this)
        setContentView(webView)

        // Android15+/16: hedef SDK36 ile edge-to-edge zorunlu — WebView'i
        // sistem çubukları (durum/Gezinme) ve çentik kadar içeri al.
        // API30 altı: zorunluluk yok, mevcut davranış aynen korunur.
        if (Build.VERSION.SDK_INT >= 30) {
            webView.setOnApplyWindowInsetsListener { v, insets ->
                val mask = android.view.WindowInsets.Type.systemBars() or
                    android.view.WindowInsets.Type.displayCutout()
                val sys = insets.getInsets(mask)
                v.setPadding(sys.left, sys.top, sys.right, sys.bottom)
                insets
            }
            webView.requestApplyInsets()
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            setSupportZoom(false)
            mediaPlaybackRequiresUserGesture = true
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.webViewClient = WebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(
                        Intent.EXTRA_MIME_TYPES,
                        arrayOf("application/pdf", "application/json", "text/plain", "*/*")
                    )
                }
                return try {
                    startActivityForResult(intent, FILE_CHOOSER_REQ)
                    true
                } catch (e: Exception) {
                    filePathCallback = null
                    false
                }
            }
        }

        webView.addJavascriptInterface(Bridge(), "AndroidBridge")
        webView.loadUrl("http://127.0.0.1:${srv.port}/")
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == FILE_CHOOSER_REQ) {
            val cb = filePathCallback ?: return
            filePathCallback = null
            val uri = if (resultCode == RESULT_OK) data?.data else null
            if (uri != null) {
                cb.onReceiveValue(arrayOf(uri))
            } else {
                cb.onReceiveValue(null)
            }
        }
    }

    /** WebView -> yerel dosya köprüsü */
    inner class Bridge {
        @JavascriptInterface
        fun saveData(json: String): Boolean {
            return try {
                File(filesDir, "risk_data.json").writeText(json, Charsets.UTF_8)
                true
            } catch (e: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun loadData(): String {
            return try {
                val f = File(filesDir, "risk_data.json")
                if (f.exists()) f.readText(Charsets.UTF_8) else ""
            } catch (e: Exception) {
                ""
            }
        }

        /**
         * Harici turkiye.gov.tr bağlantısını açar.
         * Önce e-Devlet Kapısı uygulaması sayfayı alabiliyorsa onda açar,
         * değilse tarayıcıya düşer. Yalnızca turkiye.gov.tr alanındaki
         * https bağlantıları kabul edilir.
         */
        @JavascriptInterface
        fun openUrl(url: String): Boolean {
            val uri = try {
                Uri.parse(url)
            } catch (e: Exception) {
                return false
            }
            val host = uri.host ?: return false
            if (uri.scheme != "https") return false
            if (host != "turkiye.gov.tr" && !host.endsWith(".turkiye.gov.tr")) return false
            // 1) e-Devlet Kapısı uygulaması yüklü ve bu URL'yi sahipleniyorsa
            val appIntent = Intent(Intent.ACTION_VIEW, uri)
            appIntent.setPackage(EDEVLET_PKG)
            val appOpened = try {
                startActivity(appIntent)
                true
            } catch (e: Exception) {
                false
            }
            if (appOpened) return true
            // 2) uygulama yoksa / sayfayı alamıyorsa tarayıcıda aç
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
                true
            } catch (e: Exception) {
                false
            }
        }

        /**
         * Rapor hatırlatıcısını kaydeder/planlar.
         * Girdi: {count: 0|1|2, days: [7,17], time: "09:00"}
         * Dönen: "ok" | "izin" (Android 13+ bildirim izni istendi) | "kapali" | "hata"
         */
        @JavascriptInterface
        fun setReminder(json: String): String {
            return try {
                val o = JSONObject(json)
                val count = o.optInt("count", 0)
                if (count < 1) {
                    Reminder.cancelMonthly(this@MainActivity)
                    Reminder.clear(this@MainActivity)
                    return "kapali"
                }
                val mode = if (o.optString("mode") == "custom") "custom" else "friday"
                val arr = o.optJSONArray("days")
                val days = (0 until (arr?.length() ?: 0)).mapNotNull { i ->
                    val d = arr!!.optInt(i, -1)
                    if (d in 1..31) d else null
                }
                if (mode == "custom" && days.isEmpty()) return "hata"
                val out = JSONObject()
                out.put("mode", mode)
                out.put("count", count)
                out.put("days", JSONArray(days))
                out.put("time", o.optString("time", "09:00"))
                Reminder.save(this@MainActivity, out.toString())
                Reminder.scheduleAll(this@MainActivity)
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
                    PackageManager.PERMISSION_GRANTED
                ) {
                    runOnUiThread {
                        requestPermissions(
                            arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),
                            NOTIF_PERM_REQ
                        )
                    }
                    return "izin"
                }
                "ok"
            } catch (e: Exception) {
                "hata"
            }
        }

        /**
         * Gecikmeli borç hatırlatıcısı: rapor yükleme anından 5 gün sonrasına
         * tek seferlik bildirim kurar. amount <= 0 ise bekleyeni iptal eder
         * (rapor başına en fazla 1 bildirim).
         * Dönen: "ok" | "iptal" | "izin" | "hata"
         */
        @JavascriptInterface
        fun setOverdueReminder(json: String): String {
            return try {
                val o = JSONObject(json)
                val amount = o.optDouble("amount", 0.0)
                if (!(amount > 0)) {
                    Reminder.cancelOverdue(this@MainActivity)
                    Reminder.clearOverdue(this@MainActivity)
                    return "iptal"
                }
                val triggerAt = System.currentTimeMillis() + 5L * 24 * 60 * 60 * 1000
                val res = Reminder.scheduleOverdue(this@MainActivity, amount, triggerAt)
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
                    PackageManager.PERMISSION_GRANTED
                ) {
                    runOnUiThread {
                        requestPermissions(
                            arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),
                            NOTIF_PERM_REQ
                        )
                    }
                    return "izin"
                }
                res
            } catch (e: Exception) {
                "hata"
            }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == NOTIF_PERM_REQ) {
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED
            Toast.makeText(
                this,
                if (granted) "Bildirimler açıldı ✓" else "Bildirim izni verilmedi",
                Toast.LENGTH_SHORT
            ).show()
            if (granted) Reminder.scheduleAll(this)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        // Uygulama içi geri: önce modal/sekmeyi kapat, değilse arka plana al
        try {
            webView.evaluateJavascript(
                "window.__onBack ? String(!!window.__onBack()) : 'false'"
            ) { result ->
                runOnUiThread {
                    if (result != "'true'") {
                        moveTaskToBack(true)
                    }
                }
            }
        } catch (e: Exception) {
            moveTaskToBack(true)
        }
    }

    override fun onDestroy() {
        try {
            server?.shutdown()
        } catch (e: Exception) {
        }
        try {
            webView.destroy()
        } catch (e: Exception) {
        }
        super.onDestroy()
    }
}
