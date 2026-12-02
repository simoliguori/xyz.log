package dev.simol.xyzlog.widget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.VaultRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Handles taps coming from the widgets' StackView items (merged fill-in intent):
 * toggle / +1 a habit, toggle a task, or log a bad-habit occurrence — then repaint.
 */
class WidgetActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Widgets.ACTION_TAP) return
        val type = intent.getStringExtra(Widgets.EXTRA_TYPE) ?: return
        val id = intent.getStringExtra(Widgets.EXTRA_ID) ?: return
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            runCatching {
                val repo = VaultRepository(context)
                val today = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(Prefs(context).dayEnd))
                when (type) {
                    Widgets.TYPE_HABIT_TAP -> repo.tapHabit(id, today)
                    Widgets.TYPE_HABIT_TOGGLE -> repo.toggleHabit(id, today)
                    Widgets.TYPE_TODO_TOGGLE -> repo.toggleTodo(id)
                    Widgets.TYPE_BAD_INC -> repo.incrementBad(id, today)
                }
            }
            Widgets.refreshAll(context)
            pending.finish()
        }
    }
}
