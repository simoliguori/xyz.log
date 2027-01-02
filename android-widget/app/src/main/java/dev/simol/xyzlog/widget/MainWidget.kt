package dev.simol.xyzlog.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.text.SpannableString
import android.text.style.StyleSpan
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.annotation.RequiresApi
import androidx.core.widget.RemoteViewsCompat
import dev.simol.xyzlog.R
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.data.Todo
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.ceil

/** dp */
private const val PIN_GAP = 4
/** and the room inside it, under its last row, as at its side */
private const val PIN_PAD = 4
/** dp, `widget_row_day.xml` */
private const val DAY_HEIGHT = 26

/** Main widget: tasks and habits side by side (Overview), or one of the two on its own. */
class MainWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) = Widgets.refreshAll(context)

    override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, options: Bundle) {
        update(context, mgr, id)
    }

    companion object {
        /** The page of every main widget (`onlyId`: of that one), without the slide. */
        fun setPage(context: Context, page: String, onlyId: Int = 0) {
            val prefs = Prefs(context)
            for (id in ids(context)) if (onlyId == 0 || id == onlyId) {
                prefs.setWidgetPage(id, page)
                prefs.setWidgetTurn(id, "")
            }
        }

        fun page(context: Context, onlyId: Int = 0): String =
            Prefs(context).widgetPage(if (onlyId != 0) onlyId else ids(context).firstOrNull() ?: 0)

        private fun ids(context: Context): IntArray =
            AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, MainWidget::class.java))

        /** How long a page takes to give way to another (`anim/page_*`), and a little more. */
        private const val TURN_MS = 480L

        /** The page each widget is leaving, while it slides away. */
        private val leaving = java.util.concurrent.ConcurrentHashMap<Int, String>()

        /** Go to another page: it comes in from the side its tab is on, and pushes this one out. */
        fun turn(context: Context, id: Int, page: String) {
            val prefs = Prefs(context)
            val from = prefs.widgetPage(id)
            if (from == page) return
            fun at(name: String) = PAGES.indexOfFirst { it.first == name }
            leaving[id] = from
            prefs.setWidgetPage(id, page)
            prefs.setWidgetTurn(id, if (at(page) > at(from)) "r" else "l")
            Widgets.repaintMain(context)
            Thread.sleep(TURN_MS)
            // the page that left must not stay below, out of sight, unless another turn has begun
            if (leaving.remove(id, from)) Widgets.repaintMain(context)
        }

        /** What a page is made of: the widget with it, still or coming from the left or the right, and its rows alone, to leave. */
        private fun layouts(page: String, narrow: Boolean): List<Int> = when {
            page == "tasks" || narrow -> listOf(R.layout.widget_tasks, R.layout.widget_tasks_l, R.layout.widget_tasks_r, R.layout.leave_tasks)
            page == "habits" -> listOf(R.layout.widget_habits, R.layout.widget_habits_l, R.layout.widget_habits_r, R.layout.leave_habits)
            else -> listOf(R.layout.widget_overview, R.layout.widget_overview_l, R.layout.widget_overview_r, R.layout.leave_overview)
        }

        private val PAGES = listOf("overview" to R.id.tab_overview, "tasks" to R.id.tab_tasks, "habits" to R.id.tab_habits)

        /** [moves]: the rows go from where they were to where they are now (`Fold`). Returns what they do. */
        fun update(context: Context, mgr: AppWidgetManager, id: Int, moves: Boolean = false): List<Fold.Step> {
            val made = mutableListOf<Fold.Step>()
            val prefs = Prefs(context)
            val cfg = Widgets.config(context)
            val page = prefs.widgetPage(id)
            val (width, height) = Widgets.size(context, mgr, id)
            // too narrow for two lists: the Overview shows tasks, the other tabs still work
            val narrow = width in 1..259
            val rv = RemoteViews(context.packageName, layouts(page, narrow)["lr".indexOf(prefs.widgetTurn(id).ifEmpty { "-" }) + 1])
            rv.setInt(R.id.card, "setImageAlpha", prefs.widgetAlpha * 255 / 100)
            val bar = prefs.widgetBar
            header(rv, context, id, page, cfg, Palette(prefs), roomy = width !in 1..299)
            rv.setViewVisibility(R.id.bar, if (bar) View.VISIBLE else View.GONE)
            rv.setViewVisibility(R.id.no_bar, if (bar) View.GONE else View.VISIBLE)
            rv.setViewVisibility(R.id.btn_add_small, if (bar) View.GONE else View.VISIBLE)
            if (!bar) rv.setOnClickPendingIntent(R.id.btn_add_small, Widgets.sheet(context, Widgets.TYPE_ADD, "task"))

            // whatever isn't a row or a button opens the app
            rv.setOnClickPendingIntent(android.R.id.background, Widgets.openApp(context, if (page != "overview") page else if (narrow) "tasks" else ""))
            if (page == "overview" && !narrow) {
                rv.setOnClickPendingIntent(R.id.side_a, Widgets.openApp(context, "tasks"))
                rv.setOnClickPendingIntent(R.id.side_b, Widgets.openApp(context, "habits"))
            }

            val problem = Widgets.problem(context, cfg)
            rv.setViewVisibility(R.id.body, if (problem == null) View.VISIBLE else View.GONE)
            rv.setViewVisibility(R.id.message, if (problem == null) View.GONE else View.VISIBLE)
            if (problem != null) {
                rv.setTextViewText(R.id.message, problem)
                rv.setOnClickPendingIntent(R.id.message, Widgets.openApp(context))
                mgr.updateAppWidget(id, rv)
                return made
            }

            val data = TrackerStore.data(context)
            val inSight = height + if (bar) 0 else 27
            val rows = Rows(context, Palette(prefs), cfg, RowGaps(prefs))
            if (moves) rows.turning = Fold.turning
            fun fill(into: RemoteViews, page: String, leaves: Boolean = false) {
                val headings = page != "overview" || prefs.widgetHeadings || height >= 260
                fun tasks() = WidgetModel.tasks(data.todos, cfg, LocalDate.now(), headings, Widgets.justDone(), Widgets.waiting())
                    .ifEmpty { listOf(Row.Heading(cfg.t("All done", "Tutto fatto"), 0)) }
                // the Overview has no room for the day switch: it is always about today
                fun habits(columns: Int) = WidgetModel.habits(data, Widgets.habitDay(context), headings, columns, if (page == "habits") Widgets.shownDay(context) else null)
                val lists: List<List<Row>> = when {
                    page == "habits" -> habits(if (narrow) 1 else 2)
                    page == "tasks" || narrow -> listOf(tasks())
                    else -> listOf(tasks(), habits(1)[0])
                }
                val colWidth = if (page == "habits" && !narrow) (width - 32) / 2 else width - 20
                rows.dots = if (page == "habits" && colWidth >= 165) 1f else SMALL_DOTS
                rows.corner = if (bar) null else lists.last().firstOrNull()
                lists.forEachIndexed { i, list ->
                    val view = if (i == 0) R.id.list_a else R.id.list_b
                    if (leaves) return@forEachIndexed list.take(rows.inSight(inSight)).forEach { into.addView(view, rows.view(it)) }
                    val items = RemoteViewsCompat.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(5)
                    val steps = Fold.steps("$id/$i/$page", list, moves && Build.VERSION.SDK_INT >= 31, rows.inSight(inSight), rows::height)
                    steps.mapNotNullTo(made) { it.second }
                    for ((row, step) in steps) items.addItem(rows.id(row), if (step == null) rows.view(row) else rows.moving(row, step))
                    RemoteViewsCompat.setRemoteAdapter(context, into, id, view, items.build())
                    into.setPendingIntentTemplate(view, Widgets.rowTemplate(context, id))
                }
            }
            fill(rv, page)
            // the page that is left goes out as this one comes in
            rv.removeAllViews(R.id.leaving)
            val old = leaving[id]
            if (old != null && Build.VERSION.SDK_INT >= 31 && layouts(old, narrow) != layouts(page, narrow)) {
                rv.addView(R.id.leaving, RemoteViews(context.packageName, layouts(old, narrow)[3]).also { fill(it, old, leaves = true) })
            }
            mgr.updateAppWidget(id, rv)
            return made
        }

        private fun header(rv: RemoteViews, context: Context, id: Int, page: String, cfg: ListConfig, p: Palette, roomy: Boolean) {
            rv.setTextViewText(R.id.tab_overview, cfg.t("Overview", "Panoramica"))
            rv.setTextViewText(R.id.tab_tasks, cfg.t("Tasks", "Attività"))
            rv.setTextViewText(R.id.tab_habits, cfg.t("Habits", "Abitudini"))
            for ((name, view) in PAGES) {
                rv.setTextColor(view, if (name == page) p.text else p.tab)
                rv.setOnClickPendingIntent(view, Widgets.broadcast(context, Widgets.ACTION_PAGE, "page/$id/$name"))
            }
            val kind = if (page == "habits") "habit" else "task"
            val sorts = page != "habits" && roomy
            rv.setViewVisibility(R.id.btn_sort, if (sorts) View.VISIBLE else View.GONE)
            if (sorts) {
                rv.setImageViewBitmap(R.id.btn_sort, WidgetArt(context, p).icon(Glyph.SORT, 17f, p.text))
                rv.setOnClickPendingIntent(R.id.btn_sort, Widgets.sheet(context, Widgets.TYPE_SORT))
            }
            rv.setOnClickPendingIntent(R.id.btn_add, Widgets.sheet(context, Widgets.TYPE_ADD, kind))
            rv.setOnClickPendingIntent(R.id.btn_more, Widgets.sheet(context, Widgets.TYPE_SETTINGS, "$id"))
        }
    }
}

