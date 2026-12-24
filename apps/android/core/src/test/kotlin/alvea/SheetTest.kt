package alvea

import java.nio.file.Files
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** What apps/web/src/widget/phone.ts asks, and what it expects back. */
class SheetTest {
    private val server = FakeServer().apply {
        put("spaces", json("""{"id":"home","name":"Perso"}"""))
        put("objects", json("""{"id":"one","space_id":"home","type_id":"type.media_item","title":"One Piece","properties":"{\"media_kind\":\"manga\",\"status\":\"in_progress\",\"progress\":7}","updated_at":"2026-12-01T10:00:00.000Z"}"""))
        put("objects", json("""{"id":"reading","space_id":"home","type_id":"type.project","title":"À lire","properties":"{}","updated_at":"2026-12-01T10:00:00.000Z"}"""))
    }
    private val alvea = Alvea(Store(Files.createTempDirectory("alvea").toFile()), server, Config("https://supabase.test", "public"))
    private val did = mutableListOf<String>()
    private val phone = object : Phone {
        override var choice: Choice? = Choice("list:reading")
        override val canPlace = true
        override fun changed() { did += "changed" }
        override fun browse(url: String) { did += url.substringBefore('?') }
        override fun place() { did += "place" }
        override fun close() { did += "close" }
    }

    private fun ask(what: String, args: String = "{}", screen: String = "home", item: String? = null): JsonObject {
        val sheet = Sheet(alvea, Config("https://supabase.test", "public"), "https://site.test/", phone, screen, item)
        val answer = json(sheet.answer(JsonObject(json(args) + json("""{"n":12,"do":"$what"}""")).toString()))
        assertEquals(12.0, answer.number("n")!!, 0.0)
        return answer
    }

    private fun signIn() = ask("signIn", """{"email":" me@test ","password":"sesame"}""")

    @Test
    fun `signs in, and has the alvéoles at once`() {
        assertEquals("none", ask("open")["ok"]!!.jsonObject.text("account"))
        assertEquals("Adresse ou mot de passe incorrect.", ask("signIn", """{"email":"me@test","password":"no"}""").text("error"))
        val opening = signIn()["ok"]!!.jsonObject
        assertEquals("in", opening.text("account"))
        assertEquals("me@test", opening.text("email"))
        assertEquals("""[{"id":"reading","name":"À lire","space":"home"}]""", opening["lists"].toString())
        assertEquals("""[{"id":"home","name":"Perso"}]""", opening["spaces"].toString())
        assertEquals("""{"from":"list:reading","kind":null,"status":"in_progress","theme":"ambre"}""", opening["choice"].toString())
        assertEquals(setOf("screen", "account", "email", "item", "choice", "lists", "spaces", "waiting", "refused", "canPlace", "url", "key"), opening.keys)
        assertEquals(listOf("changed"), did)
        assertEquals("token-1", ask("token").text("ok"))
    }

    @Test
    fun `changes, adds and chooses`() {
        signIn()
        assertEquals("One Piece", ask("open", screen = "item", item = "one")["ok"]!!.jsonObject["item"]!!.jsonObject.text("title"))
        val read = ask("progress", """{"id":"one","at":8}""")["ok"]!!.jsonObject
        assertEquals("""{"media_kind":"manga","status":"in_progress","progress":8}""", read["properties"].toString())
        assertEquals("paused", ask("state", """{"id":"one","status":"paused"}""")["ok"]!!.jsonObject["properties"]!!.jsonObject.text("status"))
        assertEquals(JsonNull, ask("state", """{"id":"gone","status":"paused"}""")["ok"])
        val made = ask("add", """{"space":"home","type":"type.media_item","title":"Dune","properties":{"media_kind":"movie","status":"wishlist","ref":"x:1"},"lists":["reading"]}""")
        assertEquals("""{"id":"media:home:x:1","existed":false}""", made["ok"].toString())
        ask("choose", """{"choice":{"from":null,"kind":"movie","status":null,"theme":"miel"}}""")
        assertEquals(Choice(null, "movie", null, "miel"), phone.choice)
        alvea.sync()
        assertEquals("paused", server.properties("one").text("status"))
        assertEquals("Dune", server.table("objects")["media:home:x:1"]!!.text("title"))
    }

    @Test
    fun `opens, places, closes`() {
        ask("gitHub"); ask("site"); ask("place"); ask("close")
        assertEquals(listOf("https://supabase.test/auth/v1/authorize", "https://site.test/", "place", "close"), did)
        assertEquals("{}", Sheet(alvea, Config("", ""), "", phone, "home").answer("nonsense"))
    }

    @Test
    fun `without a network, says so`() {
        server.offline = true
        assertTrue(signIn().text("error")!!.startsWith("Pas de réseau"))
        assertEquals(0, ask("open")["ok"]!!.jsonObject["lists"]!!.jsonArray.size)
    }
}
