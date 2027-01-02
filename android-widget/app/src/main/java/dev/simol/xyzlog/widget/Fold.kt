package dev.simol.xyzlog.widget

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.concurrent.ConcurrentHashMap

/**
 * Lists that close up or make room, as in the app (`.xl-collapsing`): the rows that leave fade
 * under the ones that come up. A widget's list can't animate its rows, so a repaint that asks
 * for it compares the rows with the ones of the last repaint, and wraps each one that moves in
 * a layout whose own animation the launcher plays (`widget_rise.xml` and the others).
 * A task that goes elsewhere leaves by the side, and comes back from there in its new place.
 */
object Fold {
    /** The same as in `res/anim`. */
    private const val MS = 220L
    private const val SLOW_MS = 460L
    /** One that leaves by the side and comes back: `row_aside.xml`, then `row_back.xml`. */
    private const val MOVE_MS = 360L

    /** What a row of the new list does. Heights in pixels. */
    class Step(
        /** how far it comes from: positive from below, negative from above */
        val slide: Float = 0f,
        /** the rows that were right above it and are gone, and how far they go up themselves */
        val gone: List<Row> = emptyList(), val goneSlide: Float = 0f,
        /** they are only going elsewhere in the list */
        val aside: Boolean = false,
        /** a row that appears: how far down it is in the ones that appear together, and their height */
        val from: Float = 0f, val room: Float = 0f,
        /** a row that was elsewhere in the list */
        val back: Boolean = false,
    )

    private val shown = ConcurrentHashMap<String, List<Pair<String, Row>>>()
    private val main by lazy { Handler(Looper.getMainLooper()) }
    @Volatile private var asked = false
    @Volatile private var restAt = 0L

    /** The next repaint moves the rows from where they are now. */
    fun ask(group: String? = null, slow: Boolean = false) { turning = group; this.slow = slow; asked = true }

    /**
     * The tasks were edited, here or on another device: if any appears, leaves or goes elsewhere,
     * the next repaint moves the rows. What was asked before stays as it was asked.
     */
    fun changed() { if (!asked) ask() }

    /** For [ms] nothing moves: what covers the widget is on its way out, and would hide it. */
    fun hold(context: Context, ms: Long) {
        val app = context.applicationContext
        restAt = maxOf(restAt, SystemClock.uptimeMillis() + ms)
        main.postDelayed({ Thread { Widgets.repaintMain(app) }.start() }, ms + 5)
    }

    /** A task that leaves with its subtasks takes longer: there is more to close. */
    @Volatile var slow = false
        private set

    /** The group whose arrow turns with it. */
    @Volatile var turning: String? = null
        private set

    /** True for the one repaint that moves. */
    fun begin(): Boolean = asked.also { asked = false }

    /** After it: nothing is redrawn until the rows are in place, then they are drawn at rest. */
    fun started(context: Context, aside: Boolean = false) {
        val app = context.applicationContext
        val ms = if (slow) SLOW_MS else if (aside) MOVE_MS else MS
        restAt = SystemClock.uptimeMillis() + ms + 130
        main.postDelayed({ Thread { Widgets.repaintMain(app) }.start() }, ms + 135)
    }

    val moving get() = SystemClock.uptimeMillis() < restAt

    /**
     * The new [list], with what each row does if it [moves]. [key]: which list it is;
     * [most]: how many rows can be in sight.
     */
    fun steps(key: String, list: List<Row>, moves: Boolean, most: Int, height: (Row) -> Float): List<Pair<Row, Step?>> {
        val after = WidgetModel.keyed(list)
        val before = shown.put(key, after)
        if (!moves || before == null) return list.map { it to null }
        val places = places(before, after)
        val stays = inOrder(places)
        /** where the row was, if it only goes up or down to make room */
        fun at(i: Int) = if (i in stays) places[i] else -1
        val kept = stays.mapTo(HashSet()) { places[it] }
        val elsewhere = places.filterTo(HashSet()) { it >= 0 && it !in kept }
        fun tall(rows: List<Row>) = rows.sumOf { height(it).toDouble() }.toFloat()
        val out = mutableListOf<Pair<Row, Step?>>()
        var next = 0 // the first of the old rows not accounted for
        fun gone(until: Int) = (next until until).filter { it !in kept }.take(most)
        fun List<Int>.rows() = map { before[it].second }
        fun List<Int>.aside() = isNotEmpty() && all { it in elsewhere }
        var shift = 0f
        var since = 0 // rows since the first that moved: far below nobody sees them
        var i = 0
        while (i < after.size) {
            val row = after[i].second
            val at = at(i)
            if (at < 0) {
                val back = places[i] >= 0
                val run = (i until after.size).takeWhile { at(it) < 0 && places[it] >= 0 == back }.map { after[it].second }
                val room = tall(run.take(most))
                var from = 0f
                run.forEachIndexed { n, r ->
                    out.add(r to if (n < most) Step(from = from, room = room, back = back) else null)
                    from += height(r)
                }
                shift -= room
                i += run.size
                continue
            }
            val left = gone(at)
            val rise = shift
            shift += tall(left.rows())
            next = maxOf(next, at + 1)
            val moved = shift != 0f || left.isNotEmpty()
            if (moved) since++
            out.add(row to if (moved && since <= most) Step(shift, left.rows(), rise, left.aside()) else null)
            // it may be taller than it was: a description, the edge of the pinned tasks' box
            shift += height(before[at].second) - height(row)
            i++
        }
        val left = gone(before.size)
        if (left.isNotEmpty()) out.add(Row.End to Step(gone = left.rows(), goneSlide = shift, aside = left.aside()))
        return out
    }

    /** Where each row of [after] was in [before], or -1: a task is the same one in another group, or with another name. */
    private fun places(before: List<Pair<String, Row>>, after: List<Pair<String, Row>>): IntArray {
        val old = before.withIndex().associate { (i, r) -> r.first to i }
        val at = IntArray(after.size) { old[after[it].first] ?: -1 }
        val free = before.indices.filterTo(LinkedHashSet()) { before[it].second is Row.Task }
        at.forEach { free.remove(it) }
        for (i in at.indices) {
            val task = after[i].second as? Row.Task ?: continue
            if (at[i] >= 0) continue
            val was = free.find { (before[it].second as Row.Task).todo.text == task.todo.text } ?: continue
            at[i] = was
            free.remove(was)
        }
        // one that isn't there any more and one that wasn't there, right below the same row
        for (i in at.indices) {
            val was = if (i == 0) 0 else if (at[i - 1] >= 0) at[i - 1] + 1 else continue
            if (at[i] < 0 && after[i].second is Row.Task && free.remove(was)) at[i] = was
        }
        return at
    }

    /** The most rows that are still in the order they were in: the others are the ones that moved. */
    private fun inOrder(at: IntArray): Set<Int> {
        val best = IntArray(at.size)
        val prev = IntArray(at.size) { -1 }
        for (i in at.indices) if (at[i] >= 0) {
            best[i] = 1
            for (j in 0 until i) if (at[j] in 0 until at[i] && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j }
        }
        val out = HashSet<Int>()
        var i = best.indices.maxByOrNull { best[it] } ?: return out
        if (best[i] == 0) return out
        while (i >= 0) { out.add(i); i = prev[i] }
        return out
    }
}