/** beside the tasks there is little room: the week's dots are smaller */
private const val SMALL_DOTS = .74f

/** The room above and below each row, in dp: one of the three sizes, or what was set by hand. */
internal class RowGaps(prefs: Prefs) {
    private val size = SIZES[prefs.widgetDensity]
    val byHand = prefs.widgetTaskGap >= 0 || prefs.widgetHabitGap >= 0
    val task = prefs.widgetTaskGap.takeIf { it >= 0 } ?: size
    val habit = prefs.widgetHabitGap.takeIf { it >= 0 } ?: size

    companion object {
        private val SIZES = floatArrayOf(0.5f, 1.8f, 5f)
        const val MAX = 12f
    }
}

/** Turns [Row]s into the list's views. */
private class Rows(private val context: Context, private val p: Palette, private val cfg: ListConfig, gaps: RowGaps) {
    private val art = WidgetArt(context, p)
    private val px = context.resources.displayMetrics.density
    private val pad = (gaps.task * px).toInt()
    private val habitPad = (gaps.habit * px).toInt()
    /** an attachment's side: as tall as the row allows without making it taller */
    private val tile = when { gaps.task < 1f -> 16f; gaps.task < 4f -> 18f; else -> 22f }

    /** how big the dots of the last week are */
    var dots = 1f
    /** the row that ends where the small "+" is, when there is no bar: what it has on the right makes room */
    var corner: Row? = null
    private fun end(row: Row) = if (row === corner) (26 * px).toInt() else 0
    /** the group whose arrow turns in this repaint */
    var turning: String? = null

