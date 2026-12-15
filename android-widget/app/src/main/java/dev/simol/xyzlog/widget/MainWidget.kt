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

/** Main widget: a Habits|Tasks header toggle over a vertically-scrolling list. */
class MainWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) updateOne(context, mgr, id)
    }

    companion object {
        fun updateOne(context: Context, mgr: AppWidgetManager, id: Int) {
            val prefs = Prefs(context)
            val habitsActive = prefs.widgetMode(id) != "tasks"
            val rv = RemoteViews(context.packageName, R.layout.widget_main)
            val svc = Intent(context, MainWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            rv.setRemoteAdapter(R.id.list, svc)
            rv.setEmptyView(R.id.list, R.id.empty)
            rv.setPendingIntentTemplate(R.id.list, tapTemplate(context, id))
            rv.setOnClickPendingIntent(R.id.empty, openApp(context, id))

            // pager-style header: ‹ title › + two position dots (Tasks = left page,
            // Habits = right page). The chevron pointing at the page you're already
            // on is dimmed; tapping the title flips to the other page.
            val bright = context.getColor(R.color.th_accent_bright)
            val dim = context.getColor(R.color.th_border)
            rv.setTextViewText(R.id.tab_title, if (habitsActive) "Habits" else "Tasks")
            rv.setTextColor(R.id.dot_tasks, if (habitsActive) dim else bright)
            rv.setTextColor(R.id.dot_habits, if (habitsActive) bright else dim)
            rv.setTextColor(R.id.tab_prev, if (habitsActive) bright else dim)
            rv.setTextColor(R.id.tab_next, if (habitsActive) dim else bright)
            rv.setOnClickPendingIntent(R.id.tab_prev, modeIntent(context, id, "tasks"))
            rv.setOnClickPendingIntent(R.id.tab_next, modeIntent(context, id, "habits"))
            rv.setOnClickPendingIntent(R.id.tab_title, modeIntent(context, id, if (habitsActive) "tasks" else "habits"))
            rv.setOnClickPendingIntent(R.id.btn_refresh, refreshIntent(context, id))
            rv.setOnClickPendingIntent(R.id.btn_add, addIntent(context, id, if (habitsActive) "habits" else "tasks"))

            rv.setFloat(R.id.widget_root, "setAlpha", (prefs.widgetAlpha / 100f).coerceIn(0.05f, 1f))
            mgr.updateAppWidget(id, rv)
        }
    }
}

