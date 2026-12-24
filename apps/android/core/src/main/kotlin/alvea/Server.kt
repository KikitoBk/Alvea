package alvea

import java.io.IOException
import java.net.URLEncoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/** The same public values as the site (apps/web/.env): the rules of the database protect what is in it. */
data class Config(val url: String, val key: String) {
    companion object {
        /** Where GitHub's answer comes back: this app opens it (AndroidManifest.xml). To be allowed once in Supabase (docs/widget-android.md). */
        const val BACK = "alvea-widget://retour"
    }
}

class Reply(val status: Int, val body: String) {
    val ok: Boolean get() = status in 200..299
}

/** Requests, so that tests have a server of their own. */
fun interface Http {
    @Throws(IOException::class)
    fun call(method: String, url: String, headers: Map<String, String>, body: String?): Reply
}

/** Said to the person as it is. */
class Refused(message: String, val code: String = "") : Exception(message) {
    /** Can only ever be refused, whenever it is sent again: the rule of `isHopeless` in packages/model (sync.ts). */
    val hopeless: Boolean get() = Regex("^2[23]...$").matches(code) || code == "42501" || code.startsWith("PGRST1")
}

/** The session is over: one has to sign in again. */
class SignedOut : Exception("Reconnecte-toi")

private fun enc(value: String) = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

/** The person's account: an address and a password, or GitHub. */
internal class Accounts(private val http: Http, private val config: Config) {
    fun withPassword(email: String, password: String): JsonObject = token("password", buildJsonObject {
        put("email", email)
        put("password", password)
    })

    fun withCode(code: String, verifier: String): JsonObject = token("pkce", buildJsonObject {
        put("auth_code", code)
        put("code_verifier", verifier)
    })

    fun renew(refresh: String): JsonObject = token("refresh_token", buildJsonObject { put("refresh_token", refresh) })

    /** Where one says yes to GitHub. */
    fun gitHubPage(challenge: String): String =
        "${config.url}/auth/v1/authorize?provider=github&redirect_to=${enc(Config.BACK)}&code_challenge=$challenge&code_challenge_method=s256"

    fun leave(token: String) {
        http.call("POST", "${config.url}/auth/v1/logout?scope=local", mapOf("apikey" to config.key, "Authorization" to "Bearer $token"), null)
    }

    private fun token(grant: String, body: JsonObject): JsonObject {
        val reply = http.call("POST", "${config.url}/auth/v1/token?grant_type=$grant", mapOf("apikey" to config.key, "Content-Type" to "application/json"), body.toString())
        val json = readObject(reply.body)
        if (reply.ok && json?.text("access_token") != null) return json
        // Asleep, or too many at once: not an answer about who one is.
        if (reply.status >= 500 || reply.status == 429) throw IOException("${reply.status}")
        val said = json?.text("error_code") ?: json?.text("code") ?: ""
        val message = json?.text("msg") ?: json?.text("message") ?: json?.text("error_description") ?: "Le serveur a répondu ${reply.status}."
        throw Refused(if (said == "invalid_credentials" || message.startsWith("Invalid login")) "Adresse ou mot de passe incorrect." else message, said)
    }
}

/** The tables, as their owner sees them. */
internal class Tables(private val http: Http, private val config: Config, private val token: String) {
    private fun call(method: String, path: String, body: String? = null, prefer: String? = null): String {
        val headers = buildMap {
            put("apikey", config.key)
            put("Authorization", "Bearer $token")
            put("Accept", "application/json")
            if (body != null) put("Content-Type", "application/json")
            if (prefer != null) put("Prefer", prefer)
        }
        val reply = http.call(method, "${config.url}/rest/v1/$path", headers, body)
        if (reply.ok) return reply.body
        if (reply.status == 401) throw SignedOut()
        if (reply.status >= 500 || reply.status == 429) throw IOException("${reply.status}")
        val json = readObject(reply.body)
        throw Refused(json?.text("message") ?: "Le serveur a répondu ${reply.status}.", json?.text("code") ?: "")
    }

    /** All of them: the server gives a thousand at once. */
    fun all(path: String): List<JsonObject> {
        val out = mutableListOf<JsonObject>()
        do {
            val some = readArray(call("GET", "$path&limit=$PAGE&offset=${out.size}")) ?: throw IOException("unreadable")
            out += some
        } while (some.size == PAGE)
        return out
    }

    /** The media, the alvéoles, and what is in them: nothing else of the account comes to the phone. */
    fun everything(at: Long): Snapshot {
        val objects = all("objects?select=id,space_id,type_id,title,properties,updated_at&type_id=in.(${Item.MEDIA},${Item.VIDEO},${Item.PLACES.joinToString(",")})&deleted_at=is.null&order=id")
        val lists = objects.filter { it.text("type_id") in Item.PLACES }.map { "\"${it.text("id")!!.replace("\"", "")}\"" }
        return Snapshot(
            objects = objects,
            relations = lists.chunked(40).flatMap { all("relations?select=id,from_id,to_id,type_id&type_id=eq.${Library.BELONGS}&to_id=in.(${enc(it.joinToString(","))})&order=id") },
            spaces = all("spaces?select=id,name&order=created_at,id"),
            at = at,
        )
    }

    fun objectRow(id: String): JsonObject? =
        readArray(call("GET", "objects?select=id,space_id,type_id,title,properties,updated_at,deleted_at&id=eq.${enc(id)}"))?.firstOrNull()

    /** Unless someone else changed it since it was `seen`: then nothing is written, and it says so. */
    fun change(id: String, seen: String?, values: JsonObject): Boolean {
        val same = if (seen == null) "updated_at=is.null" else "updated_at=eq.${enc(seen)}"
        return !readArray(call("PATCH", "objects?select=id&id=eq.${enc(id)}&$same", values.toString(), "return=representation")).isNullOrEmpty()
    }

    /** Sent twice, it is there once. */
    fun add(table: String, row: JsonObject) {
        call("POST", table, JsonArray(listOf(row)).toString(), "resolution=ignore-duplicates,return=minimal")
    }

    private companion object {
        const val PAGE = 1000
    }
}

internal fun JsonObject.values(vararg changed: Pair<String, String?>): JsonObject = JsonObject(this + changed.associate { (k, v) -> k to JsonPrimitive(v) })
