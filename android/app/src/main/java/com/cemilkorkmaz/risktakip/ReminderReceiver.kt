package com.cemilkorkmaz.risktakip

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject
import java.io.File
import java.util.Calendar

/**
 * Aylık rapor hatırlatıcısı.
 * - ReminderReceiver: alarm tetiklenince bildirim gösterir ve bir sonraki ay için
 *   alarmı yeniden kurar; cihaz yeniden başlatıldığında / uygulama güncellendiğinde
 *   kayıtlı ayarlardan planlamayı yeniler.
 * - Reminder: ayar dosyası (filesDir/reminder.json) + AlarmManager planlaması.
 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                Reminder.scheduleAll(context)
            }
            else -> {
                Reminder.showNotification(context)
                // Bir sonraki ay için tazele
                Reminder.scheduleAll(context)
            }
        }
    }
}

object Reminder {
    const val CHANNEL_ID = "risk_hatirlatici"
    private const val FILE_NAME = "reminder.json"
    private const val ACTION_FIRE = "com.cemilkorkmaz.risktakip.REMINDER_FIRE"
    private const val NOTIF_ID = 710

    data class Config(val days: List<Int>, val time: String)

    fun file(context: Context): File = File(context.filesDir, FILE_NAME)

    fun load(context: Context): Config? {
        return try {
            val f = file(context)
            if (!f.exists()) return null
            val o = JSONObject(f.readText(Charsets.UTF_8))
            val arr = o.optJSONArray("days") ?: return null
            val days = (0 until arr.length()).mapNotNull { i ->
                val d = arr.optInt(i, -1)
                if (d in 1..31) d else null
            }
            if (days.isEmpty()) null
            else Config(days, o.optString("time", "09:00"))
        } catch (e: Exception) {
            null
        }
    }

    fun save(context: Context, json: String) {
        try { file(context).writeText(json, Charsets.UTF_8) } catch (e: Exception) { /* yoksay */ }
    }

    fun clear(context: Context) {
        try { file(context).delete() } catch (e: Exception) { /* yoksay */ }
    }

    /** Kayıtlı tüm günler için bir sonraki geçerli zamanı kurar (idempotent). */
    fun scheduleAll(context: Context) {
        val cfg = load(context) ?: return
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        for (day in cfg.days) {
            val at = nextTrigger(day, cfg.time) ?: continue
            try {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pendingIntent(context, day))
            } catch (e: Exception) { /* yoksay */ }
        }
    }

    fun cancelAll(context: Context, days: List<Int>) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        for (day in days) {
            try { am.cancel(pendingIntent(context, day)) } catch (e: Exception) { /* yoksay */ }
        }
    }

    private fun pendingIntent(context: Context, day: Int): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java).setAction(ACTION_FIRE + day)
        return PendingIntent.getBroadcast(
            context, day, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /**
     * 'day' ayının saati henüz geçmediyse bu ay, geçtiyse bir sonraki geçerli ay.
     * 31 gibi olmayan günler (ör. Şubat) o aydan atlanır.
     */
    private fun nextTrigger(day: Int, time: String): Long? {
        val parts = time.split(":")
        val hh = parts.getOrNull(0)?.toIntOrNull() ?: 9
        val mm = parts.getOrNull(1)?.toIntOrNull() ?: 0
        val now = Calendar.getInstance()
        for (offset in 0..3) {
            val base = Calendar.getInstance()
            base.timeInMillis = now.timeInMillis
            base.add(Calendar.MONTH, offset)
            val y = base.get(Calendar.YEAR)
            val m = base.get(Calendar.MONTH)
            val cand = Calendar.getInstance()
            cand.clear()
            cand.set(y, m, day, hh, mm, 0)
            if (cand.get(Calendar.MONTH) != m) continue // bu ayda böyle bir gün yok
            if (cand.timeInMillis > now.timeInMillis) return cand.timeInMillis
        }
        return null
    }

    fun showNotification(context: Context) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= 26) {
                val ch = NotificationChannel(
                    CHANNEL_ID, "Rapor Hatırlatıcısı", NotificationManager.IMPORTANCE_DEFAULT
                )
                ch.description = "Aylık Risk Merkezi Raporu hatırlatıcısı"
                nm.createNotificationChannel(ch)
            }
            val content = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pi = PendingIntent.getActivity(
                context, 0, content,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            @Suppress("DEPRECATION")
            val builder =
                if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL_ID)
                else Notification.Builder(context)
            val n = builder
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Risk Raporu Hatırlatıcısı")
                .setContentText("Risk raporunuzu çıkarınız — e-Devlet Risk Merkezi Raporu başvurusu.")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build()
            nm.notify(NOTIF_ID, n)
        } catch (e: Exception) {
            // Bildirim izni yoksa sessizce yoksay
        }
    }
}
