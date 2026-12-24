package alvea

import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MediaTest {
    private fun item(properties: String, type: String = Item.MEDIA) = Item("i", "s", type, "Titre", json(properties))

    @Test
    fun `follows the rule of the app at each chapter`() {
        val cases = readArray(File(System.getProperty("alvea.cases")).readText())!!
        for (case in cases) assertEquals(case.text("say"), case["patch"], atProgress(case["properties"]!!.jsonObject, case.number("at")!!))
        assert(cases.size > 8)
    }

    @Test
    fun `says where one is`() {
        assertEquals("Chapitre 57 sur 120", item("""{"media_kind":"manga","status":"in_progress","progress":57,"total":120}""").where)
        assertEquals("Chapitre 1129, 2 à lire", item("""{"media_kind":"manga","status":"in_progress","progress":1129,"chapters_out":1131}""").where)
        assertEquals("Chapitre 10,5", item("""{"media_kind":"manga","status":"in_progress","progress":10.5}""").where)
        assertEquals("À découvrir", item("""{"media_kind":"manga","status":"wishlist"}""").where)
        assertEquals("Terminé", item("""{"media_kind":"movie","status":"done"}""").where)
        assertEquals("Vue", item("""{"status":"done"}""", Item.VIDEO).where)
        assertEquals("", item("{}").where)
    }

    @Test
    fun `loads only safe pictures`() {
        assertEquals("https://a.test/x.jpg", item("""{"cover":"https://a.test/x.jpg"}""").cover)
        assertNull(item("""{"cover":"http://a.test/x.jpg"}""").cover)
        assertNull(item("""{"cover":"javascript:alert(1)"}""").cover)
        assertNull(item("""{"cover":3}""").cover)
    }

    @Test
    fun `offers the next step`() {
        assertEquals(Next.Further, item("""{"media_kind":"manga","status":"wishlist"}""").next)
        assertEquals(Next.Further, item("""{"media_kind":"series","status":"paused","progress":3}""").next)
        assertEquals(Next.Finish, item("""{"media_kind":"movie","status":"wishlist"}""").next)
        assertEquals(Next.Finish, item("""{"status":"todo"}""", Item.VIDEO).next)
        assertEquals(Next.Start, item("""{"media_kind":"game","status":"wishlist"}""").next)
        assertEquals(Next.Finish, item("""{"media_kind":"game","status":"in_progress"}""").next)
        assertNull(item("""{"media_kind":"manga","status":"done"}""").next)
        assertNull(item("""{"status":"done"}""", Item.VIDEO).next)
    }
}
