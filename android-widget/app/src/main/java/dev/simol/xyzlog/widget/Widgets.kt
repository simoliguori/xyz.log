package dev.simol.xyzlog.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import dev.simol.xyzlog.R

/**
 * Shared helpers + action constants for the classic (RemoteViews) home-screen
 * widgets. They use a StackView so the home screen gives a real finger-swipe
 * between cards (habits ⇄ tasks, and between bad habits) — no arrows.
 */
object Widgets {
    const val ACTION_TAP = "dev.simol.xyzlog.WIDGET_TAP"
    const val EXTRA_TYPE = "type"
    const val EXTRA_ID = "id"

    // tap types carried in the StackView fill-in intents
    const val TYPE_HABIT_TAP = "habit_tap"
    const val TYPE_HABIT_TOGGLE = "habit_toggle"
    const val TYPE_TODO_TOGGLE = "todo_toggle"
    const val TYPE_BAD_INC = "bad_inc"

    /**
     * Re-read the vault and repaint every widget's cards (called after any edit
     * or on sync). Only the collection is reloaded, so the StackView keeps the
     * card the user swiped to.
     */
    fun refreshAll(context: Context) {
        val mgr = AppWidgetManager.getInstance(context)
        for (cls in listOf(MainWidget::class.java, BadWidget::class.java)) {
            val ids = mgr.getAppWidgetIds(ComponentName(context, cls))
            if (ids.isNotEmpty()) mgr.notifyAppWidgetViewDataChanged(ids, R.id.stack)
        }
    }
}
