package dev.simol.xyzlog.widget

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.sin

/**
 * Tap feedback for the home-screen widgets — the native echo of the full app's
 * check / add / bad-habit sounds (apps/windows-widget/src/sfx.ts). The same notes,
 * waveforms, timing and character are synthesized as PCM and played through
 * [AudioTrack], so (like the desktop's Web Audio) no audio asset is bundled.
 *
 * Only ever called from [WidgetActionReceiver] on a real user tap (ACTION_TAP) —
 * never from the background [RefreshWorker] or widget re-layout, so a silent sync
 * refresh never makes a sound. Skipped when the ringer is in silent mode.
 */
object WidgetSound {
    private const val SR = 44100
    private const val WAVE_SINE = 0
    private const val WAVE_TRIANGLE = 1
    private const val WAVE_SAW = 2
    private val DETUNE_NONE = doubleArrayOf(0.0)

    /** Check / complete: a soft rising two-note ding (A5 -> E6), sine. */
    fun complete(context: Context) =
        play(context, 0.5, 0.42, WAVE_SINE, DETUNE_NONE, listOf(880.0 to 0.0, 1318.51 to 0.08))

    /** Un-check: the same two notes falling (E6 -> A5), sine. */
    fun uncomplete(context: Context) =
        play(context, 0.5, 0.42, WAVE_SINE, DETUNE_NONE, listOf(1318.51 to 0.0, 880.0 to 0.08))

    /** Add / +1: a soft falling three-note "drop" (C6 -> G5 -> D5), triangle. */
    fun add(context: Context) =
        play(context, 0.45, 0.26, WAVE_TRIANGLE, DETUNE_NONE, listOf(1046.5 to 0.0, 783.99 to 0.055, 587.33 to 0.11))

    /** Bad-habit "slip" (+1): a low, dull, descending sawtooth buzz (G3 -> D3), each
        note a slightly detuned pair for grit — negative in feel. */
    fun bad(context: Context) =
        play(context, 0.5, 0.42, WAVE_SAW, doubleArrayOf(0.0, 5.0), listOf(196.0 to 0.0, 146.83 to 0.1))

    /** Bad-habit "recover" (-1): a bright little rising triangle chime (A4 -> E5),
        a tone below the task ding so it reads as a small positive relief. */
    fun badUndo(context: Context) =
        play(context, 0.5, 0.40, WAVE_TRIANGLE, DETUNE_NONE, listOf(440.0 to 0.0, 659.25 to 0.08))

    private fun play(
        context: Context,
        level: Double,
        tail: Double,
        wave: Int,
        detunes: DoubleArray,
        notes: List<Pair<Double, Double>>,
    ) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (am != null && am.ringerMode == AudioManager.RINGER_MODE_SILENT) return
        Thread {
            runCatching { emit(synth(level, tail, wave, detunes, notes)) }
        }.apply { isDaemon = true; start() }
    }

    /** Sum the notes (each voice attack-then-exponential-decay enveloped) and normalise to [level]. */
    private fun synth(level: Double, tail: Double, wave: Int, detunes: DoubleArray, notes: List<Pair<Double, Double>>): ShortArray {
        val last = notes.maxOf { it.second }
        val n = ((last + tail + 0.02) * SR).toInt()
        val buf = DoubleArray(n)
        val attack = 0.018
        val tau = tail / 3.5
        for ((freq, start) in notes) {
            val s0 = (start * SR).toInt()
            for (det in detunes) {
                val f = freq * 2.0.pow(det / 1200.0)
                val w = 2.0 * PI * f / SR
                var i = s0
                while (i < n) {
                    val t = (i - s0).toDouble() / SR
                    val env = if (t < attack) t / attack else exp(-(t - attack) / tau)
                    if (t > attack && env < 0.0008) break
                    buf[i] += waveSample(wave, w * (i - s0)) * env
                    i++
                }
            }
        }
        var maxAbs = 0.0
        for (v in buf) { val a = if (v < 0) -v else v; if (a > maxAbs) maxAbs = a }
        val gain = if (maxAbs > 0) level / maxAbs else 0.0
        val out = ShortArray(n)
        for (i in 0 until n) {
            val v = (buf[i] * gain).coerceIn(-1.0, 1.0)
            out[i] = (v * 32767).toInt().toShort()
        }
        return out
    }

    private fun waveSample(wave: Int, ph: Double): Double = when (wave) {
        WAVE_TRIANGLE -> (2.0 / PI) * asin(sin(ph))
        WAVE_SAW -> { val f = ph / (2.0 * PI); 2.0 * (f - floor(f)) - 1.0 }
        else -> sin(ph)
    }

    private fun emit(pcm: ShortArray) {
        if (pcm.isEmpty()) return
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        val fmt = AudioFormat.Builder()
            .setSampleRate(SR)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build()
        val track = AudioTrack(
            attrs, fmt, pcm.size * 2, AudioTrack.MODE_STATIC, AudioManager.AUDIO_SESSION_ID_GENERATE,
        )
        track.write(pcm, 0, pcm.size)
        track.play()
        val ms = pcm.size * 1000L / SR + 150
        Handler(Looper.getMainLooper()).postDelayed({ runCatching { track.stop(); track.release() } }, ms)
    }
}
