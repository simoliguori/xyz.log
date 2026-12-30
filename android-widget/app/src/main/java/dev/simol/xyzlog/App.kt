package dev.simol.xyzlog

import android.app.Application
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.link.LinkService
import dev.simol.xyzlog.notify.NotificationScheduler
import dev.simol.xyzlog.widget.WidgetSound
import dev.simol.xyzlog.widget.Widgets

/** Keeps widgets and reminders in step with [TrackerStore], whoever woke the process. */
class App : Application() {
    override fun onCreate() {
        super.onCreate()
        TrackerStore.addListener { _, _ ->
            Widgets.repaint(this)
            NotificationScheduler.scheduleNext(this)
        }
        LinkService.startIfEnabled(this)
        WidgetSound.warm(this, "press", "complete", "uncomplete", "tapComplete", "tapUncomplete", "bad", "badUndo", *WidgetSound.STEPS)
    }
}
