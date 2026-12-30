package dev.simol.xyzlog.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.LinearGradient
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.util.LruCache
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.PathParser
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TaskPriority
import org.json.JSONArray
import org.json.JSONObject

/** Widget colours: tinted with the app's accent or with their own; monochrome when that is neutral. */
class Palette(prefs: Prefs) {
    private val accent = (if (prefs.widgetAccentDiffers) prefs.widgetOwnAccent else prefs.appAccent)
        .takeIf { it.isNotEmpty() }?.let { runCatching { Color.parseColor(it) }.getOrNull() }

    // the clearer the card, the more the quiet colours lean towards white: what is behind
    // the widget may well be light
    private val clear = ((70 - prefs.widgetAlpha) / 50f).coerceIn(0f, 1f)
    private fun quiet(solid: Long, bare: Long) = ColorUtils.blendARGB(solid.toInt(), bare.toInt(), clear)

    val text = quiet(0xFFECECEE, 0xFFFFFFFF)
    val muted = quiet(0xFF9A9AA0, 0xFFE2E2E6)
    val tab = quiet(0xFF85858B, 0xFFD6D6DA)
    val done = quiet(0xFF85858B, 0xFFDCDCE0)
    val faint = if (clear > 0f) 0x59FFFFFF else 0x38FFFFFF
    /** a day without the habit */
    val missed = if (clear > 0f) 0x4DFFFFFF else 0x24FFFFFF
    val overdue = quiet(0xFFE0645F, 0xFFFFB9B4)
    /** box outlines */
    val line = accent?.let { ColorUtils.blendARGB(it, Color.WHITE, 0.5f) } ?: quiet(0xFF8E8E94, 0xFFE6E6EA)
    /** what is done: boxes, slices, dots */
    val fill = accent ?: 0xFFD9D9DD.toInt()
    /** the check on top of [fill] */
    val onFill = if (ColorUtils.calculateLuminance(fill) > 0.35) 0xFF19191B.toInt() else Color.WHITE

    fun priority(p: TaskPriority): Int? = when (p) {
        TaskPriority.HIGHEST -> 0xFFD9706C.toInt()
        TaskPriority.HIGH -> 0xFFD39A66.toInt()
        TaskPriority.LOW -> 0xFF7E9F89.toInt()
        TaskPriority.LOWEST -> 0xFF667C6E.toInt()
        TaskPriority.NONE -> null
    }
}

/**
 * The small drawings of the widgets, same shapes as the PC app (`render.ts`). Bitmaps are
 * cached and reused so an update carries each one only once.
 */
class WidgetArt(context: Context, private val p: Palette) {
    private val app = context.applicationContext
    private val d = app.resources.displayMetrics.density
    private fun dp(v: Float) = v * d

    private fun draw(key: String, w: Float, h: Float, block: Canvas.(Paint) -> Unit): Bitmap {
        val k = "$key/${p.fill}/${p.line}/${p.faint}/$d"
        cache.get(k)?.let { return it }
        val b = Bitmap.createBitmap(dp(w).toInt(), dp(h).toInt(), Bitmap.Config.ARGB_8888)
        Canvas(b).block(Paint(Paint.ANTI_ALIAS_FLAG))
        cache.put(k, b)
        return b
    }

    private fun Canvas.outline(paint: Paint, r: RectF) {
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = dp(1.4f)
        paint.color = p.line
        drawRoundRect(r, dp(4.5f), dp(4.5f), paint)
    }

    private fun box() = dp(0.9f).let { RectF(it, it, dp(BOX) - it, dp(BOX) - it) }

    fun check(done: Boolean): Bitmap = draw("check$done", BOX, BOX) { paint ->
        val r = box()
        if (!done) return@draw outline(paint, r)
        paint.color = p.fill
        drawRoundRect(RectF(0f, 0f, dp(BOX), dp(BOX)), dp(5f), dp(5f), paint)
        paint.color = p.onFill
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = dp(1.9f)
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeJoin = Paint.Join.ROUND
        drawPath(mark(), paint)
    }

    private fun mark() = Path().apply {
        moveTo(dp(BOX * .27f), dp(BOX * .53f))
        lineTo(dp(BOX * .43f), dp(BOX * .69f))
        lineTo(dp(BOX * .74f), dp(BOX * .34f))
    }

    /** A sliced box on its way from one count to another. */
    class Slices(val from: Int, val to: Int, val goal: Int)