/** Bad-habits widget: a vertically-scrolling list with one row per bad habit. */
class BadWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) {
            val rv = RemoteViews(context.packageName, R.layout.widget_bad)
            val svc = Intent(context, BadWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            rv.setRemoteAdapter(R.id.bad_list, svc)
            rv.setEmptyView(R.id.bad_list, R.id.empty)
            rv.setPendingIntentTemplate(R.id.bad_list, tapTemplate(context, id))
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

/** Tapping a header tab flips the main widget's body between habits and tasks. */
private fun modeIntent(context: Context, widgetId: Int, mode: String): PendingIntent {
    val intent = Intent(context, WidgetActionReceiver::class.java)
        .setAction(Widgets.ACTION_SET_MODE)
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
        .putExtra(Widgets.EXTRA_MODE, mode)
        .setData(Uri.parse("xyzlog://mode/$widgetId/$mode")) // unique → extras not merged
    return PendingIntent.getBroadcast(
        context, widgetId * 2 + if (mode == "tasks") 1 else 0, intent,
        PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag(),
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

/** Refresh/sync button: re-read the vault and repaint every widget. */
private fun refreshIntent(context: Context, widgetId: Int): PendingIntent {
    val intent = Intent(context, WidgetActionReceiver::class.java)
        .setAction(Widgets.ACTION_REFRESH)
        .setData(Uri.parse("xyzlog://refresh/$widgetId"))
    return PendingIntent.getBroadcast(
        context, 30_000 + widgetId, intent,
        PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag(),
    )
}

/** + button: open the app on the current page (Tasks or Habits) so the add row is ready. */
private fun addIntent(context: Context, widgetId: Int, mode: String): PendingIntent {
    val intent = Intent(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        .putExtra(MainActivity.EXTRA_TAB, if (mode == "tasks") 0 else 1)
        .setData(Uri.parse("xyzlog://add/$widgetId/$mode"))
    return PendingIntent.getActivity(
        context, 20_000 + widgetId, intent,
        PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag(),
    )
}

/* -------- services -------- */

class MainWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        return MainFactory(applicationContext, id)
    }
}

class BadWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = BadFactory(applicationContext)
}

/* -------- factories -------- */

private const val MAX_ROWS = 8

private class MainFactory(private val context: Context, private val widgetId: Int) : RemoteViewsService.RemoteViewsFactory {
    private var data: TrackerData? = null
    private var mode: String = "habits"
    private var tasks: List<dev.simol.xyzlog.data.Todo> = emptyList()

    override fun onCreate() {}
    override fun onDataSetChanged() {
        data = loadTrackerData(context)
        mode = Prefs(context).widgetMode(widgetId)
        val d = data
        val today = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(Prefs(context).dayEnd))
        tasks = if (d != null) MarkdownParser.groupTodos(d.todos, today).flatMap { it.second } else emptyList()
    }
    override fun onDestroy() {}
    override fun getCount(): Int {
        val d = data ?: return 0
        return if (mode == "tasks") tasks.size else d.habits.size
    }
    override fun getViewTypeCount(): Int = 2
    override fun getItemId(position: Int): Long = position.toLong()
    override fun hasStableIds(): Boolean = true
    override fun getLoadingView(): RemoteViews? = null

    override fun getViewAt(position: Int): RemoteViews {
        val d = data ?: return RemoteViews(context.packageName, R.layout.widget_row_habit)
        val today = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(Prefs(context).dayEnd))
        return if (mode == "tasks") taskRow(d, position, today) else habitRow(d, position, today)
    }

    private fun habitRow(d: TrackerData, position: Int, today: LocalDate): RemoteViews {
        val h = d.habits.getOrNull(position) ?: return RemoteViews(context.packageName, R.layout.widget_row_habit)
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
        return row
    }

    private fun taskRow(d: TrackerData, position: Int, today: LocalDate): RemoteViews {
        val t = tasks.getOrNull(position) ?: return RemoteViews(context.packageName, R.layout.widget_row_task)
        val row = RemoteViews(context.packageName, R.layout.widget_row_task)
        row.setTextViewText(R.id.row_name, t.text)
        val label = listOfNotNull(
            t.due?.let { if (it == today) "today" else it.format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)) },
            t.time,
        ).joinToString(" ")
        row.setTextViewText(R.id.row_meta, label)
        row.setOnClickFillInIntent(R.id.row_root, fillIn(Widgets.TYPE_TODO_TOGGLE, t.raw))
        return row
    }
}

private class BadFactory(private val context: Context) : RemoteViewsService.RemoteViewsFactory {
    private var data: TrackerData? = null

    override fun onCreate() {}
    override fun onDataSetChanged() {
        data = loadTrackerData(context)
    }
    override fun onDestroy() {}
    override fun getCount(): Int = data?.badHabits?.size ?: 0
    override fun getViewTypeCount(): Int = 1
    override fun getItemId(position: Int): Long = position.toLong()
    override fun hasStableIds(): Boolean = true
    override fun getLoadingView(): RemoteViews? = null

    override fun getViewAt(position: Int): RemoteViews {
        val d = data ?: return RemoteViews(context.packageName, R.layout.widget_row_bad)
        val bad = d.badHabits.getOrNull(position) ?: return RemoteViews(context.packageName, R.layout.widget_row_bad)
        val today = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(Prefs(context).dayEnd))
        val row = RemoteViews(context.packageName, R.layout.widget_row_bad)

