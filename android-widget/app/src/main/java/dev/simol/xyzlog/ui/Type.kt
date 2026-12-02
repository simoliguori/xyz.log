package dev.simol.xyzlog.ui

import android.content.Context
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import dev.simol.xyzlog.R

/*
 * Typography shared with the Windows widget: Roboto Mono for body text, Space
 * Grotesk for headings (matching the plugin's --xl-mono / --xl-serif). Both are
 * bundled variable fonts (OFL), so the app looks identical without relying on
 * system fonts.
 */

@OptIn(ExperimentalTextApi::class)
private fun weightOf(resId: Int, weight: FontWeight) =
    Font(resId, weight = weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))

@OptIn(ExperimentalTextApi::class)
val MonoFont = FontFamily(
    weightOf(R.font.roboto_mono, FontWeight.Normal),
    weightOf(R.font.roboto_mono, FontWeight.Medium),
    weightOf(R.font.roboto_mono, FontWeight.Bold),
)

@OptIn(ExperimentalTextApi::class)
val GroteskFont = FontFamily(
    weightOf(R.font.space_grotesk, FontWeight.Normal),
    weightOf(R.font.space_grotesk, FontWeight.Medium),
    weightOf(R.font.space_grotesk, FontWeight.Bold),
)

/** Header font: Space Grotesk (bundled). */
fun headlineFamily(context: Context): FontFamily = GroteskFont
