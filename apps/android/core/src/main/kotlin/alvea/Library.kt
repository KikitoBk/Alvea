package alvea

import java.text.Collator
import java.util.Locale
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/** A broken text reads as nothing: it is asked again from the server. */
fun readObject(text: String): JsonObject? = runCatching { Json.parseToJsonElement(text).jsonObject }.getOrNull()
fun readArray(text: String): List<JsonObject>? = runCatching { (Json.parseToJsonElement(text) as JsonArray).map { it.jsonObject } }.getOrNull()

/** The rows last read from the server, as they are. */
data class Snapshot(val objects: List<JsonObject> = emptyList(), val relations: List<JsonObject> = emptyList(), val spaces: List<JsonObject> = emptyList(), val at: Long = 0) {
    fun toJson(): JsonObject = buildJsonObject {
        put("objects", JsonArray(objects))
        put("relations", JsonArray(relations))
        put("spaces", JsonArray(spaces))
        put("at", at)
    }

    /** With these rows in place of the older ones. */
    fun having(objects: List<JsonObject> = emptyList(), relations: List<JsonObject> = emptyList()): Snapshot {
        fun List<JsonObject>.over(rows: List<JsonObject>) = if (rows.isEmpty()) this else rows.map { it.text("id") }.toSet().let { new -> filter { it.text("id") !in new } + rows }
        return copy(objects = this.objects.over(objects), relations = this.relations.over(relations))
    }

    companion object {
        fun of(json: JsonObject): Snapshot {
            fun rows(key: String) = (json[key] as? JsonArray)?.map { it.jsonObject } ?: emptyList()
            return Snapshot(rows("objects"), rows("relations"), rows("spaces"), json.number("at")?.toLong() ?: 0)
        }
    }
}

data class Named(val id: String, val name: String, val space: String? = null)

/** What a widget shows: from where, of which kind, in which state; null for all. */
data class Choice(val from: String? = null, val kind: String? = null, val status: String? = State.InProgress.key, val theme: String = "ambre") {
    fun toJson(): JsonObject = buildJsonObject {
        put("from", from)
        put("kind", kind)
        put("status", status)
        put("theme", theme)
    }

    companion object {
        fun of(json: JsonObject) = Choice(json.text("from"), json.text("kind"), json.text("status"), json.text("theme") ?: "ambre")
    }
}

/** The media one has, by alvéole: read from the rows, with what is still to be sent. */
class Library(snapshot: Snapshot, waiting: List<JsonObject> = emptyList()) {
    val items: List<Item>

    /** The alvéoles that are in another. */
    val lists: List<Named>
    val spaces: List<Named> = snapshot.spaces.map { Named(it.text("id")!!, it.text("name") ?: "") }

    /** What each holds, right in it. */
    val held: Map<String, Set<String>>
    private val byId: Map<String, Item>

    init {
        val rows = LinkedHashMap<String, JsonObject>()
        for (row in snapshot.objects) rows[row.text("id")!!] = row
        val relations = snapshot.relations.toMutableList()
        for (change in waiting) for (row in change.pending(rows)) if (row.text("type_id") == BELONGS) relations += row else rows[row.text("id")!!] = row
        val live = rows.values.filter { it.text("deleted_at") == null }
        items = live.filter { it.text("type_id") !in Item.PLACES }.map(Item::of).sortedWith(compareBy(NAMES) { it.title })
        held = relations.groupBy({ it.text("to_id") ?: "" }, { it.text("from_id") ?: "" }).mapValues { it.value.toSet() }
        byId = items.associateBy { it.id }
        // Those with media in them first: the others are of no use to a widget until one puts some in.
        lists = live.filter { it.text("type_id") in Item.PLACES }.map { Item.of(it) }.map { Named(it.id, it.title, it.space) }
            .sortedWith(compareBy<Named> { one -> inside(one.id).none { it in byId } }.thenBy(NAMES) { it.name })
    }

    fun item(id: String): Item? = byId[id]

    /** In an alvéole, or in those it holds. */
    private fun inside(list: String): Set<String> {
        val seen = linkedSetOf(list)
        val next = ArrayDeque(listOf(list))
        while (next.isNotEmpty()) for (id in held[next.removeFirst()].orEmpty()) if (seen.add(id)) next += id
        return seen - list
    }

    /** Where a widget looks, by name. Gone since (deleted, no longer shared): everything. */
    fun nameOf(from: String?): String = place(from)?.name ?: "Tout"
    fun place(from: String?): Named? = when {
        from == null -> null
        from.startsWith("space:") -> spaces.find { it.id == from.removePrefix("space:") }
        else -> lists.find { it.id == from.removePrefix("list:") }
    }

    fun of(choice: Choice): List<Item> {
        val from = choice.from?.takeIf { place(it) != null }
        val inList = from?.takeIf { it.startsWith("list:") }?.let { inside(it.removePrefix("list:")) }
        return items.filter {
            (from == null || inList?.contains(it.id) ?: ("space:${it.space}" == from)) &&
                (choice.kind == null || it.kind == choice.kind) &&
                (choice.status == null || it.like(choice.status))
        }
    }

    companion object {
        const val BELONGS = "relation.belongs_to"
        private val NAMES: Collator = Collator.getInstance(Locale.FRENCH).apply { strength = Collator.PRIMARY }
    }
}

/** A video still to watch is among what is to discover: it knows no other states. */
private fun Item.like(status: String): Boolean = properties.text("status").let { it == status || (type == Item.VIDEO && status == State.Wishlist.key && it != State.Seen.key) }
