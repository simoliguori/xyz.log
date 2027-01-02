package dev.simol.xyzlog.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import dev.simol.xyzlog.MainActivity
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerStore
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.concurrent.ConcurrentHashMap

/** What the two home-screen widgets share: repainting, intents, the app's list settings. */
object Widgets {
    const val ACTION_TAP = "dev.simol.xyzlog.WIDGET_TAP"
    const val ACTION_PAGE = "dev.simol.xyzlog.WIDGET_PAGE"
    const val ACTION_REFRESH = "dev.simol.xyzlog.WIDGET_REFRESH"
    const val EXTRA_TYPE = "type"
    const val EXTRA_ID = "id"

    // tap types carried by the rows' fill-in intents
    const val TYPE_HABIT = "habit"
    const val TYPE_HABIT_MINUS = "habit_minus"
    const val TYPE_TODO = "todo"
    const val TYPE_TODO_OPEN = "todo_open"
    const val TYPE_DAY = "day"
    const val TYPE_BAD_INC = "bad_inc"
    const val TYPE_BAD_DEC = "bad_dec"
    const val TYPE_APP = "app"
    const val TYPE_GROUP = "group"
    const val TYPE_ADD = "add"
    const val TYPE_SORT = "sort"
    const val TYPE_SETTINGS = "settings"

    /** A ticked task stays as long as in the app (`TICK_MS`), then its row closes (`Fold`). */
    private const val TICKED_MS = 440L
    /** Its subtasks are ticked after it one by one, at the app's pace (`CASCADE_FROM`, `cascadeStep`). */
    private const val CASCADE_FROM = 200L
    private val justDone = ConcurrentHashMap.newKeySet<String>()
    /** the ones among them whose turn has yet to come */
    private val waiting = ConcurrentHashMap.newKeySet<String>()
    private val main = Handler(Looper.getMainLooper())

    fun justDone(): Set<String> = justDone.toSet()
    fun waiting(): Set<String> = waiting.toSet()

    private var leave: Runnable? = null
    private var leaveAt = 0L
    private var many = false

    /**
     * Call before the edit that ticks the [doneLine] and the lines [under] it, so the repaint
     * it causes keeps their rows.
     */
    fun keepForUndo(context: Context, doneLine: String, under: List<String> = emptyList()) {
        val app = context.applicationContext
        waiting.addAll(under)
        justDone.addAll(under + doneLine)
        val step = if (under.isEmpty()) 0L else minOf(130L, 900L / under.size)
        main.post {
            under.forEachIndexed { i, line ->
                main.postDelayed({
                    if (!waiting.remove(line)) return@postDelayed
                    WidgetSound.step(app, i)
                    Tick.play(app, line, complete = true, undo = false)
                    Thread { repaintMain(app) }.start()
                }, CASCADE_FROM + i * step)
            }
            // several ticked in a row leave together, after the last: nothing moves under the finger
            val now = SystemClock.uptimeMillis()
            leaveAt = maxOf(leaveAt, now + TICKED_MS + if (under.isEmpty()) 0L else CASCADE_FROM + (under.size - 1) * step)
            many = many || under.isNotEmpty()
            leave?.let(main::removeCallbacks)
            leave = Runnable {
                justDone.clear()
                waiting.clear()
                Fold.ask(slow = many)
                many = false
                Thread { repaintMain(app) }.start()
            }.also { main.postAtTime(it, leaveAt) }
        }
    }

    fun forgetUndo(doneLine: String) { justDone.remove(doneLine) }

    private const val MAIN = 1
    private const val BAD = 2
    private var wanted = 0
    private var painting = false

    /** Draw every widget from what the phone already knows (no vault access). */
    fun repaint(context: Context) = paint(context, MAIN or BAD)

    fun repaintMain(context: Context) = paint(context, MAIN)

    fun repaintBad(context: Context) = paint(context, BAD)

