package dev.simol.xyzlog.widget

import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.widget.RemoteViews
import dev.simol.xyzlog.R
import java.util.concurrent.ConcurrentHashMap

/**
 * What a ticked row does: the box is pressed in, snaps back a bit too big and settles, the
 * check is drawn, and a light crosses the row. Undoing it is a smaller snap.
 */
object Tick {
    const val FRAME_MS = 24
    private const val FRAMES = 22

    /** [complete]: the row is now done, not just one step further */
    class Play(val complete: Boolean, val undo: Boolean) {
        /** when it was first drawn, 0 before; a repaint in the middle goes on from there */
        @Volatile var start = 0L
    }

    private val playing = ConcurrentHashMap<String, Play>()
    private val main = Handler(Looper.getMainLooper())

    /** Call before the edit, so the repaint it causes plays. [key]: a habit's id or a task's new line. */
    fun play(context: Context, key: String, complete: Boolean, undo: Boolean) {
        val app = context.applicationContext
        val mine = Play(complete, undo)
        playing[key] = mine
        // the frames end in a long pause at rest: the still box takes over during it
        main.postDelayed({
            if (playing.remove(key, mine)) Thread { Widgets.repaintMain(app) }.start()
        }, FRAMES * FRAME_MS + 350L)
    }

    /** The moments still to show, 0 to 1; null at rest. */
    fun pending(key: String): Pair<Play, List<Float>>? {
        val p = playing[key] ?: return null
        val now = SystemClock.uptimeMillis()
        if (p.start == 0L) p.start = now
        val from = ((now - p.start) / FRAME_MS).toInt().coerceAtMost(FRAMES)
        return p to (from..FRAMES).map { it / FRAMES.toFloat() }
    }
}

/** Puts an animation in [slot], or takes the last one away. The final frame stays on for a second. */
fun RemoteViews.film(context: Context, slot: Int, frames: List<Bitmap>, frameMs: Int, layout: Int = R.layout.widget_frame) {
    removeAllViews(slot)
    if (frames.isEmpty()) return
    val flipper = RemoteViews(context.packageName, R.layout.widget_flipper)
    flipper.setInt(R.id.flipper, "setFlipInterval", frameMs)
    for (f in frames + List(1000 / frameMs) { frames.last() }) {
        flipper.addView(R.id.flipper, RemoteViews(context.packageName, layout).apply { setImageViewBitmap(R.id.frame, f) })
    }
    addView(slot, flipper)
}