        // name only — the emoji/icon now lives in the circular badge
        row.setTextViewText(R.id.bad_name, bad.name.ifBlank { bad.emoji }.ifBlank { "Bad habit" })

        // circular icon badge: the oblique cigarette vector for any cigarette habit
        // (emoji or legacy icon token, unified like the desktop), else the emoji,
        // else the name's initial as a fallback glyph.
        val cig = bad.icon == "xl-cig" || bad.icon == "nf-cigarette" || bad.emoji == "🚬"
        if (cig) {
            row.setViewVisibility(R.id.bad_ico_img, android.view.View.VISIBLE)
            row.setViewVisibility(R.id.bad_ico_emoji, android.view.View.GONE)
        } else {
            row.setViewVisibility(R.id.bad_ico_img, android.view.View.GONE)
            row.setViewVisibility(R.id.bad_ico_emoji, android.view.View.VISIBLE)
            row.setTextViewText(R.id.bad_ico_emoji, bad.emoji.ifBlank { bad.name.trim().take(1).uppercase() })
        }

        // today's count / limit, emphasised; the chip + count go red when over the cap
        val count = d.log[bad.id]?.get(today) ?: 0
        val over = bad.limit > 0 && count > bad.limit
        row.setTextViewText(R.id.bad_count, if (bad.limit > 0) "$count/${bad.limit}" else "$count")
        val textColor = context.getColor(R.color.th_text)
        val overColor = context.getColor(R.color.th_overdue)
        row.setTextColor(R.id.bad_count, if (over) overColor else textColor)
        row.setInt(R.id.bad_root, "setBackgroundResource", if (over) R.drawable.chip_bg_over else R.drawable.chip_bg)
        if (cig) row.setInt(R.id.bad_ico_img, "setColorFilter", if (over) overColor else textColor)

        val last = d.lastEvent[bad.id]
        if (last != null) {
            val elapsed = java.time.Duration.between(last, java.time.LocalDateTime.now()).toMillis().coerceAtLeast(0)
            row.setChronometer(R.id.bad_timer, android.os.SystemClock.elapsedRealtime() - elapsed, null, true)
        } else {
            row.setChronometer(R.id.bad_timer, android.os.SystemClock.elapsedRealtime(), null, false)
            row.setTextViewText(R.id.bad_timer, "—")
        }
        // the whole chip is the +1 button, like the desktop micro-chip; the small
        // "-" control removes one (the launcher owns long-press, so a visible button
        // is the RemoteViews-feasible way to expose the desktop's -1 / undo)
        row.setOnClickFillInIntent(R.id.bad_root, fillIn(Widgets.TYPE_BAD_INC, bad.id))
        row.setOnClickFillInIntent(R.id.bad_minus, fillIn(Widgets.TYPE_BAD_DEC, bad.id))
        return row
    }
}

private fun fillIn(type: String, id: String): Intent =
    Intent().putExtra(Widgets.EXTRA_TYPE, type).putExtra(Widgets.EXTRA_ID, id)

/**
 * Load the tracker data for a list factory. When [Widgets.dataDirty] is set (after a
 * mutation, the refresh button or the periodic sync) it does one slow SAF read, which
 * also refreshes the in-memory cache; otherwise — e.g. a plain Tasks<->Habits page
 * switch — it paints from that cache with no disk I/O, so the ‹ › nav is instant.
 * Runs on the factory's binder thread, never the main thread.
 */
private fun loadTrackerData(context: Context): TrackerData? = runCatching {
    val repo = VaultRepository(context).takeIf { it.isConfigured() } ?: return@runCatching null
    if (Widgets.dataDirty) {
        repo.readData().also { Widgets.dataDirty = false }
    } else {
        repo.readCachedData() ?: repo.readData().also { Widgets.dataDirty = false }
    }
}.getOrNull()
