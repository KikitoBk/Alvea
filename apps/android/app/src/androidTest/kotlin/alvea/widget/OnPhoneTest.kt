package alvea.widget

import alvea.Choice
import alvea.FakeServer
import alvea.json
import android.app.Activity
import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.ListView
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** What only a real Android can say: its launcher's side of the widget, its browser, its network code. */
@RunWith(AndroidJUnit4::class)
class OnPhoneTest {
    private val phone = InstrumentationRegistry.getInstrumentation()
    private val context: Context = phone.targetContext
    private val server = FakeServer()

    private fun media(id: String, title: String, properties: String, type: String = "type.media_item") =
        server.put("objects", json("""{"id":"$id","space_id":"home","type_id":"$type","title":"$title","properties":${JsonPrimitive(properties)},"updated_at":"2026-12-01T10:00:00.000Z"}"""))

    @Before
    fun before() {
        server.put("spaces", json("""{"id":"home","name":"Perso"}"""))
        media("one", "One Piece", """{"media_kind":"manga","status":"in_progress","progress":1129,"chapters_out":1131}""")
        media("dune", "Dune", """{"media_kind":"movie","status":"in_progress"}""")
        repeat(12) { media("m$it", "Série ${it + 10}", """{"media_kind":"series","status":"in_progress","progress":$it,"total":20}""") }
        App.of(context).http = server
        context.alvea.signOut()
        context.alvea.signIn("me@test", "sesame")
        context.alvea.sync()
    }

    private fun <T> main(act: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return act()
        var out: Result<T>? = null
        phone.runOnMainSync { out = runCatching(act) }
        return out!!.getOrThrow()
    }

    private fun until(what: String, seconds: Int = 40, true_: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + seconds * 1000
        while (!true_()) {
            check(SystemClock.uptimeMillis() < end) { "Never came: $what" }
            Thread.sleep(100)
        }
    }

    /** Small enough to go in a log. */
    private fun small(shot: Bitmap): Bitmap = shot.copy(Bitmap.Config.ARGB_8888, false).let { Bitmap.createScaledBitmap(it, 420, 420 * it.height / it.width, true) }

