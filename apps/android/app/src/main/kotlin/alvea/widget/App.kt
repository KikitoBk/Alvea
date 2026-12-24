package alvea.widget

import alvea.Alvea
import alvea.Config
import alvea.Http
import alvea.Reply
import alvea.Store
import android.app.Application
import android.content.Context
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** One for the whole app: the widget, the sheet and the sending share its locks. */
class App : Application() {
    var http: Http = Http(::request)
    val config = Config(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_KEY)
    val alvea: Alvea by lazy { Alvea(Store(File(noBackupFilesDir, "alvea")), { method, url, headers, body -> http.call(method, url, headers, body) }, config) }

    companion object {
        fun of(context: Context): App = context.applicationContext as App
    }
}

val Context.alvea: Alvea get() = App.of(this).alvea

private fun request(method: String, url: String, headers: Map<String, String>, body: String?): Reply {
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
        connection.requestMethod = method
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        connection.instanceFollowRedirects = false
        for ((name, value) in headers) connection.setRequestProperty(name, value)
        if (body != null || method == "POST") {
            connection.doOutput = true
            connection.outputStream.use { it.write((body ?: "").toByteArray()) }
        }
        val status = connection.responseCode
        val stream = if (status < 400) connection.inputStream else connection.errorStream
        return Reply(status, stream?.use { it.readBytes().decodeToString() } ?: "")
    } finally {
        connection.disconnect()
    }
}
