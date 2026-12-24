package com.gneiss.app

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Tells [AppIcon] what the icon depends on: the day the goal was met, whether the
 * vault is still being written, and whether the app is on screen.
 */
@CapacitorPlugin(name = "AppIcon")
class AppIconPlugin : Plugin() {

    override fun load() {
        // A write cut off with an earlier page never reports that it ended.
        AppIcon.saving = false
        AppIcon.scheduleMidnight(context.applicationContext)
    }

    @PluginMethod
    fun update(call: PluginCall) {
        call.getString("doneOn")?.let { AppIcon.markDone(context.applicationContext, it) }
        AppIcon.saving = call.getBoolean("saving", false) == true
        // Does nothing while the app is on screen. It is for saving that ends after
        // the app was left.
        AppIcon.refresh(context.applicationContext)
        call.resolve()
    }

    override fun handleOnStart() {
        AppIcon.appVisible = true
    }

    override fun handleOnStop() {
        AppIcon.appVisible = false
        AppIcon.refresh(context.applicationContext)
    }
}
