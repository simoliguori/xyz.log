package dev.simol.xyzlog.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import dev.simol.xyzlog.R

/**
 * Shared helpers + action constants for the classic (RemoteViews) home-screen
 * widgets. The body is a vertically-scrolling ListView; the main widget pages
 * between Tasks and Habits via the header's ‹ › controls + position dots
 * (RemoteViews can't capture a horizontal finger-swipe between two scrolling
 * lists, and the whole row is a tap target, so the header is the swipe stand-in).
 */
object Widgets {
    const val ACTION_TAP = "dev.simol.xyzlog.WIDGET_TAP"
    const val ACTION_SET_MODE = "dev.simol.xyzlog.WIDGET_SET_MODE"
    const val ACTION_REFRESH = "dev.simol.xyzlog.WIDGET_REFRESH"
    const val EXTRA_TYPE = "type"
    const val EXTRA_ID = "id"
    const val EXTRA_MODE = "mode"

    // tap types carried in the collection fill-in intents
    const val TYPE_HABIT_TAP = "habit_tap"
    const val TYPE_HABIT_TOGGLE = "habit_toggle"
    const val TYPE_TODO_TOGGLE = "todo_toggle"
    const val TYPE_BAD_INC = "bad_inc"
    const val TYPE_BAD_DEC = "bad_dec"

    /**
     * Set when the vault data may have changed (a tap mutation, the refresh button,
     * or the periodic sync) so the list factories do one slow Storage-Access-Framework
     * read to refresh the cache. A plain page switch (Tasks <-> Habits) leaves it false,
     * so the factory repaints from the fast in-memory cache instead — that is what makes
     * the ‹ › arrows feel instant instead of waiting on a full vault re-read each tap.
     */
    @Volatile
    @JvmField
    var dataDirty = true

    /**
     * Re-read the vault and repaint every widget (called after any edit, on app
     * resume, or on the periodic sync refresh). Both the main widget (R.id.list)
     * and the bad-habits widget (R.id.bad_list) are vertically-scrolling lists.
     */
    fun refreshAll(context: Context) {
        // a refresh means data may have changed: force the next factory read to hit disk
        dataDirty = true
        val mgr = AppWidgetManager.getInstance(context)
        val mainIds = mgr.getAppWidgetIds(ComponentName(context, MainWidget::class.java))
        for (id in mainIds) MainWidget.updateOne(context, mgr, id)
        if (mainIds.isNotEmpty()) mgr.notifyAppWidgetViewDataChanged(mainIds, R.id.list)
        val badIds = mgr.getAppWidgetIds(ComponentName(context, BadWidget::class.java))
        if (badIds.isNotEmpty()) mgr.notifyAppWidgetViewDataChanged(badIds, R.id.bad_list)
    }
}
