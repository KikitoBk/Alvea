package alvea

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
fun JsonObject.number(key: String): Double? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull

/** 58, not 58.0: what the app itself writes. */
fun json(n: Double): JsonPrimitive = if (n % 1.0 == 0.0) JsonPrimitive(n.toLong()) else JsonPrimitive(n)

/** 58, or 10,5. */
fun say(n: Double): String = if (n % 1.0 == 0.0) n.toLong().toString() else n.toString().replace('.', ',')

/**
 * At this episode or chapter: the rule of `atProgress` in packages/model
 * (media.ts), kept the same by the cases both are tested on.
 */
fun atProgress(properties: JsonObject, at: Double): JsonObject {
    val total = properties.number("total")?.takeIf { it > 0 }
    return buildJsonObject {
        when {
            total != null && at >= total -> {
                put("progress", json(total))
                put("status", "done")
            }
            at <= 0 -> put("progress", 0)
            else -> {
                put("progress", json(at))
                if (properties.text("status") != "in_progress") put("status", "in_progress")
            }
        }
    }
}

/** What an object looks like once this is changed in it: null takes a property out. */
fun JsonObject.with(patch: JsonObject): JsonObject = JsonObject((this + patch).filterValues { it != JsonNull })

/** What puts back what this patch changes. */
fun JsonObject.undoing(patch: JsonObject): JsonObject = JsonObject(patch.keys.associateWith { this[it] ?: JsonNull })

/** The history line of a change, as the app writes it: each property, before and after. */
fun JsonObject.diff(patch: JsonObject): Map<String, Pair<JsonElement, JsonElement>> =
    patch.filter { (key, value) -> (this[key] ?: JsonNull) != value }.mapKeys { "properties.${it.key}" }.mapValues { (key, value) -> (this[key.removePrefix("properties.")] ?: JsonNull) to value }

/** A state one can be in, for a film, a manga… (base-types.ts). */
enum class State(val key: String, val label: String) {
    Wishlist("wishlist", "À découvrir"),
    InProgress("in_progress", "En cours"),
    Paused("paused", "En pause"),
    Done("done", "Terminé"),
    Dropped("dropped", "Abandonné"),
    Todo("todo", "À regarder"),
    Seen("done", "Vue"),
    ;

    companion object {
        private val OF_MEDIA = listOf(Wishlist, InProgress, Paused, Done, Dropped)
        private val OF_VIDEO = listOf(Todo, Seen)
        fun of(type: String): List<State> = if (type == Item.VIDEO) OF_VIDEO else OF_MEDIA
    }
}

enum class Next { Further, Start, Finish }

/** A film, a manga, a video…: a line of the widget. */
data class Item(val id: String, val space: String, val type: String, val title: String, val properties: JsonObject) {
    val kind: String get() = if (type == VIDEO) "video" else properties.text("media_kind") ?: ""
    val state: State? get() = State.of(type).find { it.key == properties.text("status") }
    val progress: Double get() = properties.number("progress") ?: 0.0
    val total: Double? get() = properties.number("total")?.takeIf { it > 0 }

    /** Chapters that are out, of a manga that still goes on. */
    val out: Double? get() = properties.number("chapters_out")?.takeIf { it > 0 }

    /** What one counts in it, in one word; null for what is seen at once. */
    val unit: String? get() = when (kind) {
        "manga" -> "Chapitre"
        "anime", "series" -> "Épisode"
        "book" -> "Page"
        else -> null
    }

    /** Only an https picture is ever loaded. */
    val cover: String? get() = properties.text("cover")?.takeIf { it.startsWith("https://") }

    /** Where one is in it, in a few words: "Chapitre 57 sur 120, 3 à lire". */
    val where: String
        get() {
            val unit = unit
            val state = state?.label ?: properties.text("status") ?: ""
            if (unit == null || progress <= 0) return state
            val at = "$unit ${say(progress)}" + (total?.let { " sur ${say(it)}" } ?: "")
            val left = out?.let { it - progress }?.takeIf { it >= 1 && kind == "manga" && total == null }
            return if (left != null) "$at, ${say(kotlin.math.floor(left))} à lire" else at
        }

    /** What its button does on the Home screen, in one tap; null when only the sheet can say. */
    val next: Next? get() = when {
        state == State.Done || state == State.Seen || state == State.Dropped -> null
        kind == "manga" || kind == "anime" || kind == "series" -> Next.Further
        kind == "movie" || kind == "video" -> Next.Finish
        // A game, a book: started, then finished.
        state == State.InProgress -> Next.Finish
        else -> Next.Start
    }

    companion object {
        const val MEDIA = "type.media_item"
        const val VIDEO = "type.video"
        const val PLACE = "type.project"

        /** An alvéole in another; those called lists before decision 0045 are the same. */
        val PLACES = setOf(PLACE, "type.collection")

        fun of(row: JsonObject) = Item(row.text("id")!!, row.text("space_id") ?: "", row.text("type_id") ?: "", row.text("title")?.ifBlank { null } ?: "Sans titre", properties(row))

        fun properties(row: JsonObject): JsonObject = row.text("properties")?.let(::readObject) ?: JsonObject(emptyMap())
    }
}
