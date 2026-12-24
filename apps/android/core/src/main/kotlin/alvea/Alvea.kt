package alvea

import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.util.Base64
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * Alvéa's media, on the Home screen (decision 0042). As in the app, what one
 * does shows at once and is kept on the phone; it is sent when there is a
 * network, over what the others wrote meanwhile, never in its place.
 */
class Alvea(private val store: Store, private val http: Http, private val config: Config, private val now: () -> Long = System::currentTimeMillis) {
    /** Held for a moment, to read and write the files. */
    private val files = Any()

    /** Held for as long as the server takes: one exchange at a time. */
    private val line = Any()
    private var sending: String? = null
    private val accounts = Accounts(http, config)

    // --- The account

    val email: String? get() = synchronized(files) { store.obj(SESSION) }?.get("user")?.jsonObject?.text("email")
    val signedIn: Boolean get() = synchronized(files) { store.obj(SESSION) } != null

    /** The session ended by itself (a password changed, all devices signed out): what waits is kept until one is back. */
    val expired: Boolean get() = synchronized(files) { store.obj(SESSION) }?.text("refresh_token") == null && signedIn

    fun signIn(email: String, password: String) = arrive(accounts.withPassword(email.trim(), password))

    /** The page to open to sign in with GitHub. What only this app knows stays here: the answer is of no use to another. */
    fun gitHubPage(): String {
        val verifier = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(48).also(SecureRandom()::nextBytes))
        synchronized(files) { store.obj(LEAVING, buildJsonObject { put("verifier", verifier) }) }
        return accounts.gitHubPage(Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray())))
    }

    fun backFromGitHub(code: String) {
        val verifier = synchronized(files) { store.obj(LEAVING).also { store.obj(LEAVING, null) } }?.text("verifier") ?: throw Refused("Recommence la connexion depuis le widget.")
        arrive(accounts.withCode(code, verifier))
    }

    private fun arrive(session: JsonObject) = synchronized(files) {
        val before = store.obj(SESSION)?.get("user")?.jsonObject?.text("id")
        // Someone else's account: nothing of the first one is shown, nor sent, under their name.
        if (before != session["user"]?.jsonObject?.text("id")) for (name in listOf(SNAPSHOT, QUEUE, LAST, TOLD)) store.obj(name, null)
        store.obj(SESSION, dated(session))
    }

    private fun dated(session: JsonObject): JsonObject = buildJsonObject {
        for (key in listOf("access_token", "refresh_token")) put(key, session.text(key))
        put("until", now() + ((session.number("expires_in") ?: 3600.0) * 1000).toLong())
        put("user", buildJsonObject {
            val user = session["user"]?.jsonObject
            put("id", user?.text("id"))
            put("email", user?.text("email"))
        })
    }

    fun signOut() {
        val token = synchronized(files) { store.obj(SESSION) }?.text("access_token")
        synchronized(files) { store.clear() }
        if (token != null) runCatching { accounts.leave(token) }
    }

    /** One that still holds for a minute at least. */
    fun token(): String = synchronized(line) {
        val session = synchronized(files) { store.obj(SESSION) } ?: throw SignedOut()
        val held = session.text("access_token")
        if (held != null && (session.number("until") ?: 0.0) > now() + 60_000) held else renew(session)
    }

    private fun renew(session: JsonObject): String {
        val refresh = session.text("refresh_token") ?: throw SignedOut()
        val fresh = try {
            dated(accounts.renew(refresh))
        } catch (_: Refused) {
            synchronized(files) { store.obj(SESSION, JsonObject(session - "access_token" - "refresh_token")) }
            throw SignedOut()
        }
        synchronized(files) { store.obj(SESSION, fresh) }
        return fresh.text("access_token")!!
    }

    // --- What one sees

    fun library(): Library = synchronized(files) { Library(snapshot(), store.list(QUEUE)) }
    private fun snapshot() = store.obj(SNAPSHOT)?.let(Snapshot::of) ?: Snapshot()

    /** Read at least once: an empty library is really empty. */
    val read: Boolean get() = synchronized(files) { snapshot().at > 0 }
    val waiting: Int get() = synchronized(files) { store.list(QUEUE).size }

    /** What the server refused for good, until it is seen. */
    val refused: String? get() = synchronized(files) { store.obj(TOLD) }?.text("refused")
    fun seen() = synchronized(files) { store.obj(TOLD, null) }

    // --- What one does

    /** The last change, to take it back: a finger slips on a phone. */
    data class Last(val id: String, val title: String, val now: String)
    val last: Last? get() = synchronized(files) { store.obj(LAST) }?.takeIf { now() - (it.number("at") ?: 0.0) < TAKE_BACK_FOR }?.let { Last(it.text("id")!!, it.text("title")!!, it.text("now")!!) }

    fun change(id: String, patch: JsonObject): Boolean = synchronized(files) {
        val item = library().item(id) ?: return false
        val real = JsonObject(patch.filter { (key, value) -> (item.properties[key] ?: JsonNull) != value })
        if (real.isEmpty()) return false
        queue(id, real)
        val after = item.copy(properties = item.properties.with(real))
        store.obj(LAST, buildJsonObject {
            put("id", id)
            put("title", item.title)
            put("now", if ("status" in real) after.state?.label ?: "" else after.where)
            put("undo", item.properties.undoing(real))
            put("at", now())
        })
        true
    }

    /** What the button of its line does. */
    fun next(id: String): Boolean {
        val item = library().item(id) ?: return false
        return when (item.next) {
            Next.Further -> further(id, 1.0)
            Next.Start -> state(id, State.InProgress.key)
            Next.Finish -> state(id, State.Done.key)
            null -> false
        }
    }

    fun state(id: String, status: String) = change(id, buildJsonObject { put("status", status) })

    /** At this chapter, or so many further. */
    fun progress(id: String, at: Double) = library().item(id)?.let { change(id, atProgress(it.properties, at)) } ?: false
    fun further(id: String, by: Double) = library().item(id)?.let { progress(id, maxOf(0.0, it.progress + by)) } ?: false

    fun takeBack(): Boolean = synchronized(files) {
        val last = store.obj(LAST) ?: return false
        store.obj(LAST, null)
        queue(last.text("id")!!, last["undo"]!!.jsonObject)
        true
    }

    fun forgetLast() = synchronized(files) { store.obj(LAST, null) }

    /** Five chapters in a row are one change, as long as the first is not on its way. */
    private fun queue(id: String, patch: JsonObject) {
        val all = store.list(QUEUE)
        val end = all.lastOrNull { it.sets == id }
        store.list(QUEUE, if (end != null && end.uid != sending) all.map { if (it === end) setting(id, JsonObject(it.patch + patch), stamp()).values("uid" to it.uid) else it } else all + setting(id, patch, stamp()))
    }

    data class Added(val id: String, val existed: Boolean)

    /** The same as `addEntry` in the app: found in two places, it is still one object (its id comes from the catalogue's). */
    fun add(space: String, type: String, title: String, properties: JsonObject, lists: List<String>): Added = synchronized(files) {
        val user = store.obj(SESSION)?.get("user")?.jsonObject?.text("id") ?: throw SignedOut()
        val library = library()
        val here = library.items.filter { it.space == space }
        val ref = properties.text("ref") ?: newId()
        val same = here.find { it.id == "media:$space:$ref" }
            ?: here.find { it.properties.text("ref") == ref }
            ?: listOf("steam_id", "mal_id", "tmdb_id").firstNotNullOfOrNull { key ->
                properties.number(key)?.let { n -> here.find { it.properties.number(key) == n && it.kind == (properties.text("media_kind") ?: "") } }
            }
        val at = stamp()
        val id = same?.id ?: "media:$space:$ref"
        val name = title.trim().ifEmpty { "Sans titre" }
        val rows = buildList {
            if (same == null) {
                add("objects" to buildJsonObject {
                    put("id", id)
                    put("space_id", space)
                    put("type_id", type)
                    put("title", name)
                    put("properties", JsonObject(properties + ("ref" to JsonPrimitive(ref))).toString())
                    put("created_at", at)
                    put("updated_at", at)
                })
                add(activity(space, id, user, "create", buildJsonObject { put("title", change(null, name)) }, at))
            }
            for (list in lists) if (id !in library.held[list].orEmpty()) {
                add("relations" to buildJsonObject {
                    put("id", newId())
                    put("space_id", space)
                    put("from_id", id)
                    put("to_id", list)
                    put("type_id", Library.BELONGS)
                    put("created_at", at)
                })
                add(activity(space, id, user, "relate", buildJsonObject { put("relation.${Library.BELONGS}", change(null, list)) }, at))
            }
        }
        if (rows.isNotEmpty()) store.list(QUEUE, store.list(QUEUE) + adding(rows))
        Added(id, same != null)
    }

    // --- With the server

    /** Sends what waits, then reads all of it again. Throws when there is no network: what waits still waits. */
    fun sync() = synchronized(line) {
        try {
            exchange()
        } catch (_: SignedOut) {
            // The token was taken for over before its time: once more with a new one.
            renew(synchronized(files) { store.obj(SESSION) } ?: throw SignedOut())
            exchange()
        }
    }

    private fun exchange() {
        val tables = Tables(http, config, token())
        while (true) {
            val next = synchronized(files) { store.list(QUEUE).firstOrNull().also { sending = it?.uid } } ?: break
            try {
                if (next.sets != null) sendChange(tables, next) else sendRows(tables, next)
            } catch (e: Refused) {
                if (!e.hopeless) throw IOException(e.message)
                synchronized(files) {
                    done(next)
                    store.obj(TOLD, buildJsonObject { put("refused", e.message) })
                }
            } finally {
                synchronized(files) { sending = null }
            }
        }
        val fresh = tables.everything(now())
        synchronized(files) { store.obj(SNAPSHOT, fresh.toJson()) }
    }

    private fun done(sent: JsonObject, then: List<JsonObject> = emptyList()) = store.list(QUEUE, store.list(QUEUE).flatMap { if (it.uid == sent.uid) then else listOf(it) })

    private fun sendChange(tables: Tables, next: JsonObject) {
        val id = next.sets!!
        repeat(5) {
            val row = tables.objectRow(id)
            // Gone, or no longer ours to see.
            if (row == null || row.text("deleted_at") != null) return synchronized(files) { done(next) }
            val there = Item.properties(row)
            val diff = there.diff(next.patch)
            if (diff.isEmpty()) return synchronized(files) { done(next) }
            val seen = row.text("updated_at")
            // Later than what the others have seen, whatever this phone's clock says.
            val at = maxOf(now(), (seen?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() } ?: 0) + 1).let(::stamp)
            val values = buildJsonObject {
                put("properties", there.with(next.patch).toString())
                put("updated_at", at)
            }
            if (tables.change(id, seen, values)) return synchronized(files) {
                store.obj(SNAPSHOT, snapshot().having(objects = listOf(JsonObject(row + values))).toJson())
                val told = buildJsonObject { for ((key, both) in diff) put(key, JsonArray(both.toList())) }
                val user = store.obj(SESSION)?.get("user")?.jsonObject?.text("id") ?: ""
                done(next, listOf(adding(listOf(activity(row.text("space_id") ?: "", id, user, "update", told, at)))))
            }
        }
        throw IOException("changed meanwhile, again and again")
    }

    private fun sendRows(tables: Tables, next: JsonObject) {
        var rows = next.rows
        rows.firstOrNull { it.first == "objects" }?.second?.let { made ->
            val id = made.text("id")!!
            val row = tables.objectRow(id)
            if (row != null && row.text("space_id") != made.text("space_id")) rows = renamed(rows, id)
            // Thrown away, then wanted again: it comes back, as it was unless nothing was kept of it.
            else if (row?.text("deleted_at") != null) {
                val erased = (Item.properties(row)["erased"] as? JsonPrimitive)?.content == "true"
                val kept = if (erased) made.filterKeys { it == "title" || it == "properties" } else emptyMap()
                tables.change(id, row.text("updated_at"), JsonObject(kept + mapOf("deleted_at" to JsonNull, "updated_at" to made["updated_at"]!!)))
                rows = rows.map { (table, r) -> if (table == "activity" && r.text("action") == "create") table to r.values("action" to "restore", "diff" to "{}") else table to r }
            }
        }
        for ((table, row) in rows) tables.add(table, row)
        synchronized(files) {
            fun of(table: String) = rows.filter { it.first == table }.map { it.second }
            store.obj(SNAPSHOT, snapshot().having(of("objects"), of("relations")).toJson())
            done(next)
        }
    }

    /** Its id says where it was added first: it has moved to another alvéole since, so this one is another. */
    private fun renamed(rows: List<Pair<String, JsonObject>>, id: String): List<Pair<String, JsonObject>> {
        val other = newId()
        return rows.map { (table, row) -> table to JsonObject(row.mapValues { (key, value) -> if (key in setOf("id", "object_id", "from_id") && value == JsonPrimitive(id)) JsonPrimitive(other) else value }) }
    }

    private fun stamp(at: Long = now()): String = STAMP.format(Instant.ofEpochMilli(at))

    companion object {
        /** How long the widget offers to take the last change back. */
        const val TAKE_BACK_FOR = 60_000L

        private const val SESSION = "session.json"
        private const val LEAVING = "leaving.json"
        private const val SNAPSHOT = "library.json"
        private const val QUEUE = "queue.json"
        private const val LAST = "last.json"
        private const val TOLD = "told.json"

        /** As JavaScript writes it, always with its thousandths: `updated_at` is compared as a text. */
        private val STAMP: DateTimeFormatter = DateTimeFormatterBuilder().appendInstant(3).toFormatter()
    }
}
