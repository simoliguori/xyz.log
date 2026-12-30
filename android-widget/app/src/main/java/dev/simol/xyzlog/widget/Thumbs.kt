package dev.simol.xyzlog.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.Rect
import android.os.Build
import android.util.LruCache
import dev.simol.xyzlog.data.VaultRepository
import java.io.File

/**
 * Small square previews of the pictures attached to tasks, cut like the app's
 * (`object-fit: cover`). Reading one from the vault is slow, so each is kept in the cache
 * folder: the widget redraws often, and has to answer a tap at once.
 */
object Thumbs {
    private const val SIDE = 192
    private const val RETRY_MS = 60_000L
    private val IMAGE = Regex("""\.(png|jpe?g|gif|webp|bmp|avif)$""", RegexOption.IGNORE_CASE)
    private val memory = LruCache<String, Bitmap>(40)
    /** pictures that could not be read, and when: they may still be on their way to the phone */
    private val missing = HashMap<String, Long>()

    /** The picture at [path] (relative to the data folder), or null if it isn't one or isn't here. */
    @Synchronized fun of(context: Context, path: String): Bitmap? {
        if (!IMAGE.containsMatchIn(path)) return null
        memory.get(path)?.let { return it }
        val file = File(File(context.cacheDir, "thumbs").apply { mkdirs() }, "%08x-%d.png".format(path.hashCode(), path.length))
        val now = System.currentTimeMillis()
        val kept = if (file.exists()) BitmapFactory.decodeFile(file.path) else null
        if (kept == null && now - (missing[path] ?: 0L) < RETRY_MS) return null
        val thumb = kept ?: runCatching { read(context, path) }.getOrNull()
        if (thumb == null) { missing[path] = now; return null }
        if (kept == null) runCatching { file.outputStream().use { thumb.compress(Bitmap.CompressFormat.PNG, 100, it) } }
        missing.remove(path)
        memory.put(path, thumb)
        return thumb
    }

    private fun read(context: Context, path: String): Bitmap? {
        val uri = VaultRepository(context).mediaFile(path)?.uri ?: return null
        val whole = if (Build.VERSION.SDK_INT >= 28) {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { d, info, _ ->
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                d.setTargetSampleSize(maxOf(1, minOf(info.size.width, info.size.height) / SIDE))
            }
        } else {
            fun open(o: BitmapFactory.Options) = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, o) }
            val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }.also { open(it) }
            open(BitmapFactory.Options().apply { inSampleSize = maxOf(1, minOf(size.outWidth, size.outHeight) / SIDE) })
        } ?: return null
        val side = minOf(whole.width, whole.height)
        val x = (whole.width - side) / 2
        val y = (whole.height - side) / 2
        return Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888).also {
            Canvas(it).drawBitmap(whole, Rect(x, y, x + side, y + side), Rect(0, 0, SIDE, SIDE), Paint(Paint.FILTER_BITMAP_FLAG))
        }
    }
}