    /**
     * One thread draws at a time; requests that come meanwhile are served together by one
     * more round, so a burst of taps never waits for drawings that are already outdated.
     */
    private fun paint(context: Context, what: Int) {
        synchronized(this) {
            wanted = wanted or what
            if (painting) return
            painting = true
        }
        while (true) {
            val now = synchronized(this) {
                wanted.also {
                    wanted = 0
                    if (it == 0) painting = false
                }
            }
            if (now == 0) return
            runCatching {
                val mgr = AppWidgetManager.getInstance(context)
                // the counters first: they are the ones that move under the finger
                if (now and BAD != 0) for (id in mgr.getAppWidgetIds(ComponentName(context, BadWidget::class.java))) BadWidget.update(context, mgr, id)
                // rows on the move are left alone: `Fold` repaints when they are in place
                if (now and MAIN != 0 && !Fold.moving) {
                    val moves = Fold.begin()
                    val steps = mgr.getAppWidgetIds(ComponentName(context, MainWidget::class.java)).flatMap { MainWidget.update(context, mgr, it, moves) }
                    // an edit that leaves every row where it is must not hold back the next repaint
                    if (moves && (steps.isNotEmpty() || Fold.turning != null)) Fold.started(context, steps.any { it.aside || it.back })
                }
            }.onFailure { Log.e("xyzlog", "widget", it) }
        }
    }

    /** Draw now, then read the vault and draw again if it had news. */
    fun refreshAll(context: Context) {
        val app = context.applicationContext
        Thread {
            runCatching {
                repaint(app)
                TrackerStore.reload(app)
            }
        }.start()
        scheduleNextDay(app)
    }

    /** Minutes after midnight when the day ends: as the vault says, for all the devices. */
    private fun dayEnd(context: Context): Int =
        MarkdownParser.dayEndMinutes(TrackerStore.data(context).settings["dayEnd"] ?: Prefs(context).dayEnd)

    /** The logical day (see `dayEnd`) that habits belong to. */
    fun habitDay(context: Context): LocalDate = MarkdownParser.logicalToday(dayEnd(context))

    /** An earlier day stays this long, then the habits are about today again (`main.ts`: keepHabitDay). */
    private const val DAY_MS = 5 * 60_000L

    /** The day whose habits are shown: today, or the one before it that was chosen. */
    fun shownDay(context: Context): LocalDate {
        val today = habitDay(context)
        val prefs = Prefs(context)
        val day = runCatching { LocalDate.parse(prefs.widgetDay) }.getOrNull() ?: return today
        return if (day.isBefore(today) && System.currentTimeMillis() < prefs.widgetDayUntil) day else today
    }

    fun showDay(context: Context, day: LocalDate) {
        val prefs = Prefs(context)
        val past = day.isBefore(habitDay(context))
        val until = System.currentTimeMillis() + DAY_MS
        prefs.setWidgetDay(if (past) "$day" else "", until)
        if (past) context.getSystemService(AlarmManager::class.java)
            .set(AlarmManager.RTC, until + 500, broadcast(context, ACTION_REFRESH, "today"))
        repaintMain(context)
    }

    /** Dates and habit boxes change at midnight and at the custom end of day. */
    fun scheduleNextDay(context: Context) {
        val now = LocalDateTime.now()
        val end = dayEnd(context).toLong()
        val next = listOf(
            now.toLocalDate().plusDays(1).atStartOfDay(),
            now.toLocalDate().atStartOfDay().plusMinutes(end),
        ).filter { it.isAfter(now) }.min().plusSeconds(2)
        val at = next.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        context.getSystemService(AlarmManager::class.java)
            .setAndAllowWhileIdle(AlarmManager.RTC, at, broadcast(context, ACTION_REFRESH, "nextday"))
    }

