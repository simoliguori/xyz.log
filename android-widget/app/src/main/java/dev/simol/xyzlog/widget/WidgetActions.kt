package dev.simol.xyzlog.widget

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dev.simol.xyzlog.R
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.VaultRepository
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Handles taps coming from the widgets' StackView items (merged fill-in intent):
 * toggle / +1 a habit, toggle a task, or log a bad-habit occurrence — then repaint.
 */
class WidgetActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // header toggle: flip the main widget between habits and tasks
        if (intent.action == Widgets.ACTION_SET_MODE) {
            val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
            Prefs(context).setWidgetMode(widgetId, intent.getStringExtra(Widgets.EXTRA_MODE) ?: "habits")
            val mgr = AppWidgetManager.getInstance(context)
            MainWidget.updateOne(context, mgr, widgetId)
            mgr.notifyAppWidgetViewDataChanged(widgetId, R.id.list)
            return
        }
        // refresh/sync button: re-read the vault and repaint every widget
        if (intent.action == Widgets.ACTION_REFRESH) {
            Widgets.refreshAll(context)
            return
        }
        if (intent.action != Widgets.ACTION_TAP) return
        val type = intent.getStringExtra(Widgets.EXTRA_TYPE) ?: return
        val id = intent.getStringExtra(Widgets.EXTRA_ID) ?: return
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            runCatching {
                val repo = VaultRepository(context)
                val today = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(Prefs(context).dayEnd))
                // Fire the tap feedback up front — the tap registers instantly (audio),
                // then the vault write + repaint follow. Same check/add sounds as the app.
                playFeedback(context, repo, type, id, today)
                when (type) {
                    Widgets.TYPE_HABIT_TAP -> repo.tapHabit(id, today)
                    Widgets.TYPE_HABIT_TOGGLE -> repo.toggleHabit(id, today)
                    Widgets.TYPE_TODO_TOGGLE -> repo.toggleTodo(id)
                    Widgets.TYPE_BAD_INC -> repo.incrementBad(id, today)
                    Widgets.TYPE_BAD_DEC -> repo.decrementBad(id, today)
                }
            }
            Widgets.refreshAll(context)
            pending.finish()
        }
    }
}

/**
 * Pick the tap sound the way the desktop does (render.ts / sfx.ts): a check toggle
 * dings up when it becomes done and down when un-checked (tasks ding only when
 * checked, like the app); a countable / goal increment dings up; a bad-habit +1 is a
 * low descending "slip" buzz and a bad-habit -1 is a bright rising "recover" chime.
 * The resulting state is read from the fast in-memory cache so the sound isn't held
 * up by the slow Storage Access Framework read.
 */
private fun playFeedback(context: Context, repo: VaultRepository, type: String, id: String, today: LocalDate) {
    when (type) {
        Widgets.TYPE_BAD_INC -> WidgetSound.bad(context)
        Widgets.TYPE_BAD_DEC -> WidgetSound.badUndo(context)
        Widgets.TYPE_TODO_TOGGLE -> {
            val done = Regex("^\\s*[-*+]\\s+\\[[xX]]").containsMatchIn(id)
            if (!done) WidgetSound.complete(context) // checking dings; un-checking is silent
        }
        Widgets.TYPE_HABIT_TOGGLE -> {
            val data = repo.readCachedData() ?: runCatching { repo.readData() }.getOrNull()
            val h = data?.habits?.find { it.id == id }
            val counts = data?.log?.get(id) ?: emptyMap()
            val doneNow = h != null && MarkdownParser.doneToday(h, counts, today)
            if (doneNow) WidgetSound.uncomplete(context) else WidgetSound.complete(context)
        }
        Widgets.TYPE_HABIT_TAP -> {
            val data = repo.readCachedData() ?: runCatching { repo.readData() }.getOrNull()
            val h = data?.habits?.find { it.id == id }
            val countToday = data?.log?.get(id)?.get(today) ?: 0
            // a goal-based habit already at its goal → this tap clears it (ding down)
            if (h != null && !h.countable && h.goal > 1 && countToday >= h.goal) WidgetSound.uncomplete(context)
            else WidgetSound.complete(context)
        }
    }
}
