package dev.simol.xyzlog.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dev.simol.xyzlog.link.LinkService
import dev.simol.xyzlog.widget.Widgets

/** Brings reminders, widgets and the link to the PC back after a reboot or an app update. The
    widgets may have woken the process first, when Android didn't let the link start: now it does. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            LinkService.startIfEnabled(context)
            NotificationScheduler.scheduleNext(context)
            Widgets.refreshAll(context)
        }
    }
}