    /** One moment (0 to 1) of the box after a tap, going from [before] to [after]; see [Tick]. */
    fun ticking(before: Bitmap, after: Bitmap, play: Tick.Play, t: Float, slices: Slices? = null): Bitmap {
        fun span(a: Float, b: Float) = ((t - a) / (b - a)).coerceIn(0f, 1f)
        val side = dp(TICK_BOX)
        val b = Bitmap.createBitmap(side.toInt(), side.toInt(), Bitmap.Config.ARGB_8888)
        val depth = if (play.undo) .16f else .3f
        val settle = span(.2f, 1f)
        // pressed in, then a spring that goes past its size and comes to rest
        val size = if (t < .2f) 1 - depth * (1 - (1 - span(0f, .16f)).let { it * it })
        else 1 - depth * kotlin.math.cos(settle * 9f) * kotlin.math.exp(-4.2f * settle) * (1 - settle)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        Canvas(b).apply {
            translate(side / 2, side / 2)
            // the snap sends a ring outwards
            val ring = span(.2f, .62f)
            if (play.complete && !play.undo && ring > 0 && ring < 1) {
                val r = dp(BOX) / 2 * (1 + .34f * (1 - (1 - ring) * (1 - ring)))
                paint.style = Paint.Style.STROKE
                paint.strokeWidth = dp(1.6f) * (1 - ring)
                paint.color = ColorUtils.setAlphaComponent(p.fill, (200 * (1 - ring)).toInt())
                drawRoundRect(-r, -r, r, r, dp(6f), dp(6f), paint)
            }
            // one slice more: sparks where the fill was going
            val fly = span(.24f, .72f)
            if (slices != null && !play.complete && !play.undo && fly > 0 && fly < 1) {
                paint.style = Paint.Style.STROKE
                paint.strokeCap = Paint.Cap.ROUND
                paint.strokeWidth = dp(1.1f)
                paint.color = ColorUtils.setAlphaComponent(p.text, (230 * (1 - fly)).toInt())
                for ((x, y) in listOf(1f to .12f, .8f to .8f, .12f to 1f)) {
                    val from = dp(BOX) * (.55f + .1f * fly)
                    val to = dp(BOX) * (.55f + .16f * kotlin.math.sin(Math.PI.toFloat() * fly) + .1f * fly)
                    drawLine(x * from, y * from, x * to, y * to, paint)
                }
            }
            scale(size, size)
            translate(-dp(BOX) / 2, -dp(BOX) / 2)
            if (slices != null && (!play.complete || play.undo)) {
                val k = span(.14f, .66f) - 1
                val run = 1 + 2.9f * k * k * k + 1.9f * k * k
                val at = ((slices.from + (slices.to - slices.from) * run) / slices.goal).coerceIn(0f, 1f)
                return@apply drawSlices(paint, at, slices.goal, edge = k < 0 && at > 0 && at < 1)
            }
            if (!play.complete || play.undo) {
                drawBitmap(if (t < .18f) before else after, 0f, 0f, null)
                return@apply
            }
            // the last slice shoots in, then the box is one
            if (slices != null) drawSlices(paint, (slices.from + span(0f, .2f)) / slices.goal, slices.goal, edge = t < .2f)
            else drawBitmap(before, 0f, 0f, null)
            val fill = if (slices != null) span(.18f, .32f) else span(.08f, .3f)
            if (fill > 0) {
                val r = dp(BOX) / 2 * (.35f + .65f * fill)
                val c = dp(BOX) / 2
                paint.style = Paint.Style.FILL
                paint.color = ColorUtils.setAlphaComponent(p.fill, (255 * fill).toInt())
                drawRoundRect(c - r, c - r, c + r, c + r, dp(5f), dp(5f), paint)
            }
            val drawn = 1 - (1 - span(.26f, .62f)).let { it * it * it }
            if (drawn > 0) {
                val m = PathMeasure(mark(), false)
                val part = Path().also { m.getSegment(0f, m.length * drawn, it, true) }
                paint.style = Paint.Style.STROKE
                paint.strokeWidth = dp(1.9f)
                paint.strokeCap = Paint.Cap.ROUND
                paint.strokeJoin = Paint.Join.ROUND
                paint.color = p.onFill
                drawPath(part, paint)
            }
        }
        return b
    }

