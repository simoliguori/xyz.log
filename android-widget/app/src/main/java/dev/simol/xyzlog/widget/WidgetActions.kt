package dev.simol.xyzlog.widget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import dev.simol.xyzlog.MainActivity
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.link.LinkService
import org.json.JSONArray
import java.time.LocalDate
import java.time.LocalTime

/** Taps on the widgets: change the page, or edit the data (sound + repaint at once). */
class WidgetActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // a tap is one of the moments Android lets a stopped service come back
        LinkService.startIfEnabled(context)
        when (intent.action) {
            Widgets.ACTION_REFRESH -> Widgets.refreshAll(context)
            Widgets.ACTION_PAGE -> {
                val (id, page) = intent.data?.pathSegments ?: return
                val widget = id.toIntOrNull() ?: return
                val pending = goAsync()
                Thread {
                    try {
                        MainWidget.turn(context, widget, page)
                    } finally {
                        pending.finish()
                    }
                }.start()
                TrackerStore.reloadAsync(context)
            }
            Widgets.ACTION_TAP -> {
                val type = intent.getStringExtra(Widgets.EXTRA_TYPE) ?: return
                val id = intent.getStringExtra(Widgets.EXTRA_ID) ?: return
                val pending = goAsync()
                Thread {
                    try {
                        tap(context, type, id)
                        TrackerStore.flush()
                    } finally {
                        pending.finish()
                    }
                }.start()
            }
        }
    }

    private fun tap(context: Context, type: String, id: String) {
        when (type) {
            // "habit@day": the day that was on screen, whatever day it has become since
            Widgets.TYPE_HABIT -> Actions.tapHabit(context, id.substringBefore('@'), LocalDate.parse(id.substringAfter('@')))
            Widgets.TYPE_HABIT_MINUS -> Actions.stepBack(context, id.substringBefore('@'), LocalDate.parse(id.substringAfter('@')))
            Widgets.TYPE_DAY -> {
                Haptic.tick(context)
                Widgets.showDay(context, LocalDate.parse(id))
            }
            Widgets.TYPE_TODO -> Actions.toggleTodo(context, id)
            Widgets.TYPE_TODO_OPEN -> open(context, QuickSheetActivity::class.java, Uri.parse("xyzlog://edit?raw=" + Uri.encode(id)))
            Widgets.TYPE_ADD -> open(context, QuickSheetActivity::class.java, Uri.parse("xyzlog://add/$id"))
            Widgets.TYPE_SORT -> open(context, SortActivity::class.java, Uri.parse("xyzlog://sort"))
            Widgets.TYPE_SETTINGS -> open(context, WidgetSettingsActivity::class.java, Uri.parse("xyzlog://settings/$id"))
            Widgets.TYPE_GROUP -> {
                val shut = id !in Widgets.config(context).collapsed
                if (Fold.moving) return
                Haptic.tick(context)
                Fold.ask(id)
                Widgets.setConfig(context) {
                    val now = optJSONArray("collapsed") ?: JSONArray()
                    val keys = List(now.length()) { now.optString(it) }.filter { it != id }
                    put("collapsed", JSONArray(if (shut) keys + id else keys))
                }
            }
            Widgets.TYPE_APP -> open(context, MainActivity::class.java, Uri.parse("xyzlog://app"))
            Widgets.TYPE_BAD_INC -> {
                WidgetSound.bad(context)
                Haptic.tick(context)
                Motion.play(context, id, 1)
                val day = Widgets.habitDay(context)
                val time = LocalTime.now().let { "%02d:%02d".format(it.hour, it.minute) }
                TrackerStore.edit(context, "log") { MarkdownParser.appendEvent(it, day, id, time) }
            }
            Widgets.TYPE_BAD_DEC -> {
                val day = Widgets.habitDay(context)
                if ((TrackerStore.data(context).log[id]?.get(day) ?: 0) == 0) return
                WidgetSound.badUndo(context)
                Haptic.tick(context)
                Motion.play(context, id, -1)
                TrackerStore.edit(context, "log") { MarkdownParser.removeLastEvent(it, day, id) }
            }
        }
    }

    private fun open(context: Context, target: Class<*>, uri: Uri) {
        // a sheet comes in by itself: the system would move the whole dark screen with it
        val still = if (SheetActivity::class.java.isAssignableFrom(target)) Intent.FLAG_ACTIVITY_NO_ANIMATION else 0
        context.startActivity(Intent(context, target).setData(uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or still))
    }
}

/** The edits a tap can make, with the PC's rules and sounds (`render.ts`: habitRow, todoRow). */
object Actions {
    fun tapHabit(context: Context, id: String, day: LocalDate) {
        val data = TrackerStore.data(context)
        val h = data.habits.find { it.id == id } ?: return
        val done = MarkdownParser.doneToday(h, data.log[id] ?: emptyMap(), day)
        if (done) WidgetSound.uncomplete(context) else WidgetSound.complete(context)
        val free = h.countable && h.goal <= 1
        val finishes = !free && (h.goal <= 1 || (data.log[id]?.get(day) ?: 0) + 1 >= h.goal)
        Tick.play(context, id, complete = finishes, undo = done)
        if (finishes && !done) Haptic.click(context) else Haptic.tick(context)
        TrackerStore.edit(context, "log") {
            when {
                // done several times a day: start over from none
                done -> if (h.goal > 1) MarkdownParser.clearLog(it, day, id) else MarkdownParser.decrementLog(it, day, id)
                h.countable || h.goal > 1 -> MarkdownParser.incrementLog(it, day, id)
                else -> MarkdownParser.toggleLog(it, day, id)
            }
        }
    }

    fun stepBack(context: Context, id: String, day: LocalDate) {
        WidgetSound.uncomplete(context)
        Haptic.tick(context)
        Tick.play(context, id, complete = false, undo = true)
        TrackerStore.edit(context, "log") { MarkdownParser.decrementLog(it, day, id) }
    }

    fun toggleTodo(context: Context, raw: String) {
        val today = LocalDate.now()
        val next = MarkdownParser.toggleTodoLine(raw, today)
        if (next == raw) return
        if (MarkdownParser.parseTodoLine(raw)?.done == true) {
            WidgetSound.uncomplete(context)
            Haptic.tick(context)
            Tick.play(context, next, complete = false, undo = true)
            Widgets.forgetUndo(raw)
        } else {
            WidgetSound.complete(context)
            Haptic.click(context)
            Tick.play(context, next, complete = true, undo = false)
            // its subtasks are done with it, and leave with it
            val todos = TrackerStore.data(context).todos
            val under = todos.find { it.raw == raw }?.let { MarkdownParser.withSubtasks(todos, it).drop(1) }.orEmpty()
            Widgets.keepForUndo(context, next, under.map { MarkdownParser.toggleTodoLine(it.raw, today) })
        }
        TrackerStore.edit(context, "todo") { MarkdownParser.toggleTodoBlock(it, raw, today) }
    }
}
