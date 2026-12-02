package dev.simol.xyzlog.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.simol.xyzlog.widget.Tokens

/*
 * "Pseudo-glassmorphic" surface, mirroring the Windows widget's .xl-tile /
 * .xl-task-modal: a translucent fill with a 1px luminous top edge and a soft
 * border. Android can't blur the wallpaper behind an in-app view, so the glass
 * is approximated with translucency + the lit edge + a subtle vertical sheen.
 */
fun Modifier.glass(
    radius: Dp = 14.dp,
    fill: Color = Tokens.surface,
    fillAlpha: Float = 0.55f,
    border: Color = Tokens.border,
    lit: Boolean = true,
): Modifier {
    val shape = RoundedCornerShape(radius)
    return this
        .drawBehind {
            // translucent body + a faint top-to-bottom sheen
            drawRoundRectCompat(fill.copy(alpha = fillAlpha), radius.toPx())
            drawRoundRectCompat(
                brush = Brush.verticalGradient(
                    0f to Color.White.copy(alpha = if (lit) 0.06f else 0f),
                    0.4f to Color.Transparent,
                    1f to Color.Black.copy(alpha = 0.10f),
                ),
                r = radius.toPx(),
            )
            if (lit) {
                // 1px lit edge along the top
                val r = radius.toPx()
                drawLine(
                    color = Color.White.copy(alpha = 0.16f),
                    start = Offset(r, 0.6f.dp.toPx()),
                    end = Offset(size.width - r, 0.6f.dp.toPx()),
                    strokeWidth = 1.2f.dp.toPx(),
                )
            }
        }
        .border(1.dp, border.copy(alpha = 0.9f), shape)
}

private fun DrawScope.drawRoundRectCompat(color: Color, r: Float) =
    drawRoundRect(color = color, cornerRadius = androidx.compose.ui.geometry.CornerRadius(r, r))

private fun DrawScope.drawRoundRectCompat(brush: Brush, r: Float) =
    drawRoundRect(brush = brush, cornerRadius = androidx.compose.ui.geometry.CornerRadius(r, r))

/* ------------------------------------------------------------------ */
/* Brand mark — the "xyz" glyph, drawn to match docs/images + index.html.
   Rendered on a 240×240 virtual canvas (viewBox 40..200 of the SVG). */

private data class Poly(val pts: List<Offset>, val brush: (Size) -> Brush)

private fun pts(vararg xy: Float): List<Offset> =
    xy.toList().chunked(2).map { Offset(it[0], it[1]) }

private val plateColor = Color(0xFF6E76B9)

private fun bslashBrush(s: Size) = Brush.linearGradient(
    0f to Color(0xFFA0A3D7), 1f to Color(0xFF5E639E),
    start = Offset(56f / 240 * s.width, 56f / 240 * s.height),
    end = Offset(184f / 240 * s.width, 184f / 240 * s.height),
)

private fun diagBrush(s: Size) = Brush.linearGradient(
    0f to Color(0xFF767EBF), 0.5f to Color(0xFF6E76B9), 1f to Color(0xFF626AAE),
    start = Offset(184f / 240 * s.width, 56f / 240 * s.height),
    end = Offset(56f / 240 * s.width, 184f / 240 * s.height),
)

/** The three draw layers (scaled from the 240-unit design space at draw time). */
private val LAYERS: List<Poly> = listOf(
    // plate: top + bottom bars
    Poly(pts(77.73f, 65f, 162.27f, 65f, 205.73f, 47f, 34.27f, 47f)) { androidx.compose.ui.graphics.SolidColor(plateColor) },
    Poly(pts(34.27f, 193f, 205.73f, 193f, 162.27f, 175f, 77.73f, 175f)) { androidx.compose.ui.graphics.SolidColor(plateColor) },
    // back-slash body
    Poly(pts(34.27f, 47f, 113.64f, 126.36f, 162.27f, 175f, 205.73f, 193f, 126.36f, 113.64f, 77.73f, 65f)) { bslashBrush(it) },
    // forward diagonal
    Poly(pts(162.27f, 65f, 34.27f, 193f, 77.73f, 175f, 205.73f, 47f)) { diagBrush(it) },
)

/** Scaled path for one brand layer (shared with the intro animation). */
internal fun brandLayerPath(index: Int, w: Float, h: Float): androidx.compose.ui.graphics.Path {
    val path = androidx.compose.ui.graphics.Path()
    val sx = w / 240f
    val sy = h / 240f
    LAYERS[index].pts.forEachIndexed { i, o ->
        val x = o.x * sx; val y = o.y * sy
        if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
    }
    path.close()
    return path
}

internal fun brandLayerBrush(index: Int, s: Size): Brush = LAYERS[index].brush(s)
internal val BRAND_LAYER_COUNT = LAYERS.size

/** Static brand mark for the header / docked position. */
@Composable
fun XyzMark(size: Dp) {
    androidx.compose.foundation.Canvas(Modifier.size(size)) {
        for (i in LAYERS.indices) {
            drawPath(brandLayerPath(i, this.size.width, this.size.height), brush = LAYERS[i].brush(this.size))
        }
        // sheen over the whole glyph
        drawRoundRect(
            brush = Brush.linearGradient(
                0f to Color.White.copy(alpha = 0.42f),
                0.38f to Color.White.copy(alpha = 0.07f),
                0.62f to Color.Black.copy(alpha = 0.06f),
                1f to Color.Black.copy(alpha = 0.44f),
            ),
            blendMode = androidx.compose.ui.graphics.BlendMode.Overlay,
        )
    }
}

/**
 * The "liquid glass" intro veil (xl-splash): a dark translucent scrim with soft
 * accent light refractions and a diagonal sheen. Fades out via [alpha].
 */
@Composable
fun GlassVeil(alpha: Float) {
    androidx.compose.foundation.Canvas(Modifier.fillMaxSize().alpha(alpha)) {
        drawRect(Color(0xFF141418).copy(alpha = 0.52f))
        drawRect(
            Brush.radialGradient(
                0f to Color.White.copy(alpha = 0.10f), 1f to Color.Transparent,
                center = Offset(size.width * 0.28f, size.height * 0.26f),
                radius = size.minDimension * 0.55f,
            )
        )
        drawRect(
            Brush.radialGradient(
                0f to Tokens.accentBright.copy(alpha = 0.22f), 1f to Color.Transparent,
                center = Offset(size.width * 0.78f, size.height * 0.72f),
                radius = size.minDimension * 0.6f,
            )
        )
        drawRect(
            Brush.linearGradient(
                0f to Color.Transparent,
                0.48f to Color.White.copy(alpha = 0.08f),
                0.52f to Color.White.copy(alpha = 0.03f),
                1f to Color.Transparent,
                start = Offset(0f, 0f), end = Offset(size.width, size.height),
            )
        )
    }
}