    private fun picture(name: String, small: Bitmap) =
        File(context.getExternalFilesDir(null), "$name.jpg").outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 75, it) }

    /** Waits for the sheet to be there for the eyes: what is behind it is darkened, so what is bright is its own. */
    private fun seen(name: String) {
        var last: Bitmap? = null
        try {
            until("$name on the screen") {
                val shot = phone.uiAutomation.takeScreenshot()?.let(::small)?.also { last = it } ?: return@until false
                (shot.height / 2 until shot.height * 95 / 100).sumOf { y -> (0 until shot.width).count { x -> Color.red(shot.getPixel(x, y)) > 200 } } > 300
            }
            Thread.sleep(400)
            phone.uiAutomation.takeScreenshot()?.let { last = small(it) }
        } finally {
            last?.let { picture(name, it) }
        }
    }

    // --- The sheet

    private fun find(view: View): WebView? = view as? WebView ?: (view as? ViewGroup)?.let { group -> (0 until group.childCount).firstNotNullOfOrNull { find(group.getChildAt(it)) } }

    private fun Activity.js(code: String): String {
        val said = CountDownLatch(1)
        var out = ""
        main { find(window.decorView)!!.evaluateJavascript(code) { out = it; said.countDown() } }
        assertTrue("The page answers", said.await(20, TimeUnit.SECONDS))
        return out.trim('"')
    }

    private fun open(screen: String, item: String? = null, widget: Int = 0): Activity {
        assumeTrue("This Android's browser is too old", SheetActivity.canShow(context))
        return phone.startActivitySync(SheetActivity.intent(context, screen, widget, item))
    }

    private fun Activity.press(name: String) = js("(()=>{const b=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')??b.textContent).trim()==='$name');b?.click();return b?1:0})()")

    @Test
    fun theSheetReadsAndWrites() {
        val sheet = open("item", "one")
        until("the title") { sheet.js("document.querySelector('h1')?.textContent ?? ''") == "One Piece" }
        seen("sheet")
        assertEquals("1", sheet.press("Un chapitre de plus"))
        until("the chapter written") { context.alvea.library().item("one")!!.progress == 1130.0 }
        until("the chapter shown") { sheet.js("document.querySelector('input').value") == "1130" }
        // Typed, then left with the phone's Back: written all the same.
        sheet.js("(()=>{const i=document.querySelector('input');i.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'1100');i.dispatchEvent(new Event('input',{bubbles:true}))})()")
        main { sheet.finish() }
        until("what was typed") { context.alvea.library().item("one")!!.progress == 1100.0 }
        context.alvea.sync()
        assertEquals(1100.0, server.properties("one")["progress"].toString().toDouble(), 0.0)
    }

    @Test
    fun theSheetOpensForAll() {
        for ((screen, title) in listOf("add" to "Ajouter", "home" to "Alvéa, sur l’écran d’accueil", "choose" to "Ce que montre le widget")) {
            val sheet = open(screen, widget = if (screen == "home") 0 else 77)
            until(title) { sheet.js("document.querySelector('h1')?.textContent ?? ''") == title }
            seen(screen)
            main { sheet.finish() }
        }
        val out = open("home")
        until("the button") { out.press("Se déconnecter") == "1" }
        until("signed out") { !context.alvea.signedIn }
        until("the form") { out.js("document.querySelectorAll('input').length") == "2" }
        main { out.finish() }
    }

    // --- The widget

    private fun all(view: View): Sequence<View> = sequenceOf(view) + if (view is ViewGroup) (0 until view.childCount).asSequence().flatMap { all(view.getChildAt(it)) } else emptySequence()

    @Test
    fun theWidgetLivesOnAHomeScreen() {
        val manager = AppWidgetManager.getInstance(context)
        val host = AppWidgetHost(context, 7)
        val id = host.allocateAppWidgetId()
        try {
            // phone.sh allows it.
            assertTrue(manager.bindAppWidgetIdIfAllowed(id, ComponentName(context, MediaWidget::class.java)))
            Widgets.choose(context, id, Choice())
            val home = phone.startActivitySync(Intent(context, Activity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            lateinit var view: AppWidgetHostView
            val density = context.resources.displayMetrics.density
            main {
                host.startListening()
                view = host.createView(home, id, manager.getAppWidgetInfo(id))
                home.setContentView(FrameLayout(home).apply { addView(view, FrameLayout.LayoutParams((340 * density).toInt(), (420 * density).toInt(), Gravity.CENTER)) })
            }
            fun shown(id: Int, text: String? = null): View? = main { all(view).firstOrNull { it.id == id && it.isShown && (text == null || (it as TextView).text.toString() == text) } }
            fun line(name: String): View? = main { all(view).filterIsInstance<ListView>().firstOrNull()?.let { list -> (0 until list.childCount).map(list::getChildAt).find { row -> all(row).any { it is TextView && it.text.toString() == name } } } }
            fun tap(what: View) {
                val at = IntArray(2)
                main { what.getLocationOnScreen(at) }
                val now = SystemClock.uptimeMillis()
                for ((action, late) in listOf(MotionEvent.ACTION_DOWN to 0, MotionEvent.ACTION_UP to 60)) {
                    phone.uiAutomation.injectInputEvent(MotionEvent.obtain(now, now + late, action, at[0] + what.width / 2f, at[1] + what.height / 2f, 0).apply { source = InputDevice.SOURCE_TOUCHSCREEN }, true)
                }
            }

            until("the lines") { line("Dune") != null && line("One Piece") != null }
            assertEquals(14, main { all(view).filterIsInstance<ListView>().first().adapter.count })
            Thread.sleep(400)
            phone.uiAutomation.takeScreenshot()?.let { picture("widget", small(it)) }
            // One tap on +1.
            tap(line("One Piece")!!.findViewById(R.id.next))
            until("one more chapter") { context.alvea.library().item("one")!!.progress == 1130.0 }
            until("the widget drawn again") { shown(R.id.said, "Chapitre 1130, 1 à lire : One Piece") != null }
            until("the line drawn again") { main { all(line("One Piece") ?: view).any { it is TextView && it.text.toString() == "Chapitre 1130, 1 à lire" } } }
            Thread.sleep(400)
            phone.uiAutomation.takeScreenshot()?.let { picture("widget-tapped", small(it)) }
            // Android sends it by itself, a moment later.
            until("sent", 90) { server.properties("one")["progress"].toString() == "1130" }
            // Another state: other lines, and back.
            tap(shown(R.id.state3)!!)
            until("nothing done yet") { shown(R.id.message, "Rien de terminé ici.") != null }
            tap(shown(R.id.state1)!!)
            until("the lines again") { line("Dune") != null && shown(R.id.message) == null }
            main { home.finish() }
        } catch (e: Throwable) {
            phone.uiAutomation.takeScreenshot()?.let { picture("widget-failed", small(it)) }
            throw e
        } finally {
            main { host.stopListening() }
            host.deleteHost()
        }
    }

    @Test
    fun itsNetworkCodeCanChangeARow() {
        val connection = URL("https://example.com/").openConnection() as HttpURLConnection
        connection.requestMethod = "PATCH"
        assertEquals("PATCH", connection.requestMethod)
    }
}
