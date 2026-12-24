package alvea

import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

/** Small files of this app alone. Each is written whole beside the old one, then takes its place: never half of it. */
class Store(private val dir: File) {
    init {
        dir.mkdirs()
    }

    private fun read(name: String): String? = try {
        File(dir, name).takeIf { it.exists() }?.readText()
    } catch (_: IOException) {
        null
    }

    private fun write(name: String, text: String?) {
        val file = File(dir, name)
        if (text == null) {
            file.delete()
            return
        }
        val fresh = File(dir, "$name.new")
        fresh.writeText(text)
        Files.move(fresh.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
    }

    fun obj(name: String): JsonObject? = read(name)?.let(::readObject)
    fun obj(name: String, value: JsonObject?) = write(name, value?.toString())
    fun list(name: String): List<JsonObject> = read(name)?.let(::readArray) ?: emptyList()
    fun list(name: String, value: List<JsonObject>) = write(name, JsonArray(value).toString())

    fun clear() {
        dir.listFiles()?.forEach { it.delete() }
    }
}