    fun config(context: Context): ListConfig {
        val c = runCatching { JSONObject(Prefs(context).webConfig ?: "{}") }.getOrDefault(JSONObject())
        // what all the devices share comes first: the app may not have been open since it changed
        val shared = TrackerStore.data(context).settings
        return ListConfig(
            italian = (shared["lang"] ?: c.optString("lang")) == "it",
            sort = shared["todoSort"] ?: c.optString("todoSort", "date").ifEmpty { "date" },
            overdue = shared["overdue"]?.let { MarkdownParser.Overdue.valueOf(it.uppercase()) }
                ?: if (c.optBoolean("overdueTop")) MarkdownParser.Overdue.TOP else if (c.optBoolean("overdueLast", true)) MarkdownParser.Overdue.LAST else MarkdownParser.Overdue.TODAY,
            overdueNewest = shared["overdueNewest"]?.toBoolean() ?: c.optBoolean("overdueNewest", true),
            collapsed = c.optJSONArray("collapsed")?.let { a -> List(a.length()) { a.optString(it) }.toSet() }.orEmpty(),
        )
    }

    /** Changes the app's own settings; its page reads them again when it comes back. */
    fun setConfig(context: Context, change: JSONObject.() -> Unit) {
        val prefs = Prefs(context)
        prefs.webConfig = JSONObject(prefs.webConfig ?: return).apply(change).toString()
        repaintMain(context)
    }

    /** Changes a setting on all the devices, see [MarkdownParser.parseSettings]. */
    fun share(context: Context, key: String, value: String) =
        TrackerStore.edit(context, "habits") { MarkdownParser.setSetting(it, key, value) }

    /** The widget's current size in dp. */
    fun size(context: Context, mgr: AppWidgetManager, id: Int): Pair<Int, Int> {
        val o = mgr.getAppWidgetOptions(id)
        val portrait = context.resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE
        val w = o.getInt(if (portrait) AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH)
        val h = o.getInt(if (portrait) AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
        return w to h
    }

    /** What to tell instead of the lists, or null when there is something to show. */
    fun problem(context: Context, cfg: ListConfig): String? = when {
        Prefs(context).treeUri == null -> cfg.t("Tap to link your vault", "Tocca per collegare il vault")
        !TrackerStore.reachable -> cfg.t(
            "The vault folder was moved or renamed.\nTap to link it again.",
            "La cartella del vault è stata spostata o rinominata.\nTocca per ricollegarla.",
        )
        else -> null
    }

    /* ---- intents: the data URI keeps each one distinct ---- */

    fun broadcast(context: Context, action: String, path: String, fill: Intent.() -> Unit = {}): PendingIntent =
        PendingIntent.getBroadcast(
            context, 0,
            Intent(context, WidgetActionReceiver::class.java).setAction(action).setData(Uri.parse("xyzlog://$path"))
                .addFlags(Intent.FLAG_RECEIVER_FOREGROUND).apply(fill),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    /** Rows add their own extras to this one, so it has to stay mutable. */
    fun rowTemplate(context: Context, id: Int): PendingIntent = PendingIntent.getBroadcast(
        context, id,
        Intent(context, WidgetActionReceiver::class.java).setAction(ACTION_TAP).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
        PendingIntent.FLAG_UPDATE_CURRENT or
            if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0,
    )

    /** Opens a sheet. Not straight to its screen, which the launcher would blow up out of the widget. */
    fun sheet(context: Context, type: String, id: String = "") = broadcast(context, ACTION_TAP, "sheet/$type/$id") {
        putExtra(EXTRA_TYPE, type)
        putExtra(EXTRA_ID, id)
    }

    fun activity(context: Context, target: Class<*>, path: String): PendingIntent = PendingIntent.getActivity(
        context, 0,
        Intent(context, target).setData(Uri.parse("xyzlog://$path")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** [page]: "tasks" or "habits", to open it there; otherwise where it was left */
    fun openApp(context: Context, page: String = ""): PendingIntent = activity(context, MainActivity::class.java, if (page.isEmpty()) "app" else "app/$page")
}
