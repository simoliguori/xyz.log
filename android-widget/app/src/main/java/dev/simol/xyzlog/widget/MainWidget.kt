package dev.simol.xyzlog.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import dev.simol.xyzlog.MainActivity
import dev.simol.xyzlog.R
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerData
import dev.simol.xyzlog.data.VaultRepository
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Main widget: a StackView of two cards — Habits and Tasks — swipe to switch. */
class MainWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) updateOne(context, mgr, id)
    }

    companion object {
        fun updateOne(context: Context, mgr: AppWidgetManager, id: Int) {
            val rv = RemoteViews(context.packageName, R.layout.widget_main)
            val svc = Intent(context, MainWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            rv.setRemoteAdapter(R.id.stack, svc)
            rv.setEmptyView(R.id.stack, R.id.empty)
            rv.setPendingIntentTemplate(R.id.stack, tapTemplate(context, id))
            rv.setOnClickPendingIntent(R.id.empty, openApp(context, id))
            rv.setFloat(R.id.widget_root, "setAlpha", (Prefs(context).widgetAlpha / 100f).coerceIn(0.05f, 1f))
            mgr.updateAppWidget(id, rv)
        }
    }
}

/** Bad-habits widget: a StackView with one card per bad habit — swipe between them. */
class BadWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) {
            val rv = RemoteViews(context.packageName, R.layout.widget_bad)
            val svc = Intent(context, BadWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            rv.setRemoteAdapter(R.id.stack, svc)
            rv.setEmptyView(R.id.stack, R.id.empty)
            rv.setPendingIntentTemplate(R.id.stack, tapTemplate(context, id))
            rv.setOnClickPendingIntent(R.id.empty, openApp(context, id))
            rv.setFloat(R.id.widget_root, "setAlpha", (Prefs(context).widgetAlpha / 100f).coerceIn(0.05f, 1f))
            mgr.updateAppWidget(id, rv)
        }
    }
}

/* -------- shared pending intents -------- */

private fun mutableFlag(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0

private fun immutableFlag(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

private fun tapTemplate(context: Context, widgetId: Int): PendingIntent {
    val intent = Intent(context, WidgetActionReceiver::class.java).setAction(Widgets.ACTION_TAP)
    return PendingIntent.getBroadcast(
        context, widgetId, intent,
        PendingIntent.FLAG_UPDATE_CURRENT or mutableFlag(),
    )
}

private fun openApp(context: Context, widgetId: Int): PendingIntent {
    val intent = Intent(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return PendingIntent.getActivity(
        context, 10_000 + widgetId, intent,
        PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag(),
    )
}

/* -------- services -------- */

class MainWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = MainFactory(applicationContext)
}

class BadWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = BadFactory(applicationContext)
}

/* -------- factories -------- */

private const val MAX_ROWS = 8

private class MainFactory(private val context: Context) : RemoteViewsService.RemoteViewsFactory {
    private var data: TrackerData? = null

    override fun onCreate() {}
    override fun onDataSetChanged() {
        data = runCatching { VaultRepository(context).takeIf { it.isConfigured() }?.readData() }.getOrNull()
    }
    override fun onDestroy() {}
    override fun getCount(): Int = if (data == null) 0 else 2
    override fun getViewTypeCount(): Int = 1
    override fun getItemId(position: Int): Long = position.toLong()
    override fun hasStableIds(): Boolean = true
    override fun getLoadingView(): RemoteViews? = null

    override fun getViewAt(position: Int): RemoteViews {
        val d = data ?: return RemoteViews(context.packageName, R.layout.widget_card_list)
        val today = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(Prefs(context).dayEnd))
        val card = RemoteViews(context.packageName, R.layout.widget_card_list)
        if (position == 0) {
            card.setTextViewText(R.id.card_title, "HABITS")
            card.removeAllViews(R.id.card_rows)
            for (h in d.habits.take(MAX_ROWS)) {
                val counts = d.log[h.id] ?: emptyMap()
                val done = MarkdownParser.doneToday(h, counts, today)
                val counter = h.countable || h.goal > 1
                val row = RemoteViews(context.packageName, R.layout.widget_row_habit)
                row.setTextViewText(
                    R.id.row_box,
                    when {
                        counter && h.countable -> "${counts[today] ?: 0}"
                        counter -> "${counts[today] ?: 0}/${h.goal}"
                        done -> "✓"
                        else -> ""
                    },
                )
                row.setInt(R.id.row_box, "setBackgroundResource", if (done || counter) R.drawable.count_box else R.drawable.count_box_empty)
                row.setTextViewText(R.id.row_name, listOf(h.emoji, h.name).filter { it.isNotBlank() }.joinToString(" "))
                val streak = MarkdownParser.streak(counts, today, h.goal, h.cadence)
                row.setTextViewText(R.id.row_meta, if (streak > 0) "$streak×" else "")
                row.setOnClickFillInIntent(
                    R.id.row_root,
                    fillIn(if (counter) Widgets.TYPE_HABIT_TAP else Widgets.TYPE_HABIT_TOGGLE, h.id),
                )
                card.addView(R.id.card_rows, row)
            }
        } else {
            card.setTextViewText(R.id.card_title, "TASKS")
            card.removeAllViews(R.id.card_rows)
            val flat = MarkdownParser.groupTodos(d.todos, today).flatMap { it.second }.take(MAX_ROWS)
            for (t in flat) {
                val row = RemoteViews(context.packageName, R.layout.widget_row_task)
                row.setTextViewText(R.id.row_name, t.text)
                val due = t.due
                val label = listOfNotNull(
                    due?.let { if (it == today) "today" else it.format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)) },
                    t.time,
                ).joinToString(" ")
                row.setTextViewText(R.id.row_meta, label)
                row.setOnClickFillInIntent(R.id.row_root, fillIn(Widgets.TYPE_TODO_TOGGLE, t.raw))
                card.addView(R.id.card_rows, row)
            }
        }
        return card
    }
}

