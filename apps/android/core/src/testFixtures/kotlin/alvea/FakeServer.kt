package alvea

import java.io.IOException
import java.net.URLDecoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

fun json(text: String): JsonObject = readObject(text)!!

/** Supabase, as far as the widget asks things of it. */
class FakeServer : Http {
    val tables = mutableMapOf<String, MutableMap<String, JsonObject>>()
    val asked = mutableListOf<String>()
    var offline = false
    var token = "token-1"
    var refresh = "refresh-1"
    private var who = "me@test"

    /** Just before a change is written: what someone else does meanwhile. */
    var meanwhile: (() -> Unit)? = null
    var refuse: Pair<String, Reply>? = null

    fun table(name: String) = tables.getOrPut(name) { linkedMapOf() }
    fun put(name: String, vararg rows: JsonObject) = rows.forEach { table(name)[it.text("id")!!] = it }
    fun properties(id: String) = Item.properties(table("objects")[id]!!)
    fun history(id: String) = table("activity").values.filter { it.text("object_id") == id }

    override fun call(method: String, url: String, headers: Map<String, String>, body: String?): Reply {
        if (offline) throw IOException("offline")
        val asking = url.substringAfter("://").substringAfter('/')
        asked += "$method /$asking"
        val path = asking.substringBefore('?')
        val query = url.substringAfter('?', "").split('&').filter { it.isNotEmpty() }.map { it.substringBefore('=') to URLDecoder.decode(it.substringAfter('='), "UTF-8") }
        if (path == "auth/v1/token") return auth(query.first().second, json(body!!))
        if (path == "auth/v1/logout") return Reply(204, "")
        if (headers["Authorization"] != "Bearer $token") return Reply(401, """{"code":"PGRST301","message":"JWT expired"}""")
        val table = path.removePrefix("rest/v1/")
        refuse?.takeIf { it.first == "$method $table" }?.let { return it.second }
        if (method == "POST") {
            for (row in readArray(body!!)!!) table(table).putIfAbsent(row.text("id")!!, row)
            return Reply(201, "")
        }
        if (method == "PATCH") meanwhile?.also { meanwhile = null }?.invoke()
        val rows = table(table).values.filter { row -> query.all { (key, test) -> key in setOf("select", "order", "limit", "offset") || holds(row[key], test) } }
        if (method == "PATCH") {
            for (row in rows) table(table)[row.text("id")!!] = JsonObject(row + json(body!!))
            return Reply(200, JsonArray(rows).toString())
        }
        val at = query.find { it.first == "offset" }?.second?.toInt() ?: 0
        return Reply(200, JsonArray(rows.drop(at).take(query.find { it.first == "limit" }?.second?.toInt() ?: 1000)).toString())
    }

    private fun holds(value: Any?, test: String): Boolean {
        val text = (value as? JsonPrimitive)?.takeIf { it != JsonNull }?.content
        return when {
            test == "is.null" -> text == null
            test.startsWith("eq.") -> text == test.removePrefix("eq.")
            test.startsWith("in.(") -> text in test.removePrefix("in.(").removeSuffix(")").split(',').map { it.trim('"') }
            else -> error("Not understood: $test")
        }
    }

    private fun auth(grant: String, body: JsonObject): Reply {
        val known = when (grant) {
            "password" -> body.text("password") == "sesame"
            "refresh_token" -> body.text("refresh_token") == refresh
            "pkce" -> body.text("auth_code") == "from-github" && body.text("code_verifier")!!.length >= 43
            else -> false
        }
        if (!known) return Reply(400, if (grant == "password") """{"error_code":"invalid_credentials","msg":"Invalid login credentials"}""" else """{"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}""")
        body.text("email")?.let { who = it }
        val n = token.substringAfter('-').toInt() + if (grant == "refresh_token") 1 else 0
        token = "token-$n"
        refresh = "refresh-$n"
        return Reply(200, buildJsonObject {
            put("access_token", token)
            put("refresh_token", refresh)
            put("expires_in", 3600)
            put("user", json("""{"id":"user-$who","email":"$who"}"""))
        }.toString())
    }
}
