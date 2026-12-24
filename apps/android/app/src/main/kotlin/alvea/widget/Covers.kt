package alvea.widget

import alvea.Item
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** The covers, small, kept on the phone: a widget is drawn without waiting for the network. */
object Covers {
    private const val WIDTH = 108
    private const val HEIGHT = 156
    private const val KEPT = 400
    private const val BIGGEST = 6_000_000

    private fun dir(context: Context) = File(context.cacheDir, "covers").apply { mkdirs() }
    private fun file(context: Context, url: String) =
        File(dir(context), MessageDigest.getInstance("SHA-256").digest(url.toByteArray()).take(16).joinToString("") { "%02x".format(it) })

    fun of(context: Context, item: Item): Bitmap? = item.cover?.let { BitmapFactory.decodeFile(file(context, it).path) }

    /** Those still missing. One that cannot be read is left out: the line has its title. */
    fun fetch(context: Context, items: List<Item>): Boolean {
        var some = false
        for (item in items) {
            val url = item.cover ?: continue
            val file = file(context, url)
            if (file.exists()) {
                file.setLastModified(System.currentTimeMillis())
                continue
            }
            val picture = try {
                read(url)?.let(::small)
            } catch (_: IOException) {
                continue
            } ?: continue
            val fresh = File(file.path + ".new")
            fresh.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
            some = fresh.renameTo(file) || some
        }
        dir(context).listFiles()?.sortedByDescending { it.lastModified() }?.drop(KEPT)?.forEach { it.delete() }
        return some
    }

    private fun read(url: String): ByteArray? {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 10_000
            connection.readTimeout = 15_000
            if (connection.responseCode != 200 || connection.url.protocol != "https") return null
            val out = ByteArrayOutputStream()
            connection.inputStream.use { from ->
                val some = ByteArray(16_384)
                var n = from.read(some)
                while (n >= 0 && out.size() <= BIGGEST) {
                    out.write(some, 0, n)
                    n = from.read(some)
                }
            }
            return out.toByteArray().takeIf { it.size <= BIGGEST }
        } finally {
            connection.disconnect()
        }
    }

    /** Fills the frame, cut around its middle, with round corners. */
    internal fun small(bytes: ByteArray): Bitmap? {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
        if (size.outWidth <= 0 || size.outHeight <= 0) return null
        var sample = 1
        while (size.outWidth / (sample * 2) >= WIDTH && size.outHeight / (sample * 2) >= HEIGHT) sample *= 2
        val read = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val scale = maxOf(WIDTH / read.width.toFloat(), HEIGHT / read.height.toFloat())
        val out = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        paint.shader = BitmapShader(read, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
            setLocalMatrix(Matrix().apply {
                setScale(scale, scale)
                postTranslate((WIDTH - read.width * scale) / 2, (HEIGHT - read.height * scale) / 2)
            })
        }
        Canvas(out).drawRoundRect(0f, 0f, WIDTH.toFloat(), HEIGHT.toFloat(), 20f, 20f, paint)
        return out
    }
}