    private val ids = HashMap<Long, Int>()

    /** Stable from one repaint to the next, so that the list stays where it is scrolled to. */
    fun id(row: Row): Long {
        val id = row.key.hashCode() * 97L
        return id + ids.merge(id, 1, Int::plus)!!
    }

    fun view(row: Row): RemoteViews = when (row) {
        is Row.Task -> task(row)
        is Row.HabitRow -> habit(row)
        is Row.Heading -> heading(row)
        is Row.Day -> day(row)
        is Row.More -> heading(Row.Heading(cfg.t("+${row.count} more in the app", "+${row.count} nell'app"), 0))
        Row.End -> RemoteViews(context.packageName, R.layout.widget_place)
    }

    private fun tap(type: String, id: String) = Intent().putExtra(Widgets.EXTRA_TYPE, type).putExtra(Widgets.EXTRA_ID, id)

    /** The box, with the animation of the tap that just changed it. */
    private fun RemoteViews.box(key: String, before: Bitmap, after: Bitmap, slices: WidgetArt.Slices? = null) {
        val (play, moments) = Tick.pending(key) ?: (null to emptyList())
        setImageViewBitmap(R.id.box, after)
        setViewVisibility(R.id.box, if (play == null) View.VISIBLE else View.INVISIBLE)
        film(context, R.id.motion, moments.map { art.ticking(before, after, play!!, it, slices) }, Tick.FRAME_MS)
        val lit = play != null && play.complete && !play.undo
        film(context, R.id.sweep, if (lit) moments.map { art.sweep(it) } else emptyList(), Tick.FRAME_MS, R.layout.widget_frame_wide)
    }

