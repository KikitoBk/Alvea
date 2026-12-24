package alvea.widget

import alvea.Choice
import alvea.FakeServer
import alvea.json
import android.app.Application
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import android.widget.ListView
import android.widget.TextView
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w412dp-h892dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class WidgetTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private val server = FakeServer()
    private var id = 0

    private fun media(id: String, title: String, properties: String, type: String = "type.media_item") =
        server.put("objects", json("""{"id":"$id","space_id":"home","type_id":"$type","title":"$title","properties":${kotlinx.serialization.json.JsonPrimitive(properties)},"updated_at":"2026-12-01T10:00:00.000Z"}"""))

    @Before
    fun before() {
        App.of(context).http = server
        id = shadowOf(AppWidgetManager.getInstance(context)).createWidget(MediaWidget::class.java, R.layout.widget)
        server.put("spaces", json("""{"id":"home","name":"Perso"}"""))
        media("one", "One Piece", """{"media_kind":"manga","status":"in_progress","progress":1129,"chapters_out":1131}""")
        media("slime", "Moi, quand je me réincarne en Slime", """{"media_kind":"manga","status":"in_progress","progress":57,"total":120}""")
        media("dune", "Dune, deuxième partie", """{"media_kind":"movie","status":"in_progress"}""")
        media("hades", "Hades", """{"media_kind":"game","status":"in_progress"}""")
        media("frieren", "Frieren", """{"media_kind":"anime","status":"wishlist","total":28}""")
        media("reading", "À lire", "{}", "type.collection")
        server.put("relations", json("""{"id":"r1","from_id":"one","to_id":"reading","type_id":"relation.belongs_to"}"""))
    }

    private fun signIn() {
        context.alvea.signIn("me@test", "sesame")
        context.alvea.sync()
    }

    /** As a launcher does it. */
    private fun show(width: Int = 340, height: Int = 380, name: String? = null): View {
        val density = context.resources.displayMetrics.density
        val frame = AppWidgetHostView(context)
        frame.addView(Widgets.views(context, id, width, height).apply(context, frame))
        repeat(2) {
            shadowOf(Looper.getMainLooper()).idle()
            frame.measure(View.MeasureSpec.makeMeasureSpec((width * density).toInt(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((height * density).toInt(), View.MeasureSpec.EXACTLY))
            frame.layout(0, 0, frame.measuredWidth, frame.measuredHeight)
        }
        if (name != null) {
            val picture = Bitmap.createBitmap(frame.width, frame.height, Bitmap.Config.ARGB_8888)
            frame.draw(Canvas(picture).apply { drawColor(0xFF4A6B8A.toInt()) })
            File("build/pictures").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        return frame
    }

    private fun View.text(id: Int) = findViewById<TextView>(id).text.toString()
    private fun View.names(): List<String> = findViewById<ListView>(R.id.list).let { list -> (0 until list.adapter.count).map { list.adapter.getView(it, null, list).text(R.id.name) } }
    private fun View.shows(id: Int) = findViewById<View>(id).isShown

    private fun tap(what: String, item: String) =
        Robolectric.buildActivity(TapActivity::class.java, TapActivity.fill(what, item).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)).create().get()

    @Test
    fun `asks to sign in, then shows what is going on`() {
        var view = show(name = "signed-out")
        assertEquals("Se connecter", view.text(R.id.act))
        assertTrue(!view.shows(R.id.add_box) && !view.shows(R.id.list) && !view.shows(R.id.states))
        signIn()
        view = show(name = "list")
        assertEquals("Ma médiathèque", view.text(R.id.title))
        assertEquals("En cours", view.text(R.id.about))
        assertEquals(listOf("Dune, deuxième partie", "Hades", "Moi, quand je me réincarne en Slime", "One Piece"), view.names())
        val list = view.findViewById<ListView>(R.id.list)
        val lines = (0 until 4).map { list.adapter.getView(it, null, list) }
        assertEquals(listOf("Film", "Jeu", "Chapitre 57 sur 120", "Chapitre 1129, 2 à lire"), lines.map { it.text(R.id.where) })
        assertEquals("One Piece : un chapitre de plus", lines[3].findViewById<View>(R.id.next).contentDescription)
        assertEquals("Dune, deuxième partie : vu", lines[0].findViewById<View>(R.id.next).contentDescription)
    }

    @Test
    fun `one more chapter, and back`() {
        signIn()
        assertTrue(tap(TapActivity.NEXT, "one").isFinishing)
        var view = show(name = "undo")
        assertEquals("Chapitre 1130, 1 à lire : One Piece", view.text(R.id.said))
        view.findViewById<View>(R.id.undo).performClick()
        shadowOf(Looper.getMainLooper()).idle()
        view = show()
        assertTrue(!view.shows(R.id.foot))
        assertEquals(1129.0, context.alvea.library().item("one")!!.progress, 0.0)
        // A film seen leaves those going on, and can still be taken back.
        tap(TapActivity.NEXT, "dune")
        view = show()
        assertTrue("Dune, deuxième partie" !in view.names())
        assertEquals("Terminé : Dune, deuxième partie", view.text(R.id.said))
    }

    @Test
    fun `another state in one tap`() {
        signIn()
        show().findViewById<View>(R.id.state2).performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("wishlist", Widgets.choice(context, id).status)
        assertEquals(listOf("Frieren"), show(name = "wishlist").names())
        show().findViewById<View>(R.id.state4).performClick()
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(Widgets.choice(context, id).status)
        assertEquals(5, show(name = "all").names().size)
    }

    @Test
    fun `shows a list, in honey, small or narrow`() {
        signIn()
        Widgets.choose(context, id, Choice("list:reading", "manga", null, "miel"))
        val view = show(name = "miel")
        assertEquals("À lire", view.text(R.id.title))
        assertEquals("Mangas", view.text(R.id.about))
        assertEquals(listOf("One Piece"), view.names())
        Widgets.choose(context, id, Choice(theme = "miel"))
        tap(TapActivity.NEXT, "slime")
        show(name = "miel-all")
        assertTrue(!show(190, 180, "small").shows(R.id.states))
        show(290, 300, "narrow")
        Widgets.choose(context, id, Choice(status = "dropped"))
        assertEquals("Rien ici.", show(name = "empty").text(R.id.message))
    }

    @Test
    fun `a tap on a line opens its sheet`() {
        signIn()
        tap(TapActivity.OPEN, "one")
        val next = shadowOf(context as Application).nextStartedActivity
        assertEquals(ComponentName(context, SheetActivity::class.java), next.component)
        assertEquals("one", next.getStringExtra("item"))
        assertEquals("item", next.getStringExtra("screen"))
    }

    @Test
    fun `more than it can hold`() {
        repeat(80) { media("m$it", "Film ${it + 100}", """{"media_kind":"movie","status":"done"}""") }
        signIn()
        Widgets.choose(context, id, Choice(status = "done"))
        val names = show().names()
        assertEquals(Widgets.MOST + 1, names.size)
        assertEquals("Et 20 de plus dans Alvéa", names.last())
    }

    @Test
    @Config(sdk = [28])
    fun `before Android 12, the lines come from a service`() {
        signIn()
        val rows = Robolectric.setupService(RowsService::class.java).onGetViewFactory(Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        rows.onDataSetChanged()
        assertEquals(4, rows.count)
        assertEquals("One Piece", rows.getViewAt(3)!!.apply(context, FrameLayout(context)).text(R.id.name))
        assertNull(rows.getViewAt(4))
        assertNotNull(show())
    }

    @Test
    fun `covers are cut to their frame`() {
        for ((w, h) in listOf(300 to 450, 640 to 360, 40 to 900)) {
            val out = java.io.ByteArrayOutputStream()
            Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFFAA5533.toInt()) }.compress(Bitmap.CompressFormat.PNG, 100, out)
            val small = Covers.small(out.toByteArray())!!
            assertEquals(108 to 156, small.width to small.height)
            assertEquals(0xFFAA5533.toInt(), small.getPixel(54, 78))
            assertEquals(0, small.getPixel(0, 0))
        }
        assertNull(Covers.small("not a picture".toByteArray()))
    }
}
