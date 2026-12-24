package alvea

import java.util.UUID
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * What is still to be sent, one after the other. Two kinds:
 * - "set": properties of an object, put over what the server has then;
 * - "rows": rows to add, that change nothing when they are there already.
 */
internal fun setting(id: String, patch: JsonObject, at: String): JsonObject = buildJsonObject {
    put("uid", newId())
    put("do", "set")
    put("id", id)
    put("patch", patch)
    put("at", at)
}

internal fun adding(rows: List<Pair<String, JsonObject>>): JsonObject = buildJsonObject {
    put("uid", newId())
    put("do", "rows")
    put(
        "rows",
        buildJsonArray {
            for ((table, row) in rows) add(buildJsonObject {
                put("table", table)
                put("row", row)
            })
        },
    )
}

internal fun newId(): String = UUID.randomUUID().toString()

internal val JsonObject.uid: String get() = text("uid")!!
internal val JsonObject.sets: String? get() = if (text("do") == "set") text("id") else null
internal val JsonObject.patch: JsonObject get() = this["patch"]!!.jsonObject
internal val JsonObject.rows: List<Pair<String, JsonObject>> get() = this["rows"]!!.jsonArray.map { it.jsonObject }.map { it.text("table")!! to it["row"]!!.jsonObject }

/** The objects and links as they will be once this is sent. */
internal fun JsonObject.pending(known: Map<String, JsonObject>): List<JsonObject> {
    if (text("do") == "rows") return rows.filter { (table, _) -> table == "objects" || table == "relations" }.map { it.second }
    val row = known[sets] ?: return emptyList()
    return listOf(row.having("properties", JsonPrimitive(Item.properties(row).with(patch).toString())))
}

internal fun JsonObject.having(key: String, value: JsonPrimitive): JsonObject = JsonObject(this + (key to value))

/** A line of the history: what changed, and who did it. */
internal fun activity(space: String, objectId: String, user: String, action: String, diff: JsonObject, at: String): Pair<String, JsonObject> =
    "activity" to buildJsonObject {
        put("id", newId())
        put("space_id", space)
        put("object_id", objectId)
        put("user_id", user)
        put("action", action)
        put("diff", diff.toString())
        put("at", at)
    }

internal fun change(from: Any?, to: Any?): JsonArray = buildJsonArray {
    for (v in listOf(from, to)) add(if (v is String) JsonPrimitive(v) else JsonNull)
}
