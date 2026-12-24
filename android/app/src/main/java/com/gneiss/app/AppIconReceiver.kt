package com.gneiss.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Brings the icon up to date with no app open: at midnight, and after anything
 * that loses or moves the midnight alarm (see the manifest).
 */
class AppIconReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        AppIcon.scheduleMidnight(context)
        AppIcon.refresh(context)
    }
}