private class BadFactory(private val context: Context) : RemoteViewsService.RemoteViewsFactory {
    private var data: TrackerData? = null

    override fun onCreate() {}
    override fun onDataSetChanged() {
        data = runCatching { VaultRepository(context).takeIf { it.isConfigured() }?.readData() }.getOrNull()
    }
    override fun onDestroy() {}
    override fun getCount(): Int = data?.badHabits?.size ?: 0
    override fun getViewTypeCount(): Int = 1
    override fun getItemId(position: Int): Long = position.toLong()
    override fun hasStableIds(): Boolean = true
    override fun getLoadingView(): RemoteViews? = null

    override fun getViewAt(position: Int): RemoteViews {
        val d = data ?: return RemoteViews(context.packageName, R.layout.widget_card_bad)
        val bad = d.badHabits.getOrNull(position) ?: return RemoteViews(context.packageName, R.layout.widget_card_bad)
        val today = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(Prefs(context).dayEnd))
        val card = RemoteViews(context.packageName, R.layout.widget_card_bad)
        card.setTextViewText(R.id.bad_name, listOf(bad.emoji, bad.name).filter { it.isNotBlank() }.joinToString(" ").ifEmpty { bad.name })
        val count = d.log[bad.id]?.get(today) ?: 0
        card.setTextViewText(R.id.bad_count, "$count")
        card.setTextViewText(R.id.bad_meta, if (bad.limit > 0) "today · limit ${bad.limit}" else "today")

        val last = d.lastEvent[bad.id]
        if (last != null) {
            val elapsed = java.time.Duration.between(last, java.time.LocalDateTime.now()).toMillis().coerceAtLeast(0)
            card.setChronometer(R.id.bad_timer, android.os.SystemClock.elapsedRealtime() - elapsed, null, true)
        } else {
            card.setChronometer(R.id.bad_timer, android.os.SystemClock.elapsedRealtime(), null, false)
            card.setTextViewText(R.id.bad_timer, "—")
        }
        card.setOnClickFillInIntent(R.id.bad_count, fillIn(Widgets.TYPE_BAD_INC, bad.id))
        return card
    }
}

private fun fillIn(type: String, id: String): Intent =
    Intent().putExtra(Widgets.EXTRA_TYPE, type).putExtra(Widgets.EXTRA_ID, id)
