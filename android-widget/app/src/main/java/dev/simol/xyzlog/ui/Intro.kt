package dev.simol.xyzlog.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asComposePath
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material3.Text
import dev.simol.xyzlog.widget.Tokens

/*
 * Boot motion-graphic — the same "pen-writing" brand animation as the Windows
 * widget (index.html boot splash): five strokes draw the xyz mark in order,
 * the wordmark fades in, then the whole lockup flies to the top-left as a glass
 * veil dissolves. Faithful to docs/brand/motion.md timings.
 */

private data class Pen(val a: Offset, val b: Offset, val start: Int, val dur: Int, val layer: Int)

// design space = 240 units (SVG viewBox 40..200). layer indexes LAYERS in Glass.kt order.
private val PENS = listOf(
    Pen(Offset(199.56f, 199.56f), Offset(120f, 120f), 0, 175, 2),   // back-slash lower
    Pen(Offset(120f, 120f), Offset(40.44f, 40.44f), 215, 175, 2),   // back-slash upper
    Pen(Offset(34f, 56f), Offset(206f, 56f), 430, 210, 0),          // plate top
    Pen(Offset(199.56f, 40.44f), Offset(40.44f, 199.56f), 680, 290, 3), // diagonal
    Pen(Offset(34f, 184f), Offset(206f, 184f), 1010, 210, 1),       // plate bottom
)
private const val WRITE_MS = 1220

@Composable
fun IntroOverlay(onDone: () -> Unit) {
    val write = remember { Animatable(0f) }
    val fly = remember { Animatable(0f) }
    var veil by remember { mutableFloatStateOf(1f) }

    LaunchedEffect(Unit) {
        write.animateTo(1f, tween(WRITE_MS, easing = LinearEasing))
        // hold a beat so the finished mark reads, then fly to the corner
        write.animateTo(1f, tween(220))
        fly.animateTo(1f, tween(760, easing = FastOutSlowInEasing))
        onDone()
    }
    // the veil dissolves across the whole intro (1.5s), like xl-veil-out
    val veilAnim = remember { Animatable(1f) }
    LaunchedEffect(Unit) { veilAnim.animateTo(0f, tween(1500)) }
    veil = veilAnim.value

    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        GlassVeil(alpha = veil)

        // lockup: starts centered, flies up-left and shrinks as `fly` → 1
        val t = fly.value
        val dx = (-120 * t).dp
        val dy = (-260 * t).dp
        Column(
            modifier = Modifier
                .offset(dx, dy)
                .scale(1f - 0.78f * t)
                .alpha(1f - 0.15f * t),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            WritingMark(progress = write.value, size = 96)
            Text(
                "xyz.log",
                style = TextStyle(
                    fontFamily = GroteskFont,
                    fontWeight = FontWeight.Medium,
                    fontSize = 24.sp,
                    color = Tokens.text,
                    textAlign = TextAlign.Center,
                ),
                modifier = Modifier.alpha(wordAlpha(write.value) * (1f - t)),
            )
        }
    }
}

/** Wordmark appears ~0.55s into the writing (b-word-in). */
private fun wordAlpha(p: Float): Float {
    val at = 0.55f / (WRITE_MS / 1000f) // start as fraction of write progress
    return ((p - at) / 0.35f).coerceIn(0f, 1f)
}

@Composable
private fun WritingMark(progress: Float, size: Int) {
    Canvas(Modifier.size(size.dp)) {
        val t = progress * WRITE_MS
        for (pen in PENS) {
            val local = ((t - pen.start) / pen.dur).coerceIn(0f, 1f)
            if (local <= 0f) continue
            revealLayer(pen, local)
        }
    }
}

/** Clip the pen's target polygon to the swept thick stroke, then paint it. */
private fun DrawScope.revealLayer(pen: Pen, local: Float) {
    val sx = size.width / 240f
    val sy = size.height / 240f
    // partial centerline a→b, in device px
    val full = android.graphics.Path().apply {
        moveTo(pen.a.x * sx, pen.a.y * sy)
        lineTo(pen.b.x * sx, pen.b.y * sy)
    }
    val pm = android.graphics.PathMeasure(full, false)
    val seg = android.graphics.Path()
    pm.getSegment(0f, pm.length * local, seg, true)
    // thicken the swept segment into a fill region (stroke width 26 in design space)
    val outline = android.graphics.Path()
    android.graphics.Paint().apply {
        style = android.graphics.Paint.Style.STROKE
        strokeWidth = 26f * sx
        strokeCap = android.graphics.Paint.Cap.ROUND
        strokeJoin = android.graphics.Paint.Join.ROUND
    }.getFillPath(seg, outline)
    clipPath(outline.asComposePath()) {
        drawLayerPoly(pen.layer)
    }
}

/* draw one of the brand layers (reused from Glass.kt geometry) */
private fun DrawScope.drawLayerPoly(index: Int) {
    val path = brandLayerPath(index, size.width, size.height)
    drawPath(path, brush = brandLayerBrush(index, size))
}
