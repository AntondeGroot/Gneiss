package com.gneiss.app

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import java.util.Calendar
import java.util.Locale

/**
 * The launcher icon: a cracked stone until the day's session is finished, a whole
 * one after.
 *
 * Android cannot redraw an icon, only choose between launcher entries, so the
 * manifest declares an alias for each and this enables one of them. What is
 * remembered is the *day* the goal was met rather than a yes or no, which is what
 * lets the icon crack again overnight without the app being opened.
 */
object AppIcon {
    private const val PREFERENCES = "app-icon"
    private const val DONE_ON = "doneOn"
    private const val CRACKED = "CrackedIcon"
    private const val WHOLE = "WholeIcon"

    /** Whether the app is on screen, where swapping could close it. */
    @Volatile
    var appVisible = false

    /**
     * Whether the vault is being written to. Swapping can close the app, and would
     * take the write down with it.
     */
    @Volatile
    var saving = false

    fun markDone(context: Context, day: String) {
        preferences(context).edit().putString(DONE_ON, day).apply()
    }

    /**
     * Shows the icon today calls for, unless the app is in use or still saving — it
     * is asked again when the app is left, and when the saving is done.
     */
    fun refresh(context: Context) {
        if (appVisible || saving || anotherAppIsOnTop(context)) return

        val done = preferences(context).getString(DONE_ON, null) == localDay(Calendar.getInstance())
        show(context, if (done) WHOLE else CRACKED, if (done) CRACKED else WHOLE)
    }

    /** Asks for a refresh just after midnight, or when the phone next wakes. */
    fun scheduleMidnight(context: Context) {
        val intent = PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, AppIconReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        alarms.set(AlarmManager.RTC, nextMidnight(Calendar.getInstance()), intent)
    }

    /**
     * Whether something Gneiss opened, such as the folder picker, is on top of it.
     * Gneiss is then off screen but not left, and closing its task would take the
     * other screen down with it.
     */
    private fun anotherAppIsOnTop(context: Context): Boolean {
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        return manager.appTasks.any { task ->
            val top = task.taskInfo?.topActivity
            top != null && top.packageName != context.packageName
        }
    }

    private fun show(context: Context, wanted: String, other: String) {
        val packages = context.packageManager
        val on = ComponentName(context, "com.gneiss.app.$wanted")
        val off = ComponentName(context, "com.gneiss.app.$other")
        if (isEnabled(packages, on, wanted) && !isEnabled(packages, off, other)) return

        val enabled = PackageManager.COMPONENT_ENABLED_STATE_ENABLED
        val disabled = PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        val keepRunning = PackageManager.DONT_KILL_APP
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packages.setComponentEnabledSettings(
                listOf(
                    PackageManager.ComponentEnabledSetting(on, enabled, keepRunning),
                    PackageManager.ComponentEnabledSetting(off, disabled, keepRunning)
                )
            )
        } else {
            // On before off: with neither enabled, a launcher may drop the icon.
            packages.setComponentEnabledSetting(on, enabled, keepRunning)
            packages.setComponentEnabledSetting(off, disabled, keepRunning)
        }
    }

    private fun isEnabled(packages: PackageManager, component: ComponentName, name: String) =
        when (packages.getComponentEnabledSetting(component)) {
            PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
            // Never swapped yet, so the manifest decides: cracked is on.
            PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> name == CRACKED
            else -> false
        }

    private fun preferences(context: Context) =
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
}

/** The calendar day as `YYYY-MM-DD`, as `localDate` in clock.service.ts writes it. */
internal fun localDay(at: Calendar): String = String.format(
    Locale.ROOT,
    "%04d-%02d-%02d",
    at.get(Calendar.YEAR),
    at.get(Calendar.MONTH) + 1,
    at.get(Calendar.DAY_OF_MONTH)
)

/** The start of the next local day. A day is added, not 24 hours, for clock changes. */
internal fun nextMidnight(from: Calendar): Long = (from.clone() as Calendar).run {
    add(Calendar.DAY_OF_MONTH, 1)
    set(Calendar.HOUR_OF_DAY, 0)
    set(Calendar.MINUTE, 0)
    set(Calendar.SECOND, 0)
    set(Calendar.MILLISECOND, 0)
    timeInMillis
}