    /** The light that crosses a ticked row, one pixel high: the view stretches it. */
    fun sweep(t: Float): Bitmap = draw("sweep${(t * 100).toInt()}", 48f, 1f) { paint ->
        val k = ((t - .12f) / .8f).coerceIn(0f, 1f)
        val at = (-.25f + 1.5f * (1 - (1 - k) * (1 - k))) * width
        val color = ColorUtils.setAlphaComponent(p.fill, (90 * (1 - k)).toInt())
        paint.shader = LinearGradient(at - width * .3f, 0f, at + width * .12f, 0f,
            intArrayOf(Color.TRANSPARENT, color, Color.TRANSPARENT), floatArrayOf(0f, .75f, 1f), Shader.TileMode.CLAMP)
        if (k > 0 && k < 1) drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
    }

    /** A daily goal: the box is cut in `goal` diagonal bands that fill up one by one. */
    fun slices(count: Int, goal: Int): Bitmap =
        if (count >= goal) check(true) else draw("slice$count/$goal", BOX, BOX) { drawSlices(it, count / goal.toFloat(), goal) }

    /** [filled]: 0 to 1 of the way across. [edge]: brighten the border of the fill, which is moving. */
    private fun Canvas.drawSlices(paint: Paint, filled: Float, goal: Int, edge: Boolean = false) {
        val r = box()
        save()
        clipPath(Path().apply { addRoundRect(r, dp(4.5f), dp(4.5f), Path.Direction.CW) })
        val s = dp(BOX)
        // everything above the anti-diagonal x + y = t
        val t = 2 * s * filled
        paint.style = Paint.Style.FILL
        paint.color = p.fill
        drawPath(Path().apply { moveTo(0f, 0f); lineTo(t, 0f); lineTo(0f, t); close() }, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = dp(1f)
        paint.color = p.faint
        for (i in 1 until goal) (2 * s * i / goal).let { drawLine(it, 0f, 0f, it, paint) }
        if (edge) {
            paint.strokeWidth = dp(1.5f)
            paint.color = p.text
            drawLine(t, 0f, 0f, t, paint)
        }
        restore()
        outline(paint, r)
    }

    /** A free counter: just the number. */
    fun count(n: Int): Bitmap = draw("count$n", BOX, BOX) { paint ->
        outline(paint, box())
        paint.style = Paint.Style.FILL
        paint.color = if (n > 0) p.text else p.muted
        paint.textAlign = Paint.Align.CENTER
        paint.textSize = dp(if (n > 99) 6.5f else if (n > 9) 8f else 9.5f)
        paint.typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        drawText("$n", dp(BOX / 2), dp(BOX / 2) - (paint.ascent() + paint.descent()) / 2, paint)
    }

    /** The last days, oldest first. The [shown] one is ringed; today ([now]) keeps a faint ring meanwhile. */
    fun days(done: List<Boolean>, shown: Int = done.lastIndex, now: Int = done.lastIndex, k: Float = 1f): Bitmap =
        draw("days$k/$shown/$now/" + done.joinToString("") { if (it) "1" else "0" }, k * (6.5f * done.size + 1), k * 8f) { paint ->
            done.forEachIndexed { i, on ->
                val x = dp(k * (6.5f * i + 3.7f))
                paint.style = Paint.Style.FILL
                paint.color = if (on) p.fill else p.missed
                val ring = i == shown || i == now
                if (!ring || on) drawCircle(x, dp(k * 4f), dp(k * if (ring) 1.7f else 2.1f), paint)
                if (ring) {
                    paint.style = Paint.Style.STROKE
                    paint.strokeWidth = dp(maxOf(.8f, k))
                    paint.color = if (i == shown) p.line else p.missed
                    drawCircle(x, dp(k * 4f), dp(k * 3.2f), paint)
                }
            }
        }

    fun dot(color: Int): Bitmap = draw("dot$color", 6f, 6f) { paint ->
        paint.color = color
        drawCircle(dp(3f), dp(3f), dp(2.8f), paint)
    }

    /** The lines that join subtasks to the box of their task, as on the PC (`.xl-branch`).
        [mid]: where the middle of the box is in a row [height] tall, in pixels. */
    fun branch(b: MarkdownParser.Branch, mid: Float, height: Float): Bitmap =
        draw("branch$b/$mid/$height/${p.muted}", BOX_MID + b.level * NEST + 1, height / dp(1f)) { paint ->
            fun x(level: Int) = dp(BOX_MID + level * NEST)
            val half = dp(BOX / 2)
            paint.color = ColorUtils.setAlphaComponent(p.muted, 140)
            paint.strokeWidth = dp(1f)
            b.open.forEachIndexed { at, on -> if (on) drawLine(x(at), 0f, x(at), height, paint) }
            if (b.level > 0) {
                val from = x(b.level - 1)
                if (!b.open.last()) drawLine(from, 0f, from, mid + dp(.5f), paint)
                drawLine(from + dp(.5f), mid, x(b.level) - half, mid, paint)
            }
            if (b.parent) drawLine(x(b.level), mid + half, x(b.level), height, paint)
        }

    /** A heading's arrow: down when its group is open, to the right when closed. */
    fun arrow(shut: Boolean, color: Int): Bitmap = draw("arrow$shut/$color", 10f, 10f) { paint ->
        if (shut) rotate(-90f, dp(5f), dp(5f))
        paint.color = color
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = dp(1.3f)
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeJoin = Paint.Join.ROUND
        drawPath(Path().apply { moveTo(dp(2.2f), dp(3.6f)); lineTo(dp(5f), dp(6.4f)); lineTo(dp(7.8f), dp(3.6f)) }, paint)
    }

    /** What is attached to a task, as in the app: up to three small tiles, then how many more. */
    fun media(paths: List<String>, size: Float): Bitmap {
        val shown = paths.take(3).map { it to Thumbs.of(app, it) }
        val more = if (paths.size > 3) "+${paths.size - 3}" else ""
        val key = shown.joinToString("|") { (path, thumb) -> "$path${thumb != null}" }
        return draw("media$key/$more/$size/${p.muted}", shown.size * (size + 3) - 3 + if (more.isEmpty()) 0f else 16f, size) { paint ->
            shown.forEachIndexed { i, (_, thumb) ->
                val x = dp(i * (size + 3))
                val edge = dp(.4f)
                val r = RectF(x + edge, edge, x + dp(size) - edge, dp(size) - edge)
                val tile = Path().apply { addRoundRect(r, dp(4f), dp(4f), Path.Direction.CW) }
                paint.style = Paint.Style.FILL
                if (thumb != null) {
                    // a shader, not a clip: its corners come out smooth
                    val scale = r.width() / thumb.width
                    paint.shader = android.graphics.BitmapShader(thumb, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                        setLocalMatrix(android.graphics.Matrix().apply { setScale(scale, scale); postTranslate(r.left, r.top) })
                    }
                    paint.isFilterBitmap = true
                    drawPath(tile, paint)
                    paint.shader = null
                } else icon(Glyph.FILE, size * .5f, p.muted)?.let { drawBitmap(it, r.centerX() - it.width / 2f, r.centerY() - it.height / 2f, null) }
                paint.color = p.faint
                paint.style = Paint.Style.STROKE
                paint.strokeWidth = dp(.8f)
                drawPath(tile, paint)
            }
            if (more.isNotEmpty()) {
                paint.style = Paint.Style.FILL
                paint.color = p.muted
                paint.textSize = dp(10f)
                drawText(more, dp(3 * (size + 3)), dp(size) / 2 + dp(3.6f), paint)
            }
        }
    }

    /** An icon token from the vault ("lucide-pill", "nf-coffee"…), or null if unknown. */
    fun icon(token: String, size: Float, color: Int): Bitmap? {
        if (token.isBlank()) return null
        val cigarette = token == "xl-cig" || token == "nf-cigarette"
        val glyph = if (token.length == 1) token else icons(app).optJSONObject("nf")?.optString(token.removePrefix("nf-")).orEmpty()
        val shape = icons(app).optJSONObject("lucide")?.optString(token.removePrefix("lucide-")).orEmpty()
        if (!cigarette && glyph.isEmpty() && shape.isEmpty()) return null
        return draw("icon$token/$size/$color", size, size) { paint ->
            paint.color = color
            if (!cigarette && glyph.isNotEmpty() && !token.startsWith("lucide-")) {
                paint.typeface = nerd(app)
                paint.textSize = dp(size)
                val b = android.graphics.Rect()
                paint.getTextBounds(glyph, 0, glyph.length, b)
                // the glyphs vary a lot in size: fit the drawn part, not the em box
                paint.textSize = dp(size) * dp(size) * .94f / maxOf(b.width(), b.height(), 1)
                paint.getTextBounds(glyph, 0, glyph.length, b)
                drawText(glyph, dp(size) / 2 - b.exactCenterX(), dp(size) / 2 - b.exactCenterY(), paint)
                return@draw
            }
            scale(dp(size) / 24f, dp(size) / 24f)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 2f
            paint.strokeCap = Paint.Cap.ROUND
            paint.strokeJoin = Paint.Join.ROUND
            if (!cigarette) return@draw drawPath(PathParser.createPathFromPathData(shape), paint)
            drawPath(PathParser.createPathFromPathData("M19.2 6.5c-.9-.6-1.2-1.7-.5-2.5c.7-.8 .4-1.8-.4-2.3"), paint.apply { strokeWidth = 1.5f })
            paint.strokeWidth = 2f
            rotate(-35f, 12f, 12f)
            drawRoundRect(2.5f, 9.5f, 21.5f, 14.5f, 2.5f, 2.5f, paint)
            drawLine(8f, 9.5f, 8f, 14.5f, paint)
        }
    }

    /** One frame of an animated icon ([Motion]): taller than the icon, so things can leave it. */
    fun motion(kind: String, steps: JSONArray, color: Int): Bitmap {
        val b = Bitmap.createBitmap(dp(MOTION_BOX).toInt(), dp(MOTION_BOX).toInt(), Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            strokeWidth = Motion.stroke(app, kind)
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        Canvas(b).apply {
            translate((b.width - dp(MOTION)) / 2, (b.height - dp(MOTION)) / 2)
            scale(dp(MOTION) / 512f, dp(MOTION) / 512f)
            for (i in 0 until steps.length()) {
                val s = steps.getJSONArray(i)
                val op = s.getString(0)
                paint.style = if (op == "s") Paint.Style.STROKE else Paint.Style.FILL
                paint.color = color
                paint.alpha = (Color.alpha(color) * s.getDouble(2)).toInt()
                paint.xfermode = if (op == "e") PorterDuffXfermode(PorterDuff.Mode.DST_OUT) else null
                drawPath(PathParser.createPathFromPathData(s.getString(1)), paint)
            }
        }
        return b
    }

    /** One frame of a bad habit's icon after a tap: tinted, with its light around it. */
    fun lit(kind: String?, icon: String, frame: Motion.Frame, color: Int): Bitmap {
        val key = "$icon/${frame.key}/$color/$d"
        return frames.get(key) ?: drawLit(kind, icon, frame, color).also { frames.put(key, it) }
    }

    private fun drawLit(kind: String?, icon: String, frame: Motion.Frame, color: Int): Bitmap {
        val tinted = ColorUtils.blendARGB(color, frame.tint, frame.light)
        val b = if (kind != null && frame.steps != null) motion(kind, frame.steps, tinted)
        else Bitmap.createBitmap(dp(MOTION_BOX).toInt(), dp(MOTION_BOX).toInt(), Bitmap.Config.ARGB_8888).also { box ->
            icon(icon, 22f, tinted)?.let { Canvas(box).apply { scale(frame.size, frame.size, box.width / 2f, box.height / 2f) }.drawBitmap(it, (box.width - it.width) / 2f, (box.height - it.height) / 2f, null) }
        }
        if (frame.light > 0) {
            val c = b.width / 2f
            val inner = ColorUtils.setAlphaComponent(frame.tint, (255 * Motion.glowAlpha(app) * frame.light).toInt())
            Canvas(b).drawCircle(c, c, c, Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = RadialGradient(c, c, c, inner, ColorUtils.setAlphaComponent(frame.tint, 0), Shader.TileMode.CLAMP)
                xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OVER)
            })
        }
        return b
    }

    companion object {
        const val BOX = 15f
        /** the middle of a task's box from the row's edge, and how much further in a subtask's is */
        private const val BOX_MID = 14f
        const val NEST = 18f
        /** room around the box for its animation */
        private const val TICK_BOX = 21f
        private const val MOTION = 28f
        /** the drawing area around an animated icon, in dp: its column in widget_bad_cell */
        private const val MOTION_BOX = 44f
        private val cache = LruCache<String, Bitmap>(160)
        /** frames of the latest plays, about 60 KB each */
        private val frames = LruCache<String, Bitmap>(90)

        @Volatile private var parsed: JSONObject? = null
        private fun icons(context: Context): JSONObject = parsed
            ?: JSONObject(context.assets.open("icons.json").bufferedReader().use { it.readText() }).also { parsed = it }

        @Volatile private var font: Typeface? = null
        private fun nerd(context: Context): Typeface = font
            ?: Typeface.createFromAsset(context.assets, "webui/fonts/SymbolsNerdFontMono-Regular.ttf").also { font = it }
    }
}