    private fun RemoteViews.struck(done: Boolean) {
        setInt(R.id.name, "setPaintFlags", Paint.ANTI_ALIAS_FLAG or if (done) Paint.STRIKE_THRU_TEXT_FLAG else 0)
        setTextColor(R.id.name, if (done) p.done else p.text)
    }

    private fun line(sp: Float) = Paint().run {
        textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, context.resources.displayMetrics)
        ceil(fontMetrics.descent - fontMetrics.ascent)
    }
    private val taskHeight = maxOf(ceil(16 * px), line(13f)) + 2 * pad
    /** a description takes one line in the tightest list, two in the others */
    private val noteLines = if (gaps.task < 1f) 1 else 2
    private val noteGap = px.toInt()
    private val headingHeight = maxOf(ceil(10 * px), line(10f)) + (4 * px).toInt() + (3 * px).toInt()

    /** How tall a row is at rest: a widget can't ask, and what moves has to know. */
    fun height(row: Row): Float = when (row) {
        is Row.Task -> under(row.pin) + taskHeight + row.notes.take(noteLines).size.let { if (it == 0) 0f else noteGap + it * line(11f) }
        Row.End -> 0f
        is Row.Day -> DAY_HEIGHT * px
        is Row.Heading -> headingHeight + under(row.pin)
        else -> headingHeight
    }

    /** The room between the box of the pinned tasks and what follows (PIN_GAP, in pin_bottom.xml too). */
    private fun under(pin: Row.Pin?): Int = when (pin) {
        Row.Pin.BOTTOM -> ((PIN_GAP + PIN_PAD) * px).toInt()
        Row.Pin.ALONE -> (PIN_GAP * px).toInt()
        else -> 0
    }

    /** How many rows a widget [dp] tall shows, under its bar. */
    fun inSight(dp: Int): Int = ceil((dp - 45) * px / taskHeight).toInt().coerceIn(1, 16)

    private fun layout(id: Int) = RemoteViews(context.packageName, id)

    @RequiresApi(31)
    private fun RemoteViews.tall(id: Int, height: Float) = setViewLayoutHeight(id, height, TypedValue.COMPLEX_UNIT_PX)

    /** [content] on its way from [slide] pixels below its place (above, if negative). */
    @RequiresApi(31)
    private fun slid(content: RemoteViews, slide: Float): RemoteViews =
        if (slide == 0f) content else layout(if (slide > 0) (if (Fold.slow) R.layout.widget_rise_slow else R.layout.widget_rise) else R.layout.widget_sink).apply {
            tall(R.id.body, abs(slide))
            addView(R.id.body, content)
        }

    /** A row that is not where it was, or that appears, with what has just left from above it. */
    @RequiresApi(31)
    fun moving(row: Row, step: Fold.Step): RemoteViews = layout(R.layout.widget_place).apply {
        removeAllViews(R.id.place) // the list hands back a place already used
        tall(R.id.place, height(row))
        if (step.aside) addView(R.id.place, slid(layout(R.layout.widget_aside).apply {
            for (r in step.gone) addView(R.id.body, if (r is Row.Task) task(r, still = true) else view(r))
        }, step.goneSlide))
        else if (step.gone.isNotEmpty()) addView(R.id.place, slid(layout(if (Fold.slow) R.layout.widget_shut_slow else R.layout.widget_shut).apply {
            tall(R.id.window, step.gone.sumOf { height(it).toDouble() }.toFloat())
            for (r in step.gone) addView(R.id.body, if (r is Row.Task) task(r, still = true) else view(r))
        }, step.goneSlide))
        if (row == Row.End) return@apply
        val content = view(row)
        if (step.back) addView(R.id.place, layout(R.layout.widget_back).apply { addView(R.id.body, content) })
        else if (step.room == 0f) addView(R.id.place, slid(content, step.slide))
        else addView(R.id.place, layout(R.layout.widget_open).apply {
            // the window is the same for all the rows that appear: each one is lower down in it
            tall(R.id.window, step.room)
            setViewLayoutMargin(R.id.window, RemoteViews.MARGIN_TOP, -step.from, TypedValue.COMPLEX_UNIT_PX)
            setViewPadding(R.id.body, 0, step.from.toInt(), 0, 0)
            addView(R.id.body, content)
        })
    }

    /** The box around the pinned tasks, one piece for each row. */
    private fun RemoteViews.ground(pin: Row.Pin?) = setInt(
        R.id.row, "setBackgroundResource",
        when (pin) {
            null -> R.drawable.widget_press
            Row.Pin.ALONE -> R.drawable.pin_alone
            Row.Pin.TOP -> R.drawable.pin_top
            Row.Pin.MIDDLE -> R.drawable.pin_middle
            Row.Pin.BOTTOM -> R.drawable.pin_bottom
        },
    )

    /** [still]: without the animation of its tick, and not to be touched */
    private fun task(row: Row.Task, still: Boolean = false) = layout(R.layout.widget_row_task).apply {
        val t: Todo = row.todo
        val level = minOf(row.branch?.level ?: 0, 5)
        val indent = (level * WidgetArt.NEST * px).toInt()
        val notes = row.notes.take(noteLines)
        ground(row.pin)
        setViewPadding(R.id.line, indent, pad, end(row), if (notes.isEmpty()) pad + under(row.pin) else 0)
        setViewVisibility(R.id.notes, if (notes.isEmpty()) View.GONE else View.VISIBLE)
        if (notes.isNotEmpty()) {
            // as many lines as it has, whatever their length: the row's height is known beforehand
            setTextViewText(R.id.notes, notes.joinToString("\n"))
            setInt(R.id.notes, "setMaxLines", notes.size)
            setTextColor(R.id.notes, p.muted)
            setViewPadding(R.id.notes, indent + (32 * px).toInt(), noteGap, (4 * px).toInt(), pad + under(row.pin))
        }
        val branch = row.branch?.takeIf { it.level in 1..5 || it.parent }
        setViewVisibility(R.id.branch, if (branch != null) View.VISIBLE else View.GONE)
        if (branch != null) setImageViewBitmap(R.id.branch, art.branch(branch, taskHeight / 2, height(row)))
        if (still) setImageViewBitmap(R.id.box, art.check(row.done))
        else box(t.raw, art.check(!row.done), art.check(row.done))
        val dot = p.priority(t.priority)
        setViewVisibility(R.id.dot, if (dot != null) View.VISIBLE else View.GONE)
        if (dot != null) setImageViewBitmap(R.id.dot, art.dot(dot))
        setTextViewText(R.id.name, MarkdownParser.displayText(t.text))
        struck(row.done)
        val media = MarkdownParser.media(t.text)
        setViewVisibility(R.id.media, if (media.isEmpty()) View.GONE else View.VISIBLE)
        if (media.isNotEmpty()) {
            setImageViewBitmap(R.id.media, art.media(media, tile))
            setInt(R.id.media, "setImageAlpha", if (row.done) 120 else 255)
        }
        setTextViewText(R.id.meta, row.date)
        setTextColor(R.id.meta, if (row.overdue && !row.done) p.overdue else p.muted)
        if (still) return@apply
        setOnClickFillInIntent(R.id.tick, tap(Widgets.TYPE_TODO, t.raw))
        setOnClickFillInIntent(R.id.row, tap(if (row.done) Widgets.TYPE_TODO else Widgets.TYPE_TODO_OPEN, t.raw))
    }

    private fun habit(row: Row.HabitRow) = RemoteViews(context.packageName, R.layout.widget_row_habit).apply {
        val h = row.habit
        val free = h.countable && h.goal <= 1
        setViewPadding(R.id.line, 0, habitPad, end(row), habitPad)
        fun at(n: Int) = if (free) art.count(n) else if (h.goal > 1) art.slices(n, h.goal) else art.check(n > 0)
        val undo = Tick.pending(h.id)?.first?.undo == true
        val now = if (h.goal > 1 || free) row.count else if (row.done) 1 else 0
        // undoing a goal empties the whole box
        val was = if (!undo) maxOf(0, now - 1) else if (h.goal > 1) h.goal else now + 1
        box(h.id, at(was), at(now), if (h.goal > 1) WidgetArt.Slices(was, now, h.goal) else null)
        setTextViewText(R.id.name, listOf(h.emoji, h.name).filter { it.isNotBlank() }.joinToString(" "))
        struck(row.done)
        setTextViewText(R.id.meta, if (row.streak > 0) "${row.streak}×" else "")
        setTextColor(R.id.meta, p.muted)
        setTextColor(R.id.minus, p.muted)
        setViewVisibility(R.id.days, View.VISIBLE)
        setImageViewBitmap(R.id.days, art.days(row.days, row.shown, row.now, dots))
        // a goal starts over once complete; a free counter needs its own way down
        setViewVisibility(R.id.minus, if (free && row.count > 0) View.VISIBLE else View.GONE)
        setOnClickFillInIntent(R.id.minus, tap(Widgets.TYPE_HABIT_MINUS, "${h.id}@${row.day}"))
        setOnClickFillInIntent(R.id.row, tap(Widgets.TYPE_HABIT, "${h.id}@${row.day}"))
    }

    /** The day the habits are about: lit while it isn't today, and then its name goes back to it. */
    private fun day(row: Row.Day) = layout(R.layout.widget_row_day).apply {
        val day = row.day
        setViewVisibility(R.id.line, if (day == null) View.INVISIBLE else View.VISIBLE)
        if (day == null) return@apply
        val past = day.isBefore(row.today)
        val ink = if (past) p.onFill else p.muted
        setInt(R.id.line, "setBackgroundResource", if (past) R.drawable.day_past else R.drawable.day_today)
        if (Build.VERSION.SDK_INT >= 31) setColorStateList(R.id.line, "setBackgroundTintList", ColorStateList.valueOf(p.fill))
        setTextViewText(R.id.name, WidgetModel.dayName(day, row.today, cfg))
        setTextColor(R.id.name, ink)
        setImageViewBitmap(R.id.back, art.icon(Glyph.BACK, 9f, ink))
        setImageViewBitmap(R.id.on, art.icon(Glyph.ON, 9f, ink))
        setInt(R.id.on, "setImageAlpha", if (past) 255 else 70)
        setOnClickFillInIntent(R.id.back, tap(Widgets.TYPE_DAY, "${day.minusDays(1)}"))
        setOnClickFillInIntent(R.id.name, if (past) tap(Widgets.TYPE_DAY, "${row.today}") else tap(Widgets.TYPE_APP, ""))
        setOnClickFillInIntent(R.id.on, if (past) tap(Widgets.TYPE_DAY, "${day.plusDays(1)}") else tap(Widgets.TYPE_APP, ""))
        setOnClickFillInIntent(R.id.row, tap(Widgets.TYPE_APP, ""))
    }

    private fun heading(row: Row.Heading) = RemoteViews(context.packageName, R.layout.widget_row_heading).apply {
        setViewPadding(R.id.row, 0, (4 * px).toInt(), 0, (3 * px).toInt() + under(row.pin))
        setOnClickFillInIntent(R.id.row, tap(Widgets.TYPE_APP, ""))
        val pinned = row.pin != null
        val icon = if (pinned) art.icon(Glyph.PIN, 11f, p.text) else if (row.icon.isEmpty()) null else art.icon(row.icon, 12f, p.muted)
        setViewVisibility(R.id.icon, if (icon != null) View.VISIBLE else View.GONE)
        if (icon != null) setImageViewBitmap(R.id.icon, icon)
        if (row.group.isNotEmpty()) setOnClickFillInIntent(R.id.row, tap(Widgets.TYPE_GROUP, row.group))
        ground(row.pin)
        // the arrow says that the group closes, and turns as it does
        setViewVisibility(R.id.motion, if (row.group.isEmpty()) View.GONE else View.VISIBLE)
        if (row.group.isNotEmpty()) {
            removeAllViews(R.id.motion)
            val turn = when { row.group != turning -> R.layout.widget_frame; row.closed -> R.layout.widget_arrow_shut; else -> R.layout.widget_arrow_open }
            addView(R.id.motion, layout(turn).apply { setImageViewBitmap(R.id.frame, art.arrow(row.closed, if (pinned) p.text else p.muted)) })
        }
        // the one heading in full light
        setTextViewText(R.id.name, if (pinned) SpannableString(row.text).apply { setSpan(StyleSpan(Typeface.BOLD), 0, length, 0) } else row.text)
        setTextColor(R.id.name, if (pinned) p.text else if (row.alert) p.overdue else p.muted)
        setTextViewText(R.id.meta, if (row.count > 0) "${row.count}" else "")
        setTextColor(R.id.meta, if (pinned) p.text else p.muted)
    }
}
