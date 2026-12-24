package alvea

import java.io.File
import java.io.IOException
import java.nio.file.Files
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class AlveaTest {
    private val server = FakeServer()
    private val dir: File = Files.createTempDirectory("alvea").toFile()
    private var now = 1_800_000_000_000
    private fun phone() = Alvea(Store(dir), server, Config("https://supabase.test", "public")) { now }
    private val alvea = phone()

    private fun row(id: String, type: String, title: String, properties: String, space: String = "home", at: String = "2026-12-01T10:00:00.000Z") = buildJsonObject {
        put("id", id)
        put("space_id", space)
        put("type_id", type)
        put("title", title)
        put("properties", properties)
        put("updated_at", at)
        put("deleted_at", null as String?)
    }

    private fun link(id: String, from: String, to: String) = json("""{"id":"$id","space_id":"home","from_id":"$from","to_id":"$to","type_id":"relation.belongs_to"}""")

    init {
        server.put("spaces", json("""{"id":"home","name":"Perso"}"""), json("""{"id":"club","name":"Ciné-club"}"""))
        server.put(
            "objects",
            row("one", Item.MEDIA, "One Piece", """{"media_kind":"manga","status":"in_progress","progress":1129,"chapters_out":1131,"ref":"anilist:30013","mal_id":13,"tags":["mer"],"agreed":"{}"}"""),
            row("berserk", Item.MEDIA, "Berserk", """{"media_kind":"manga","status":"wishlist","total":380,"ref":"anilist:30002"}"""),
            row("dune", Item.MEDIA, "Dune", """{"media_kind":"movie","status":"in_progress","ref":"tmdb:movie:438631"}""", "club"),
            row("talk", Item.VIDEO, "Une conférence", """{"status":"todo"}"""),
            row("task", "type.task", "Rien à voir", """{"status":"todo"}"""),
            row("reading", Item.PLACE, "À lire", "{}"),
            // One from before decision 0045.
            row("epics", "type.collection", "Épopées", "{}"),
            row("chores", Item.PLACE, "Corvées", "{}"),
        )
        server.put("relations", link("r1", "one", "epics"), link("r2", "epics", "reading"), link("r3", "berserk", "reading"), link("r4", "talk", "task"), link("r5", "task", "chores"))
        alvea.signIn("me@test", "sesame")
    }

    private fun titles(choice: Choice) = alvea.library().of(choice).map { it.title }
    private fun item(id: String) = alvea.library().item(id)!!

    @Test
    fun `reads the media, by alvéole, kind and state`() {
        assertFalse(alvea.read)
        alvea.sync()
        assertTrue(alvea.read)
        assertEquals(listOf("Berserk", "Dune", "One Piece", "Une conférence"), titles(Choice(status = null)))
        assertEquals(listOf("Dune", "One Piece"), titles(Choice()))
        assertEquals(listOf("Berserk", "One Piece"), titles(Choice("list:reading", status = null)))
        assertEquals(listOf("One Piece"), titles(Choice("list:epics", status = null)))
        assertEquals(listOf("Dune"), titles(Choice("space:club", status = null)))
        assertEquals(listOf("Berserk"), titles(Choice(kind = "manga", status = "wishlist")))
        assertEquals(listOf("Berserk", "Une conférence"), titles(Choice(status = "wishlist")))
        assertEquals(listOf("À lire", "Épopées", "Corvées"), alvea.library().lists.map { it.name })
        assertEquals("À lire", alvea.library().nameOf("list:reading"))
        // An alvéole thrown away since: the widget shows everything, not nothing.
        assertEquals("Tout", alvea.library().nameOf("list:gone"))
        assertEquals(4, titles(Choice("list:gone", status = null)).size)
        assertTrue(server.asked.none { "type.task" in it })
    }

    @Test
    fun `reads more than one page`() {
        repeat(2300) { server.put("objects", row("m$it", Item.MEDIA, "Film $it", """{"media_kind":"movie","status":"done"}""")) }
        alvea.sync()
        assertEquals(2300, titles(Choice(status = "done")).size)
    }

    @Test
    fun `a chapter shows at once, and is sent with its history`() {
        alvea.sync()
        assertTrue(alvea.further("one", 1.0))
        assertEquals(1130.0, item("one").progress, 0.0)
        assertEquals(1, alvea.waiting)
        assertEquals("Chapitre 1130, 1 à lire", alvea.last!!.now)
        now += 5000
        alvea.sync()
        assertEquals(0, alvea.waiting)
        val there = server.properties("one")
        assertEquals("""{"media_kind":"manga","status":"in_progress","progress":1130,"chapters_out":1131,"ref":"anilist:30013","mal_id":13,"tags":["mer"],"agreed":"{}"}""", there.toString())
        val line = server.history("one").single()
        assertEquals("update", line.text("action"))
        assertEquals("user-me@test", line.text("user_id"))
        assertEquals("home", line.text("space_id"))
        assertEquals("""{"properties.progress":[1129,1130]}""", line.text("diff"))
        assertEquals(line.text("at"), server.table("objects")["one"]!!.text("updated_at"))
        assertEquals("2027-01-15T08:00:05.000Z", line.text("at"))
    }

    @Test
    fun `without a network nothing is lost, even once the app was closed`() {
        alvea.sync()
        server.offline = true
        repeat(3) { alvea.further("berserk", 1.0) }
        alvea.state("dune", "done")
        assertThrows(IOException::class.java) { alvea.sync() }
        val again = phone()
        assertEquals(2, again.waiting)
        assertEquals(3.0, again.library().item("berserk")!!.progress, 0.0)
        server.offline = false
        again.sync()
        assertEquals("done", server.properties("dune").text("status"))
        // Three taps in a row are one line of the history.
        assertEquals("""{"properties.progress":[null,3],"properties.status":["wishlist","in_progress"]}""", server.history("berserk").single().text("diff"))
    }

    @Test
    fun `what someone else changed meanwhile stays`() {
        alvea.sync()
        server.meanwhile = { server.put("objects", row("one", Item.MEDIA, "One Piece", """{"media_kind":"manga","status":"in_progress","progress":1129,"rating":5}""", at = "2028-01-01T00:00:00.000Z")) }
        alvea.state("one", "paused")
        alvea.sync()
        assertEquals("""{"media_kind":"manga","status":"paused","progress":1129,"rating":5}""", server.properties("one").toString())
        // A phone whose clock is behind still writes a later date: other devices see that it changed.
        assertEquals("2028-01-01T00:00:00.001Z", server.table("objects")["one"]!!.text("updated_at"))
    }

    @Test
    fun `takes back the last change`() {
        alvea.sync()
        alvea.state("berserk", "done")
        alvea.progress("berserk", 12.0)
        assertTrue(alvea.takeBack())
        assertEquals("done", item("berserk").state!!.key)
        assertFalse(alvea.takeBack())
        alvea.sync()
        assertEquals("""{"media_kind":"manga","status":"done","total":380,"ref":"anilist:30002"}""", server.properties("berserk").toString())
        // Offered for a minute, then no more.
        assertTrue(alvea.next("one"))
        assertEquals("One Piece", alvea.last!!.title)
        now += 61_000
        assertNull(alvea.last)
        alvea.forgetLast()
        // Sent already: taken back all the same.
        alvea.state("dune", "done")
        alvea.sync()
        alvea.takeBack()
        alvea.sync()
        assertEquals("in_progress", server.properties("dune").text("status"))
        assertEquals(2, server.history("dune").size)
    }

    @Test
    fun `the same state again changes nothing`() {
        alvea.sync()
        assertFalse(alvea.state("dune", "in_progress"))
        assertFalse(alvea.state("nothing", "done"))
        assertEquals(0, alvea.waiting)
        assertNull(alvea.last)
    }

    @Test
    fun `adds to a list, once`() {
        alvea.sync()
        val film = json("""{"status":"wishlist","media_kind":"movie","ref":"tmdb:movie:1"}""")
        val made = alvea.add("home", Item.MEDIA, "  Perfect Days ", film, listOf("reading"))
        assertEquals(Alvea.Added("media:home:tmdb:movie:1", false), made)
        assertTrue("Perfect Days" in titles(Choice("list:reading", status = null)))
        assertEquals(Alvea.Added(made.id, true), alvea.add("home", Item.MEDIA, "Perfect Days", film, listOf("reading")))
        // Marked before it was even sent.
        alvea.state(made.id, "done")
        alvea.sync()
        assertEquals("Perfect Days", server.table("objects")[made.id]!!.text("title"))
        assertEquals("done", server.properties(made.id).text("status"))
        assertEquals(1, server.table("relations").values.count { it.text("from_id") == made.id && it.text("to_id") == "reading" })
        assertEquals(listOf("create", "relate", "update"), server.history(made.id).map { it.text("action") })
        // Known under another catalogue's id: the same manga.
        assertEquals(Alvea.Added("one", true), alvea.add("home", Item.MEDIA, "One Piece", json("""{"media_kind":"manga","ref":"other:1","mal_id":13}"""), listOf("reading")))
        // The film of the same number is something else.
        assertFalse(alvea.add("home", Item.MEDIA, "Autre", json("""{"media_kind":"anime","ref":"other:2","mal_id":13}"""), emptyList()).existed)
    }

    @Test
    fun `brings back what was thrown away`() {
        server.put("objects", JsonObject(row("media:home:x:1", Item.MEDIA, "Jeté", """{"media_kind":"movie","status":"done","rating":4}""") + mapOf("deleted_at" to json("""{"a":"2026-01-01"}""")["a"]!!)))
        server.put("objects", JsonObject(row("media:home:x:2", Item.MEDIA, "", """{"erased":true}""") + mapOf("deleted_at" to json("""{"a":"2026-01-01"}""")["a"]!!)))
        alvea.sync()
        for (n in 1..2) alvea.add("home", Item.MEDIA, "Revenu", json("""{"media_kind":"movie","status":"wishlist","ref":"x:$n"}"""), emptyList())
        alvea.sync()
        assertEquals(JsonNull, server.table("objects")["media:home:x:1"]!!["deleted_at"])
        assertEquals(4.0, server.properties("media:home:x:1").number("rating")!!, 0.0)
        assertEquals("Revenu", server.table("objects")["media:home:x:2"]!!.text("title"))
        assertEquals("wishlist", server.properties("media:home:x:2").text("status"))
        assertEquals("restore", server.history("media:home:x:1").single().text("action"))
        assertEquals(6, titles(Choice(status = null)).size)
    }

    @Test
    fun `one that moved to another alvéole is not touched`() {
        server.put("objects", row("media:home:x:3", Item.MEDIA, "Parti", """{"media_kind":"movie","status":"done"}""", "secret"))
        alvea.sync()
        // The phone does not see that alvéole here: it was read by another member.
        server.table("objects").values.removeIf { it.text("space_id") == "secret" }
        alvea.sync()
        server.put("objects", row("media:home:x:3", Item.MEDIA, "Parti", """{"media_kind":"movie","status":"done"}""", "secret"))
        alvea.add("home", Item.MEDIA, "Parti", json("""{"media_kind":"movie","status":"wishlist","ref":"x:3"}"""), listOf("reading"))
        alvea.sync()
        assertEquals("done", server.properties("media:home:x:3").text("status"))
        val here = alvea.library().of(Choice("list:reading", status = null)).single { it.title == "Parti" }
        assertNotEquals("media:home:x:3", here.id)
        assertEquals("home", here.space)
    }

    @Test
    fun `renews its session, and says when it is over`() {
        alvea.sync()
        now += 2 * 3600_000
        alvea.sync()
        assertEquals("token-2", server.token)
        // Ended before its time, by the server.
        server.token = "token-7"
        alvea.sync()
        assertEquals("token-8", server.token)
        server.token = "token-9"
        server.refresh = "refresh-gone"
        alvea.state("dune", "done")
        assertThrows(SignedOut::class.java) { alvea.sync() }
        assertTrue(alvea.expired)
        assertThrows(SignedOut::class.java) { alvea.sync() }
        assertEquals("done", item("dune").state!!.key)
        // Signed in again, what waited leaves.
        alvea.signIn("me@test", "sesame")
        assertFalse(alvea.expired)
        alvea.sync()
        assertEquals("done", server.properties("dune").text("status"))
    }

    @Test
    fun `a server asleep does not sign out`() {
        alvea.sync()
        now += 2 * 3600_000
        server.offline = true
        assertThrows(IOException::class.java) { alvea.sync() }
        assertFalse(alvea.expired)
        server.offline = false
        alvea.sync()
    }

    @Test
    fun `nothing of an account goes to another`() {
        alvea.sync()
        alvea.state("dune", "done")
        alvea.signIn("other@test", "sesame")
        assertEquals(0, alvea.waiting)
        assertFalse(alvea.read)
        alvea.signOut()
        assertFalse(alvea.signedIn)
        assertEquals(0, dir.listFiles()!!.size)
    }

    @Test
    fun `says a wrong password in words`() {
        val e = assertThrows(Refused::class.java) { alvea.signIn("me@test", "no") }
        assertEquals("Adresse ou mot de passe incorrect.", e.message)
    }

    @Test
    fun `signs in with GitHub, only when it asked for it`() {
        assertThrows(Refused::class.java) { alvea.backFromGitHub("from-github") }
        val page = alvea.gitHubPage()
        assertTrue(page, page.startsWith("https://supabase.test/auth/v1/authorize?provider=github&redirect_to=alvea-widget%3A%2F%2Fretour&code_challenge="))
        phone().backFromGitHub("from-github")
        assertTrue(alvea.signedIn)
        assertThrows(Refused::class.java) { alvea.backFromGitHub("from-github") }
    }

    @Test
    fun `a change refused for good is said, and does not hold the others`() {
        alvea.sync()
        alvea.state("dune", "done")
        alvea.state("berserk", "in_progress")
        server.refuse = "PATCH objects" to Reply(403, """{"code":"42501","message":"no right to write"}""")
        alvea.sync()
        assertEquals("no right to write", alvea.refused)
        assertEquals(0, alvea.waiting)
        assertEquals("in_progress", item("dune").state!!.key)
        alvea.seen()
        assertNull(alvea.refused)
        // Any other refusal waits.
        server.refuse = "PATCH objects" to Reply(400, """{"code":"XX000","message":"later"}""")
        alvea.state("dune", "done")
        assertThrows(IOException::class.java) { alvea.sync() }
        assertEquals(1, alvea.waiting)
    }
}
