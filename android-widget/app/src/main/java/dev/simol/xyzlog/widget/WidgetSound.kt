package dev.simol.xyzlog.widget

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import java.util.concurrent.Executors

/**
 * Tap feedback for the whole phone app: the very same samples the PC plays
 * (`apps/windows-widget/src/tones.ts`), written to `assets/sfx` by `gen-icons.mjs`. The app's
 * page plays them through here too, as its own audio comes out a tenth of a second late.
 *
 * Only ever called on a real tap, never by a silent refresh. Skipped in silent mode.
 */
object WidgetSound {
    /** what phones run at: any other rate loses the short way to the speaker */
    private const val RATE = 48000
    private val player = Executors.newSingleThreadExecutor { Thread(it, "sfx").apply { isDaemon = true } }
    /** ready to play, by name */
    private val tracks = HashMap<String, AudioTrack>()

    /** a widget hears of a tap when it is over: these four hold the whole press, down and up */
    fun complete(context: Context) = play(context, "tapComplete")
    fun uncomplete(context: Context) = play(context, "tapUncomplete")
    fun add(context: Context) = play(context, "add")
    val STEPS = Array(5) { "step${it + 1}" }
    /** the [i]th subtask ticked along with its task */
    fun step(context: Context, i: Int) = play(context, STEPS[minOf(i, STEPS.size - 1)])
    /** one more of a bad habit */
    fun bad(context: Context) = play(context, "tapBad")
    /** one taken back */
    fun badUndo(context: Context) = play(context, "tapBadUndo")

    fun play(context: Context, name: String) {
        val app = context.applicationContext
        player.execute {
            runCatching {
                if (app.getSystemService(AudioManager::class.java).ringerMode == AudioManager.RINGER_MODE_SILENT) return@execute
                val track = tracks[name] ?: load(app, name).also { tracks[name] = it }
                if (track.playState != AudioTrack.PLAYSTATE_STOPPED) track.stop()
                track.reloadStaticData()
                track.play()
            }.onFailure { tracks.remove(name)?.release() }
        }
    }

    /** Get the sounds ready before the first tap. */
    fun warm(context: Context, vararg names: String) {
        val app = context.applicationContext
        player.execute { runCatching { for (n in names) tracks.getOrPut(n) { load(app, n) } } }
    }

    private var silence: AudioTrack? = null

    /** Keeps the speaker from dozing off while the app is on screen: waking it delays a sound by a tenth of a second. */
    fun awake(on: Boolean) = player.execute {
        runCatching {
            silence?.release()
            silence = if (on) track(ByteArray(RATE / 5 * 2)).apply { setLoopPoints(0, RATE / 5, -1); play() } else null
        }
    }

    private fun load(app: Context, name: String) = track(app.assets.open("sfx/$name.pcm").use { it.readBytes() })

    private fun track(pcm: ByteArray): AudioTrack =
        AudioTrack.Builder()
            // the media volume, like any other sound of the app
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
            .setBufferSizeInBytes(pcm.size)
            .build()
            .also { it.write(pcm, 0, pcm.size) }
}
