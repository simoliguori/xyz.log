package dev.simol.xyzlog.widget

import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * The animated bad-habit icons. The scenes are drawn once, in the web UI's `motion.ts`;
 * `gen-icons.mjs` samples them into `assets/motion.json`.
 */
object Motion {
    private class Play(val start: Long, val delta: Int)
    private val playing = ConcurrentHashMap<String, Play>()
    private val main = Handler(Looper.getMainLooper())

    @Volatile private var parsed: JSONObject? = null
    private fun json(context: Context): JSONObject = parsed
        ?: JSONObject(context.assets.open("motion.json").bufferedReader().use { it.readText() }).also { parsed = it }

    fun stroke(context: Context, kind: String): Float =
        json(context).getJSONObject("scenes").getJSONObject(kind).getDouble("stroke").toFloat()

    /** The scene for a habit's icon (or emoji, when it has no icon), if there is one. */
    fun kind(context: Context, icon: String, emoji: String): String? {
        val token = icon.ifBlank { emoji }
        val scenes = json(context).getJSONObject("scenes")
        return scenes.keys().asSequence().find { k ->
            val t = scenes.getJSONObject(k).getJSONArray("tokens")
            (0 until t.length()).any { t.getString(it) == token }
        }
    }

    private fun variant(context: Context, kind: String, n: Int): JSONArray {
        val v = json(context).getJSONObject("scenes").getJSONObject(kind).getJSONArray("variants")
        return v.getJSONArray(Math.floorMod(n, v.length()))
    }

    /** The icon at rest, with `count` taken today. */
    fun rest(context: Context, kind: String, count: Int): JSONArray = variant(context, kind, count).getJSONArray(0)

    /** Play habit `id`'s icon: forwards for one more, backwards when one is taken back. */
    fun play(context: Context, id: String, delta: Int) {
        val app = context.applicationContext
        val data = dev.simol.xyzlog.data.TrackerStore.data(app)
        val habit = data.badHabits.find { it.id == id } ?: return
        val kind = kind(app, habit.icon, habit.emoji)
        val mine = Play(SystemClock.uptimeMillis(), delta)
        playing[id] = mine
        val length = length(app, kind) * frameMs(app)
        // the frames end in a long pause at rest: swap in the still icon during it
        main.postDelayed({
            if (playing.remove(id, mine)) Thread { Widgets.repaintBad(app) }.start()
        }, length + 300)
    }

    fun frameMs(context: Context) = json(context).getLong("frameMs")

    private fun length(context: Context, kind: String?) = if (kind == null) STILL_FRAMES else variant(context, kind, 0).length()

    /** What to draw at one moment: the scene ([steps] is null when the icon has none, which only changes
        [size]) and its light. */
    class Frame(val steps: JSONArray?, val tint: Int, val light: Float, val key: String, val size: Float = 1f)

    /** The frames still to show for `id`, whose count is now `count`; empty when at rest. */
    fun frames(context: Context, id: String, kind: String?, count: Int): List<Frame> {
        val p = playing[id] ?: return emptyList()
        val scene = kind?.let { variant(context, it, if (p.delta > 0) count - 1 else count) }
        val glow = json(context).getJSONObject("glow")
        val curve = glow.getJSONArray("curve")
        val tint = Color.parseColor(glow.getString(if (p.delta > 0) "add" else "remove"))
        val hop = json(context).getJSONArray("hop").getJSONArray(if (p.delta > 0) 0 else 1)
        val last = length(context, kind) - 1
        val from = ((SystemClock.uptimeMillis() - p.start) / frameMs(context)).toInt()
        return (from..last).map { i ->
            val light = curve.getDouble(i * (curve.length() - 1) / last).toFloat()
            val variant = if (p.delta > 0) count - 1 else count
            Frame(scene?.getJSONArray(if (p.delta > 0) i else last - i), tint, light, "$kind/${variant % 4}/$tint/$i", if (scene == null) hop.getDouble(i * (hop.length() - 1) / last).toFloat() else 1f)
        }
    }

    fun glowAlpha(context: Context) = json(context).getJSONObject("glow").getDouble("alpha").toFloat()

    /** how long an icon without a scene stays lit */
    private const val STILL_FRAMES = 30
}
