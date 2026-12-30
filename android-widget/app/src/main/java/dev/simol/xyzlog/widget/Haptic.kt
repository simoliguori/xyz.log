package dev.simol.xyzlog.widget

import android.content.Context
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator

/** The click under the finger. Follows the phone's own touch-feedback setting. */
object Haptic {
    /** something is done */
    fun click(context: Context) = play(context, VibrationEffect.Composition.PRIMITIVE_CLICK to 1f, VibrationEffect.Composition.PRIMITIVE_TICK to .5f)
    /** one step, or one taken back */
    fun tick(context: Context) = play(context, VibrationEffect.Composition.PRIMITIVE_TICK to .8f)

    private fun play(context: Context, vararg beats: Pair<Int, Float>) {
        // widgets run in the background, where only this kind of feedback is let through
        if (Build.VERSION.SDK_INT < 33) return
        runCatching {
            val v = context.getSystemService(Vibrator::class.java)
            val effect = if (v.areAllPrimitivesSupported(*beats.map { it.first }.toIntArray())) {
                VibrationEffect.startComposition().apply {
                    beats.forEachIndexed { i, (p, scale) -> addPrimitive(p, scale, if (i == 0) 0 else 70) }
                }.compose()
            } else VibrationEffect.createPredefined(if (beats.size > 1) VibrationEffect.EFFECT_CLICK else VibrationEffect.EFFECT_TICK)
            v.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_HARDWARE_FEEDBACK))
        }
    }
}
