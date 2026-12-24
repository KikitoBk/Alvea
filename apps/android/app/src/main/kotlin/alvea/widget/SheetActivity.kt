package alvea.widget

import alvea.Choice
import alvea.Phone
import alvea.Refused
import alvea.Sheet
import android.annotation.SuppressLint
import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.IOException
import java.util.concurrent.Executors

/**
 * The page over the Home screen: a film's state, a manga's chapter, adding,
 * choosing, signing in. It is the app's own (apps/web/src/widget), packed in
 * here: nothing else is ever loaded in it, and only it can talk to the phone.
 */
class SheetActivity : Activity(), Phone {
    private lateinit var web: WebView
    private val work = Executors.newSingleThreadExecutor()
    private var page: JavaScriptReplyProxy? = null
    private var widget = 0
    private var below = 0

    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)
        val placing = intent.action == AppWidgetManager.ACTION_APPWIDGET_CONFIGURE
        // Placed as it is, whatever one does here.
        if (placing) setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget))
        if (!canShow(this)) {
            Toast.makeText(this, "Mets à jour « Android System WebView » dans le Play Store, puis réessaie.", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        val screen = if (placing) "choose" else intent.getStringExtra(SCREEN)?.takeIf { it in SCREENS } ?: "home"
        val sheet = Sheet(alvea, App.of(this).config, BuildConfig.SITE, this, screen, intent.getStringExtra(ITEM))
        intent.data?.takeIf { it.scheme == "alvea-widget" }?.let { back(sheet, it) }

        val files = WebViewAssetLoader.Builder().addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web = WebView(this).apply {
            setBackgroundColor(0)
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = files.shouldInterceptRequest(request.url)
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                override fun onPageFinished(view: WebView, url: String) = room()
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    finish()
                    return true
                }
            }
        }
        WebViewCompat.addWebMessageListener(web, "alveaPhone", setOf(ORIGIN)) { _, message, _, main, reply ->
            val asked = message.data
            if (main && asked != null) {
                page = reply
                work.execute {
                    val answer = sheet.answer(asked)
                    runOnUiThread { if (!isDestroyed) reply.postMessage(answer) }
                }
            }
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val frame = FrameLayout(this).apply { addView(web) }
        setContentView(frame)
        // Above the keyboard; the sheet itself goes down behind the bar at the bottom.
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            view.setPadding(bars.left, bars.top, bars.right, keyboard)
            below = if (keyboard > 0) 0 else (bars.bottom / resources.displayMetrics.density).toInt()
            room()
            WindowInsetsCompat.CONSUMED
        }
        web.loadUrl("$ORIGIN/widget.html")
    }

    private fun room() = web.evaluateJavascript("document.documentElement?.style.setProperty('--below','${below}px')", null)

    /** GitHub said yes, or no. Asked before the page: it opens on the answer. */
    private fun back(sheet: Sheet, answer: Uri) {
        val code = answer.getQueryParameter("code")
        work.execute {
            val wrong = try {
                if (code == null) answer.getQueryParameter("error_description") ?: "GitHub n’a pas répondu." else null.also { sheet.fromGitHub(code) }
            } catch (_: IOException) {
                "Pas de réseau. Réessaie dans un instant."
            } catch (e: Refused) {
                e.message
            }
            runOnUiThread {
                if (wrong != null) Toast.makeText(this, wrong, Toast.LENGTH_LONG).show()
                // Back to the sheet one left for GitHub.
                if (!isTaskRoot) finish()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (::web.isInitialized) web.onResume()
        page?.postMessage("""{"event":"back"}""")
    }

    override fun onPause() {
        // What is being typed is written now, as when the app is put away.
        if (::web.isInitialized) {
            web.evaluateJavascript("dispatchEvent(new Event('pagehide'))", null)
            web.onPause()
        }
        super.onPause()
    }

    override fun onDestroy() {
        if (::web.isInitialized) {
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        }
        work.shutdown()
        super.onDestroy()
    }

    // --- Phone

    override var choice: Choice?
        get() = if (widget == 0) null else Widgets.choice(this, widget)
        set(value) {
            if (widget != 0 && value != null) Widgets.choose(this, widget, value)
        }

    override val canPlace: Boolean get() = AppWidgetManager.getInstance(this).isRequestPinAppWidgetSupported
    override fun changed() = Widgets.changed(applicationContext)
    override fun place() {
        AppWidgetManager.getInstance(this).requestPinAppWidget(ComponentName(this, MediaWidget::class.java), null, null)
    }
    override fun close() = runOnUiThread { finishAndRemoveTask() }
    override fun browse(url: String) = runOnUiThread {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "Aucun navigateur sur ce téléphone.", Toast.LENGTH_LONG).show()
        }
    }

    companion object {
        private const val ORIGIN = "https://${WebViewAssetLoader.DEFAULT_DOMAIN}"
        private const val SCREEN = "screen"
        private const val ITEM = "item"
        private val SCREENS = setOf("home", "item", "add", "choose")

        /** The page asks for a browser of 2023 or later: Android's own is updated by the Play Store. */
        fun canShow(context: Context): Boolean =
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
                (WebViewCompat.getCurrentWebViewPackage(context)?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0) >= 111

        fun intent(context: Context, screen: String, widget: Int, item: String? = null): Intent =
            Intent(context, SheetActivity::class.java)
                .setData(Uri.parse("alvea:sheet/$screen/$widget"))
                .putExtra(SCREEN, screen)
                .putExtra(ITEM, item)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
    }
}
