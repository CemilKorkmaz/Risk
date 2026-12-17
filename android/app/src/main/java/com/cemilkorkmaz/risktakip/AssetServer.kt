package com.cemilkorkmaz.risktakip

import android.content.res.AssetManager
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Salt-okunur yerel HTTP sunucusu: assets/ içeriğini 127.0.0.1 üzerinden servis eder.
 * WebView, http://127.0.0.1:port/ adresinden uygulamayı yükler; böylece
 * worker, fetch ve localStorage gibi web API'leri normal şekilde çalışır.
 */
class AssetServer(private val assets: AssetManager) : Thread("asset-server") {

    @Volatile
    var port: Int = 0
        private set

    private var serverSocket: ServerSocket? = null
    private val running = AtomicBoolean(true)
    private val pool = Executors.newCachedThreadPool { r ->
        Thread(r, "asset-http").apply { isDaemon = true }
    }

    override fun run() {
        try {
            val ss = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
            serverSocket = ss
            port = ss.localPort
            while (running.get()) {
                try {
                    val socket = ss.accept()
                    pool.execute {
                        try {
                            handle(socket)
                        } catch (e: Exception) {
                            try {
                                socket.close()
                            } catch (ignored: Exception) {
                            }
                        }
                    }
                } catch (e: Exception) {
                    if (!running.get()) break
                }
            }
        } catch (e: Exception) {
            // sunucu başlatılamadı — MainActivity WebView'i yine de yüklemeyi deneyecek
        }
    }

    fun shutdown() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (e: Exception) {
        }
        pool.shutdownNow()
    }

    private fun handle(socket: Socket) {
        socket.use { s ->
            s.soTimeout = 15000
            val input = s.getInputStream().bufferedReader(Charsets.ISO_8859_1)
            val requestLine = input.readLine() ?: return
            // başlıkları tüket (boş satıra kadar)
            var line = input.readLine()
            while (line != null && line.isNotEmpty()) {
                line = input.readLine()
            }

            val parts = requestLine.split(" ")
            if (parts.size < 2) return
            val method = parts[0].uppercase()
            val rawPath = parts[1].substringBefore('?')
            val decoded = try {
                URLDecoder.decode(rawPath, "UTF-8")
            } catch (e: Exception) {
                rawPath
            }
            val rel = decoded.removePrefix("/")
            val assetPath = if (rel.isEmpty()) "index.html" else rel
            if (assetPath.contains("..")) {
                writeResponse(s, method, 404, "text/plain; charset=utf-8", "Not Found".toByteArray())
                return
            }

            val bytes = try {
                assets.open(assetPath).use { it.readBytes() }
            } catch (e: Exception) {
                null
            }

            if (bytes == null) {
                writeResponse(s, method, 404, "text/plain; charset=utf-8", "Not Found".toByteArray())
            } else {
                writeResponse(s, method, 200, mimeFor(assetPath), bytes)
            }
        }
    }

    private fun writeResponse(
        s: Socket,
        method: String,
        code: Int,
        mime: String,
        body: ByteArray
    ) {
        val status = when (code) {
            200 -> "200 OK"
            else -> "$code Not Found"
        }
        val header = "HTTP/1.1 $status\r\n" +
            "Content-Type: $mime\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Cache-Control: no-cache\r\n" +
            "Connection: close\r\n" +
            "\r\n"
        val out = s.getOutputStream()
        out.write(header.toByteArray(Charsets.ISO_8859_1))
        if (!method.equals("HEAD", ignoreCase = true)) {
            out.write(body)
        }
        out.flush()
    }

    private fun mimeFor(path: String): String {
        val ext = path.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "html", "htm" -> "text/html; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "js", "mjs" -> "text/javascript; charset=utf-8"
            "json" -> "application/json; charset=utf-8"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            "woff" -> "font/woff"
            "ttf" -> "font/ttf"
            "pdf" -> "application/pdf"
            "txt" -> "text/plain; charset=utf-8"
            else -> "application/octet-stream"
        }
    }
}
