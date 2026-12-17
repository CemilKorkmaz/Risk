package com.cemilkorkmaz.risktakip

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.File

/**
 * Tek aktivite: yerel HTTP sunucusundan arayüzü yükleyen WebView.
 * - Dosya seçimi: WebChromeClient.onShowFileChooser ile PDF/JSON içe aktarma
 * - Kalıcı depolama: JavaScript arayüzü (AndroidBridge) -> filesDir/risk_data.json
 */
class MainActivity : Activity() {

    companion object {
        private const val FILE_CHOOSER_REQ = 4107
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
