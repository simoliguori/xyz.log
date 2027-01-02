package dev.simol.xyzlog

import android.app.Application
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.link.LinkService
import dev.simol.xyzlog.notify.NotificationScheduler
import dev.simol.xyzlog.widget.Fold
import dev.simol.xyzlog.widget.WidgetSound
import dev.simol.xyzlog.widget.Widgets

/** Keeps widgets and reminders in step with [TrackerStore], whoever woke the process. */
class App : Application() {
    override fun onCreate() {
        super.onCreate()
        TrackerStore.addListener { keys, _ ->
            if ("todo" in keys) Fold.changed()
            Widgets.repaint(this)
            NotificationScheduler.scheduleNext(this)
            // the end of the day may have been changed on another device
            if ("habits" in keys) Widgets.scheduleNextDay(this)
        }
        LinkService.startIfEnabled(this)
        WidgetSound.warm(this, "press", "complete", "uncomplete", "tapComplete", "tapUncomplete", "bad", "badUndo", "tapBad", "tapBadUndo", *WidgetSound.STEPS)
    }
}
