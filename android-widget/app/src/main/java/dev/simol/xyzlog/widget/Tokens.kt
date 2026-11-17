package dev.simol.xyzlog.widget

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * "Violet Glass" design tokens (design/tokens.json, design/DESIGN_LANGUAGE.md),
 * shared with the Obsidian plugin and the Windows widget.
 *
 * Android has no backdrop blur for Glance and only content blur in Compose, so
 * the glass here is the honest fallback: translucent violet tint + hairline
 * stroke + top highlight, laid over the aurora canvas.
 */
object Tokens {
    // ink & text
    val bg = Color(0xFF0B0912)            // canvas (ink-950)
    val surfaceSolid = Color(0xFF151121)
    val text = Color(0xFFEEEBF7)
    val muted = Color(0xFFA29BB8)
    val faint = Color(0xFF6F6886)
    val onAccent = Color(0xFFFFFFFF)

    // glass (translucent: they always sit on the canvas or a widget background)
    val glassThin = Color(0x6B1E1836)     // rgba(30, 24, 54, .42)
    val glass = Color(0x9418132C)         // rgba(24, 19, 44, .58)
    val glassThick = Color(0xC7120E22)    // rgba(18, 14, 34, .78)
    val widgetTint = Color(0xFF18132C)    // widget background; alpha comes from the user setting
    val bg2 = Color(0x0FD3C8FF)           // fill: rgba(211, 200, 255, .06)
    val surface = Color(0x1AD3C8FF)       // fill-strong: .10
    val border = Color(0x1FD3C8FF)        // stroke: .12
    val borderStrong = Color(0x38D3C8FF)  // stroke-strong: .22
    val highlight = Color(0x17FFFFFF)     // inset top edge: .09

    // accent (default; the user can pick another, see accentFromHex)
    val accent = Color(0xFF6C4FE0)        // violet-600
    val accentBright = Color(0xFFAE9EEE)  // mix(accent 55%, white)
    val accentSoft = Color(0x386C4FE0)    // accent @ 22%
    val orchid = Color(0xFFC062E0)        // aurora only
    val indigo = Color(0xFF4B57D6)        // aurora only

    // semantic
    val danger = Color(0xFFE5708C)
    val warning = Color(0xFFE8A46A)
    val success = Color(0xFF7FB39F)
    val overdue = danger
    val prioHighest = danger
    val prioHigh = warning
    val prioMedium = accentBright
    val prioLow = success
    val prioLowest = Color(0xFF648A7E)
}

/** Customizable accent with derived variants (same formulas as the CSS clients). */
data class Accent(val base: Color, val bright: Color, val soft: Color, val glow: Color)

fun accentFromHex(hex: String): Accent {
    val base = runCatching {
        Color(android.graphics.Color.parseColor(hex.trim()))
    }.getOrDefault(Tokens.accent)
    return Accent(
        base = base,
        bright = base.mix(Color.White, 0.45f),
        soft = base.copy(alpha = 0.22f),
        glow = base.copy(alpha = 0.45f),
    )
}

fun accentOf(context: Context): Accent =
    accentFromHex(dev.simol.xyzlog.data.Prefs(context).accentHex)

private fun Color.mix(other: Color, fraction: Float): Color = Color(
    red = red + (other.red - red) * fraction,
    green = green + (other.green - green) * fraction,
    blue = blue + (other.blue - blue) * fraction,
    alpha = 1f,
)

/**
 * Headline font: NType82-Headline if the user copied the otf into
 * assets/fonts/ (it's not redistributable), otherwise the system sans.
 * Applies only to the Compose app: Glance widgets don't support custom fonts.
 */
@OptIn(ExperimentalTextApi::class)
fun headlineFontFamily(context: Context): FontFamily = try {
    FontFamily(Font("fonts/NType82-Headline.otf", context.assets))
} catch (_: Exception) {
    FontFamily.SansSerif
}

/**
 * The aurora canvas the glass floats on: three soft light pools (accent top-left,
 * orchid bottom-right, indigo top-right) over ink. Sized for a phone screen.
 */
fun auroraBrushes(accent: Accent): List<Brush> = listOf(
    Brush.radialGradient(
        listOf(accent.base.copy(alpha = 0.38f), Color.Transparent),
        center = Offset(0f, 0f), radius = 1400f,
    ),
    Brush.radialGradient(
        listOf(Tokens.orchid.copy(alpha = 0.24f), Color.Transparent),
        center = Offset(1100f, 2400f), radius = 1300f,
    ),
    Brush.radialGradient(
        listOf(Tokens.indigo.copy(alpha = 0.22f), Color.Transparent),
        center = Offset(1000f, 200f), radius = 1000f,
    ),
)

/** Aurora canvas as a Modifier: ink + the three light pools. */
fun Modifier.aurora(accent: Accent): Modifier =
    auroraBrushes(accent).fold(this.background(Tokens.bg)) { m, b -> m.background(b) }

/**
 * A glass surface without backdrop blur: translucent tint + hairline stroke.
 * thickness: Tokens.glassThin / glass / glassThick.
 */
fun Modifier.glass(radius: Dp = 12.dp, tint: Color = Tokens.glass, stroke: Color = Tokens.border): Modifier {
    val shape = RoundedCornerShape(radius)
    return this.background(tint, shape).border(1.dp, stroke, shape)
}
