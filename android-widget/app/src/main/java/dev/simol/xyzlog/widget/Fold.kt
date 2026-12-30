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
 */
object Fold {
    /** The same as in `res/anim`. */
    private const val MS = 220L
    private const val SLOW_MS = 460L

    /** What a row of the new list does. Heights in pixels. */
    class Step(
        /** how far it comes from: positive from below, negative from above */
        val slide: Float = 0f,
        /** the rows that were right above it and are gone, and how far they go up themselves */
        val gone: List<Row> = emptyList(), val goneSlide: Float = 0f,
        /** a row that appears: how far down it is in the ones that appear together, and their height */
        val from: Float = 0f, val room: Float = 0f,
    )

    private val shown = ConcurrentHashMap<String, List<Pair<String, Row>>>()
    private val main by lazy { Handler(Looper.getMainLooper()) }
    @Volatile private var asked = false
    @Volatile private var restAt = 0L

    /** The next repaint moves the rows from where they are now. */
    fun ask(group: String? = null, slow: Boolean = false) { turning = group; this.slow = slow; asked = true }

    /** A task that leaves with its subtasks takes longer: there is more to close. */
    @Volatile var slow = false
        private set

    /** The group whose arrow turns with it. */
    @Volatile var turning: String? = null
        private set

    /** True for the one repaint that moves. */
    fun begin(): Boolean = asked.also { asked = false }

    /** After it: nothing is redrawn until the rows are in place, then they are drawn at rest. */
    fun started(context: Context) {
        val app = context.applicationContext
        val ms = if (slow) SLOW_MS else MS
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
        val old = before.withIndex().associate { (i, r) -> r.first to i }
        val now = after.mapTo(HashSet()) { it.first }
        fun tall(rows: List<Row>) = rows.sumOf { height(it).toDouble() }.toFloat()
        val out = mutableListOf<Pair<Row, Step?>>()
        var next = 0 // the first of the old rows not accounted for
        fun gone(until: Int) = if (until <= next) emptyList()
        else before.subList(next, until).filter { it.first !in now }.take(most).map { it.second }
        var shift = 0f
        var since = 0 // rows since the first that moved: far below nobody sees them
        var i = 0
        while (i < after.size) {
            val (rowKey, row) = after[i]
            val at = old[rowKey]
            if (at == null) {
                val run = after.drop(i).takeWhile { it.first !in old }.map { it.second }
                val room = tall(run.take(most))
                var from = 0f
                run.forEachIndexed { n, r ->
                    out.add(r to if (n < most) Step(from = from, room = room) else null)
                    from += height(r)
                }
                shift -= room
                i += run.size
                continue
            }
            val left = gone(at)
            val rise = shift
            shift += tall(left)
            next = maxOf(next, at + 1)
            val moved = shift != 0f || left.isNotEmpty()
            if (moved) since++
            out.add(row to if (moved && since <= most) Step(shift, left, rise) else null)
            i++
        }
        val left = gone(before.size)
        if (left.isNotEmpty()) out.add(Row.End to Step(gone = left, goneSlide = shift))
        return out
    }
}
