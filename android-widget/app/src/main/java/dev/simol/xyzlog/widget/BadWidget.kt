package dev.simol.xyzlog.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.core.widget.RemoteViewsCompat
import dev.simol.xyzlog.R
import dev.simol.xyzlog.data.Habit
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerData
import dev.simol.xyzlog.data.TrackerStore
import java.time.Duration
import java.time.LocalDateTime
import java.util.stream.Collectors

/** Bad-habits widget: one tile per habit. They share the space as long as they fit; when they are
    more, the tiles keep their size and scroll under the finger. */
class BadWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) = Widgets.refreshAll(context)

    override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, options: Bundle) =
        update(context, mgr, id)

    companion object {
        /** narrower than this and the buttons, a name and a count don't fit on one line */
        private const val TILE_MIN_DP = 200
        /** lower than this and a name with its timer doesn't fit */
        private const val ROW_MIN_DP = 42

        fun update(context: Context, mgr: AppWidgetManager, id: Int) {
            val cfg = Widgets.config(context)
            val prefs = Prefs(context)
            val data = TrackerStore.data(context)
            val bads = data.badHabits
            val rv = RemoteViews(context.packageName, R.layout.widget_bad)
            val message = Widgets.problem(context, cfg)
                ?: if (bads.isEmpty()) cfg.t("No bad habits yet", "Nessuna cattiva abitudine") else null
            rv.setViewVisibility(R.id.grid, View.GONE)
            rv.setViewVisibility(R.id.list, View.GONE)
            rv.setViewVisibility(R.id.message, if (message == null) View.GONE else View.VISIBLE)
            if (message != null) {
                rv.setTextViewText(R.id.message, message)
                rv.setOnClickPendingIntent(R.id.message, Widgets.openApp(context))
                return mgr.updateAppWidget(id, rv)
            }
            rv.removeAllViews(R.id.grid)
            val (width, height) = Widgets.size(context, mgr, id)
            // one column while the tiles stay tall enough to tap, else as many as fit
            val fits = maxOf(1, width / TILE_MIN_DP)
            val rowsThatFit = maxOf(1, height / ROW_MIN_DP)
            val cols = if (bads.size <= rowsThatFit) 1 else minOf(fits, (bads.size + rowsThatFit - 1) / rowsThatFit)
            val art = WidgetArt(context, Palette(prefs))
            if ((bads.size + cols - 1) / cols > rowsThatFit) {
                rv.setViewVisibility(R.id.list, View.VISIBLE)
                // the last one in sight is cut: it says that there is more below
                val tall = height / (maxOf(1, height / 44) + .4f)
                val items = RemoteViewsCompat.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(1)
                bads.chunked(cols).forEach { line ->
                    val row = RemoteViews(context.packageName, R.layout.widget_bad_list_row)
                    row.removeAllViews(R.id.grid_row)
                    if (Build.VERSION.SDK_INT >= 31) row.setViewLayoutHeight(R.id.grid_row, tall, TypedValue.COMPLEX_UNIT_DIP)
                    for (b in line) row.addKept(R.id.grid_row, tile(context, prefs, art, data, b, listed = true), b.id.hashCode())
                    items.addItem(line[0].id.hashCode().toLong(), row)
                }
                RemoteViewsCompat.setRemoteAdapter(context, rv, id, R.id.list, items.build())
                rv.setPendingIntentTemplate(R.id.list, Widgets.rowTemplate(context, id))
                return mgr.updateAppWidget(id, rv)
            }
            rv.setViewVisibility(R.id.grid, View.VISIBLE)
            bads.chunked(cols).forEachIndexed { i, line ->
                val row = RemoteViews(context.packageName, R.layout.widget_bad_grid_row)
                row.removeAllViews(R.id.grid_row)
                for (b in line) row.addKept(R.id.grid_row, tile(context, prefs, art, data, b), b.id.hashCode())
                rv.addKept(R.id.grid, row, i)
            }
            mgr.updateAppWidget(id, rv)
        }

        /** Adds a child that later updates change in place. Rebuilding it instead would drop
            the tap of a finger that is already down, and fast taps would go missing. */
        private fun RemoteViews.addKept(parent: Int, child: RemoteViews, key: Int) =
            if (Build.VERSION.SDK_INT >= 31) addStableView(parent, child, key) else addView(parent, child)

        private fun tile(context: Context, prefs: Prefs, art: WidgetArt, d: TrackerData, bad: Habit, listed: Boolean = false): RemoteViews {
            val p = Palette(prefs)
            val rv = RemoteViews(context.packageName, R.layout.widget_bad_cell)
            val count = d.log[bad.id]?.get(Widgets.habitDay(context)) ?: 0
            val over = bad.limit > 0 && count >= bad.limit
            val color = if (over) p.overdue else p.text
            rv.setInt(R.id.card, "setImageAlpha", prefs.widgetAlpha * 255 / 100)

            val kind = Motion.kind(context, bad.icon, bad.emoji)
            val icon = if (kind != null) art.motion(kind, Motion.rest(context, kind, count), color) else art.icon(bad.icon, 22f, color)
            val frames = Motion.frames(context, bad.id, kind, count)
                // drawn on all cores: the first one is awaited by a finger
                .parallelStream().map { art.lit(kind, bad.icon, it, color) }.collect(Collectors.toList())
            rv.film(context, R.id.motion, frames, Motion.frameMs(context).toInt())
            rv.setViewVisibility(R.id.icon, if (icon != null && frames.isEmpty()) View.VISIBLE else View.GONE)
            if (icon != null) rv.setImageViewBitmap(R.id.icon, icon)
            rv.setTextViewText(R.id.emoji, if (icon != null) "" else bad.emoji.ifBlank { bad.name.trim().take(1).uppercase() })

            rv.setTextViewText(R.id.name, bad.name.ifBlank { bad.id })
            rv.setTextViewText(R.id.count, if (bad.limit > 0) "$count/${bad.limit}" else "$count")
            rv.setTextColor(R.id.count, color)
            // nothing to take back: the button stays in its place, dimmed
            rv.setTextColor(R.id.minus_face, if (count > 0) p.text else p.done)
            rv.setTextColor(R.id.plus_face, p.text)
            val last = d.lastEvent[bad.id]
            val now = SystemClock.elapsedRealtime()
            val ago = last?.let { Duration.between(it, LocalDateTime.now()).toMillis().coerceAtLeast(0) }
            if (listed) {
                rv.setViewVisibility(R.id.timer, View.GONE)
                rv.setViewVisibility(R.id.timers, View.VISIBLE)
            }
            for (timer in if (listed) listOf(R.id.timer_a, R.id.timer_b) else listOf(R.id.timer)) {
                rv.setTextColor(timer, p.muted)
                rv.setChronometer(timer, now - (ago ?: 0), null, ago != null)
                if (ago == null) rv.setTextViewText(timer, "—")
            }
            for ((view, type) in listOf(R.id.tile to Widgets.TYPE_BAD_INC, R.id.plus to Widgets.TYPE_BAD_INC, R.id.minus to Widgets.TYPE_BAD_DEC)) {
                // what is in a list answers through the list
                if (listed) rv.setOnClickFillInIntent(view, Intent().putExtra(Widgets.EXTRA_TYPE, type).putExtra(Widgets.EXTRA_ID, bad.id))
                else rv.setOnClickPendingIntent(view, tap(context, type, bad.id))
            }
            return rv
        }

        private fun tap(context: Context, type: String, id: String) =
            Widgets.broadcast(context, Widgets.ACTION_TAP, "bad/$type/${Uri.encode(id)}") {
                putExtra(Widgets.EXTRA_TYPE, type)
                putExtra(Widgets.EXTRA_ID, id)
            }
    }
}
