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
import java.util.Locale

/**
 * Rapor hatırlatıcıları.
 *
 * Aylık bildirim (reminder.json):
 * - mode=friday (varsayılan): ayın 1. ve 3. haftasının cuması
 * - mode=custom: days alanındaki ay günleri
 * Her açılışta / yeniden başlatmada / güncellemede scheduleAll ile yeniden kurulur.
 *
 * Gecikmeli borç bildirimi (overdue.json): rapor yüklendiğinde gecikmeli borç
 * varsa 5 gün sonrasına kurulan TEK SEFERLİK alarm; yangından sonra dosya
 * silinir (rapor başına en fazla 1 bildirim).
 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                Reminder.scheduleAll(context)
                Reminder.rescheduleOverdue(context)
            }
            Reminder.ACTION_OVERDUE -> {
                val amount = intent.getDoubleExtra("amount", 0.0)
                Reminder.showOverdue(context, amount)
                Reminder.clearOverdue(context)
            }
            else -> {
                // Aylık hatırlatıcı yangısı
                Reminder.showNotification(context)
                Reminder.scheduleAll(context)
            }
        }
    }
}

object Reminder {
    const val CHANNEL_ID = "risk_hatirlatici"
    const val ACTION_OVERDUE = "com.cemilkorkmaz.risktakip.OVERDUE_FIRE"
    private const val FILE_NAME = "reminder.json"
    private const val OVERDUE_FILE = "overdue.json"
    private const val ACTION_FIRE = "com.cemilkorkmaz.risktakip.REMINDER_FIRE"
    private const val NOTIF_ID = 710
    private const val OVERDUE_NOTIF_ID = 711
    private const val FRIDAY_1_CODE = 501
    private const val FRIDAY_3_CODE = 502
    private const val OVERDUE_CODE = 901

    data class Config(val mode: String, val count: Int, val days: List<Int>, val time: String)

    fun file(context: Context): File = File(context.filesDir, FILE_NAME)

    private fun overdueFile(context: Context): File = File(context.filesDir, OVERDUE_FILE)

    fun load(context: Context): Config? {
        return try {
            val f = file(context)
            if (!f.exists()) return null
            val o = JSONObject(f.readText(Charsets.UTF_8))
            val arr = o.optJSONArray("days")
            val days = (0 until (arr?.length() ?: 0)).mapNotNull { i ->
                val d = arr!!.optInt(i, -1)
                if (d in 1..31) d else null
            }
            // Eski dosyada mode yok: gün varsa custom, yoksa friday
            val mode = when {
                o.optString("mode") == "custom" -> "custom"
                o.optString("mode") == "friday" -> "friday"
                days.isNotEmpty() -> "custom"
                else -> "friday"
            }
            val count = if (o.optInt("count", -1) in 0..2) o.optInt("count") else maxOf(days.size, 1)
            Config(mode, count, days, o.optString("time", "09:00"))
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

    /** Kayıtlı aylık tüm olası slotları iptal edip aktif olanları kurar. */
    fun scheduleAll(context: Context) {
        val cfg = load(context) ?: return
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        cancelMonthly(context, am)
        val parts = cfg.time.split(":")
        val hh = parts.getOrNull(0)?.toIntOrNull() ?: 9
        val mm = parts.getOrNull(1)?.toIntOrNull() ?: 0
        if (cfg.mode == "friday") {
            nextFriday(1, hh, mm)?.let { setAlarm(am, context, ACTION_FIRE + "f1", FRIDAY_1_CODE, it) }
            if (cfg.count >= 2) {
                nextFriday(3, hh, mm)?.let { setAlarm(am, context, ACTION_FIRE + "f2", FRIDAY_3_CODE, it) }
            }
        } else {
            for (day in cfg.days) {
                nextDay(day, hh, mm)?.let { setAlarm(am, context, ACTION_FIRE + day, day, it) }
            }
        }
    }

    fun cancelMonthly(context: Context) {
        cancelMonthly(context, context.getSystemService(Context.ALARM_SERVICE) as AlarmManager)
    }

    private fun cancelMonthly(context: Context, am: AlarmManager) {
        for (day in 1..31) {
            try { am.cancel(pending(context, ACTION_FIRE + day, day)) } catch (e: Exception) { /* yoksay */ }
        }
        try { am.cancel(pending(context, ACTION_FIRE + "f1", FRIDAY_1_CODE)) } catch (e: Exception) { /* yoksay */ }
        try { am.cancel(pending(context, ACTION_FIRE + "f2", FRIDAY_3_CODE)) } catch (e: Exception) { /* yoksay */ }
    }

    private fun pending(context: Context, action: String, code: Int): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java).setAction(action)
        return PendingIntent.getBroadcast(
            context, code, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun setAlarm(am: AlarmManager, context: Context, action: String, code: Int, at: Long) {
        try { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context, action, code)) }
        catch (e: Exception) { /* yoksay */ }
    }

    /** Ayın n. cumasının (1 → 1-7, 3 → 15-21) gelecek zaman damgası. */
    private fun nextFriday(week: Int, hh: Int, mm: Int): Long? {
        val now = Calendar.getInstance()
        for (off in 0..3) {
            val base = Calendar.getInstance()
            base.timeInMillis = now.timeInMillis
            base.add(Calendar.MONTH, off)
            val y = base.get(Calendar.YEAR)
            val m = base.get(Calendar.MONTH)
            val firstOfMonth = Calendar.getInstance()
            firstOfMonth.clear()
            firstOfMonth.set(y, m, 1)
            val dow = firstOfMonth.get(Calendar.DAY_OF_WEEK) // 1=Pazar … 7=Cumartesi
            val firstFri = 1 + ((Calendar.FRIDAY - dow + 7) % 7)
            val day = firstFri + (week - 1) * 14
            val cand = Calendar.getInstance()
            cand.clear()
            cand.set(y, m, day, hh, mm, 0)
            if (cand.timeInMillis > now.timeInMillis) return cand.timeInMillis
        }
        return null
    }

    /** Bu ayın 'day'i saati geçmediyse bu ay, geçtiyse sonraki geçerli ay. */
    private fun nextDay(day: Int, hh: Int, mm: Int): Long? {
        val now = Calendar.getInstance()
        for (off in 0..3) {
            val base = Calendar.getInstance()
            base.timeInMillis = now.timeInMillis
            base.add(Calendar.MONTH, off)
            val y = base.get(Calendar.YEAR)
            val m = base.get(Calendar.MONTH)
            val cand = Calendar.getInstance()
            cand.clear()
            cand.set(y, m, day, hh, mm, 0)
            if (cand.get(Calendar.MONTH) != m) continue // o ayda böyle bir gün yok (ör. 31'i)
            if (cand.timeInMillis > now.timeInMillis) return cand.timeInMillis
        }
        return null
    }

    /* ---------- gecikmeli borç: tek seferlik ---------- */

    fun scheduleOverdue(context: Context, amount: Double, triggerAt: Long): String {
        if (amount <= 0.0) {
            cancelOverdue(context)
            clearOverdue(context)
            return "iptal"
        }
        try {
            val o = JSONObject()
            o.put("amount", amount)
            o.put("triggerAt", triggerAt)
            overdueFile(context).writeText(o.toString(), Charsets.UTF_8)
        } catch (e: Exception) { /* yoksay */ }
        setOverdueAlarm(context, triggerAt, amount)
        return "ok"
    }

    private fun setOverdueAlarm(context: Context, triggerAt: Long, amount: Double) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, ReminderReceiver::class.java)
            .setAction(ACTION_OVERDUE)
            .putExtra("amount", amount)
        val pi = PendingIntent.getBroadcast(
            context, OVERDUE_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        try { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi) }
        catch (e: Exception) { /* yoksay */ }
    }

    fun cancelOverdue(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, ReminderReceiver::class.java).setAction(ACTION_OVERDUE)
        val pi = PendingIntent.getBroadcast(
            context, OVERDUE_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        try { am.cancel(pi) } catch (e: Exception) { /* yoksay */ }
    }

    fun clearOverdue(context: Context) {
        try { overdueFile(context).delete() } catch (e: Exception) { /* yoksay */ }
    }

    /** Cihaz yeniden başladıysa bekleyen gecikmeli borç bildirimini yeniden kurar. */
    fun rescheduleOverdue(context: Context) {
        try {
            val f = overdueFile(context)
            if (!f.exists()) return
            val o = JSONObject(f.readText(Charsets.UTF_8))
            val amount = o.optDouble("amount", 0.0)
            val at = o.optLong("triggerAt", 0L)
            if (amount > 0.0 && at > 0L) setOverdueAlarm(context, at, amount)
            else clearOverdue(context)
        } catch (e: Exception) {
            clearOverdue(context)
        }
    }

    /* ---------- bildirimler ---------- */

    private fun ensureChannel(nm: NotificationManager) {
        if (Build.VERSION.SDK_INT >= 26) {
            val ch = NotificationChannel(
                CHANNEL_ID, "Rapor Hatırlatıcısı", NotificationManager.IMPORTANCE_DEFAULT
            )
            ch.description = "Aylık Risk Merkezi Raporu hatırlatıcısı"
            nm.createNotificationChannel(ch)
        }
    }

    private fun baseBuilder(context: Context, title: String, text: String): Notification.Builder {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureChannel(nm)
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
        return builder
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(pi)
            .setAutoCancel(true)
    }

    fun showNotification(context: Context) {
        try {
            val n = baseBuilder(
                context,
                "Risk Raporu Hatırlatıcısı",
                "Risk raporunuzu çıkarınız — e-Devlet Risk Merkezi Raporu başvurusu."
            ).build()
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIF_ID, n)
        } catch (e: Exception) {
            // Bildirim izni yoksa sessizce yoksay
        }
    }

    fun showOverdue(context: Context, amount: Double) {
        try {
            val tl = String.format(Locale.forLanguageTag("tr-TR"), "%,.2f TL", amount)
            val n = baseBuilder(
                context,
                "Gecikmeli Borç Hatırlatıcısı",
                "Gecikmeli borcunuzu ödemeyi unutmayın — borcunuz: $tl"
            ).build()
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(OVERDUE_NOTIF_ID, n)
        } catch (e: Exception) {
            // Bildirim izni yoksa sessizce yoksay
        }
    }
}
