package alvea

import java.io.IOException
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/** What only the phone can do for the page. */
interface Phone {
    /** What the widget one comes from shows; null when there is none. */
    var choice: Choice?
    val canPlace: Boolean

    /** Something changed: the widgets are drawn again, and it is sent. */
    fun changed()
    fun browse(url: String)
    fun place()
    fun close()
}

/** Answers the page that opens over the Home screen (apps/web/src/widget/phone.ts says what it asks). */
class Sheet(private val alvea: Alvea, private val config: Config, private val site: String, private val phone: Phone, private val screen: String, private val item: String? = null) {
    /** From a thread of its own: some of it waits for the server. */
    fun answer(message: String): String {
        val asked = readObject(message) ?: return "{}"
        val said = try {
            "ok" to (act(asked.text("do") ?: "", asked) ?: JsonNull)
        } catch (e: IOException) {
            "error" to JsonPrimitive("Pas de réseau, ou le serveur ne répond pas. Réessaie dans un instant.")
        } catch (e: SignedOut) {
            "error" to JsonPrimitive("Ta session est finie : reconnecte-toi depuis le widget.")
        } catch (e: Refused) {
            "error" to JsonPrimitive(e.message)
        }
        return JsonObject(mapOf("n" to (asked["n"] ?: JsonNull), said)).toString()
    }

    private fun act(what: String, a: JsonObject): JsonElement? {
        when (what) {
            "open" -> return opening()
            "signIn" -> {
                alvea.signIn(a.text("email")!!, a.text("password")!!)
                return arrived()
            }
            "signOut" -> {
                alvea.signOut()
                phone.changed()
                return opening()
            }
            "gitHub" -> phone.browse(alvea.gitHubPage())
            "item" -> return shown(a.text("id"))
            "state" -> return changed(a.text("id")!!) { alvea.state(it, a.text("status")!!) }
            "progress" -> return changed(a.text("id")!!) { alvea.progress(it, a.number("at")!!) }
            "add" -> {
                val made = alvea.add(a.text("space")!!, a.text("type")!!, a.text("title")!!, a["properties"]!!.jsonObject, a["lists"]!!.jsonArray.map { it.jsonPrimitive.content })
                phone.changed()
                return buildJsonObject {
                    put("id", made.id)
                    put("existed", made.existed)
                }
            }
            "choose" -> {
                phone.choice = Choice.of(a["choice"]!!.jsonObject)
                phone.changed()
            }
            "token" -> return JsonPrimitive(alvea.token())
            "place" -> phone.place()
            "site" -> phone.browse(site)
            "close" -> phone.close()
        }
        return null
    }

    /** Back from GitHub, with its answer. */
    fun fromGitHub(code: String) {
        alvea.backFromGitHub(code)
        arrived()
    }

    /** Signed in: the lists come at once if they can, or later by themselves. */
    private fun arrived(): JsonElement {
        try {
            alvea.sync()
        } catch (_: IOException) {
        }
        phone.changed()
        return opening()
    }

    private fun changed(id: String, change: (String) -> Unit): JsonElement? {
        change(id)
        phone.changed()
        return shown(id)
    }

    private fun shown(id: String?): JsonElement? = id?.let(alvea.library()::item)?.let {
        buildJsonObject {
            put("id", it.id)
            put("type", it.type)
            put("title", it.title)
            put("properties", it.properties)
        }
    }

    private fun opening(): JsonElement {
        val library = alvea.library()
        return buildJsonObject {
            put("screen", screen)
            put("account", if (!alvea.signedIn) "none" else if (alvea.expired) "expired" else "in")
            put("email", alvea.email)
            put("item", shown(item) ?: JsonNull)
            put("choice", phone.choice?.toJson() ?: JsonNull)
            put("lists", named(library.lists))
            put("spaces", named(library.spaces))
            put("waiting", alvea.waiting)
            put("refused", alvea.refused)
            put("canPlace", phone.canPlace)
            put("url", config.url)
            put("key", config.key)
        }
    }

    private fun named(all: List<Named>): JsonArray = buildJsonArray {
        for (one in all) add(buildJsonObject {
            put("id", one.id)
            put("name", one.name)
            if (one.space != null) put("space", one.space)
        })
    }
}
