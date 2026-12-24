package alvea.widget

import alvea.Alvea
import alvea.Choice
import alvea.Item
import alvea.Library
import alvea.Next
import alvea.State
import alvea.readObject
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService

/** The widget: a list, and what one does with it without opening Alvéa (decision 0042). */
class MediaWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Widgets.draw(context)
        SendJob.regularly(context)
        SendJob.soon(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = Widgets.draw(context)
    override fun onDeleted(context: Context, ids: IntArray) = ids.forEach { Widgets.choose(context, it, null) }
    override fun onDisabled(context: Context) = SendJob.stop(context)

    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)
        when (intent.action) {
            STATE -> {
                Widgets.choose(context, id, Widgets.choice(context, id).copy(status = intent.getStringExtra(STATE)))
                Widgets.draw(context)
                // Those of this state may never have been shown: their covers.
                SendJob.soon(context)
            }
            UNDO -> {
                context.alvea.takeBack()
                Widgets.changed(context)
            }
            FORGET -> {
                context.alvea.forgetLast()
                Widgets.draw(context)
            }
            READ -> {
                val network = context.getSystemService(ConnectivityManager::class.java).activeNetwork != null
                Widgets.draw(context, if (network) "Mise à jour…" else "Pas de réseau")
                SendJob.soon(context, now = true)
            }
            SEEN -> {
                context.alvea.seen()
                Widgets.draw(context)
            }
            else -> super.onReceive(context, intent)
        }
    }

    companion object {
        const val STATE = "alvea.STATE"
        const val UNDO = "alvea.UNDO"
        const val FORGET = "alvea.FORGET"
        const val READ = "alvea.READ"
        const val SEEN = "alvea.SEEN"
    }
}

/** The lines of the list, one at a time: how it was done before Android 12. */
class RowsService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent) = object : RemoteViewsFactory {
        private var rows = emptyList<Widgets.Row>()
        override fun onCreate() = Unit
        override fun onDestroy() = Unit
        override fun onDataSetChanged() {
            rows = Widgets.rows(this@RowsService, intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0))
        }
        override fun getCount() = rows.size
        override fun getViewAt(at: Int): RemoteViews? = rows.getOrNull(at)?.views?.invoke()
        override fun getItemId(at: Int) = rows.getOrNull(at)?.id ?: 0
        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount() = 1
        override fun hasStableIds() = true
    }
}

object Widgets {
    /** Past this many, the rest is a line that opens Alvéa: a widget's pictures have to fit in a memory of their own. */
    const val MOST = 60

    // --- What each shows

    private fun choices(context: Context) = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)
    fun choice(context: Context, id: Int): Choice = choices(context).getString("$id", null)?.let(::readObject)?.let(Choice::of) ?: Choice()
    fun choose(context: Context, id: Int, choice: Choice?) = choices(context).edit().apply { if (choice == null) remove("$id") else putString("$id", choice.toJson().toString()) }.apply()

    fun ids(context: Context): IntArray = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, MediaWidget::class.java))
    fun shown(context: Context): List<Item> = context.alvea.library().let { library -> ids(context).flatMap { library.of(choice(context, it)).take(MOST) }.distinctBy { it.id } }

    /** Shown at once, sent in a moment. */
    fun changed(context: Context) {
        draw(context)
        SendJob.soon(context)
        if (context.alvea.last != null) SendJob.tidy(context, Alvea.TAKE_BACK_FOR + 1000)
    }

    // --- Drawing

    /** With a `note` in place of what it shows, while it is being read again. */
    fun draw(context: Context, note: String? = null) {
        val manager = AppWidgetManager.getInstance(context)
        for (id in ids(context)) {
            val options = manager.getAppWidgetOptions(id)
            fun room(key: String, unsaid: Int) = options.getInt(key).takeIf { it > 0 } ?: unsaid
            manager.updateAppWidget(id, views(context, id, room(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 320), room(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 300), note))
            @Suppress("DEPRECATION")
            if (Build.VERSION.SDK_INT < 31) manager.notifyAppWidgetViewDataChanged(id, R.id.list)
        }
    }

    /** The whole of it, for a room of this many dp. */
    fun views(context: Context, id: Int, width: Int, height: Int, note: String? = null): RemoteViews {
        val alvea = context.alvea
        val library = alvea.library()
        val choice = choice(context, id)
        val look = Look.of(choice.theme)
        val views = RemoteViews(context.packageName, R.layout.widget)
        val signedIn = alvea.signedIn && !alvea.expired

        views.setInt(android.R.id.background, "setBackgroundResource", look.panel)
        views.setTextViewText(R.id.title, library.nameOf(choice.from))
        views.setTextColor(R.id.title, look.ink)
        views.setTextViewText(R.id.about, note ?: about(choice))
        views.setTextColor(R.id.about, look.soft)
        views.setOnClickPendingIntent(R.id.heading, sheet(context, id, "choose"))
        views.setContentDescription(R.id.heading, "${library.nameOf(choice.from)}, ${about(choice)}. Changer ce que montre le widget")

        views.setInt(R.id.read, "setColorFilter", look.soft)
        views.setOnClickPendingIntent(R.id.read, tell(context, id, MediaWidget.READ))
        views.setViewVisibility(R.id.read, if (signedIn && width >= 230) View.VISIBLE else View.GONE)
        views.setInt(R.id.add, "setBackgroundResource", look.button)
        views.setInt(R.id.add, "setColorFilter", look.onButton)
        views.setOnClickPendingIntent(R.id.add, sheet(context, id, "add"))
        views.setViewVisibility(R.id.add_box, if (signedIn) View.VISIBLE else View.GONE)

        states(context, views, id, choice, look, if (!signedIn || height < 190) 0 else width)

        val rows = if (signedIn) rows(context, id) else emptyList()
        val message = when {
            !alvea.signedIn -> "Connecte ton compte Alvéa pour voir tes jeux, films et livres." to "Se connecter"
            alvea.expired -> "Ta session est finie. Ce que tu as changé attend sur ce téléphone." to "Se reconnecter"
            !alvea.read -> "Tes jeux, films et livres arrivent." to null
            rows.isEmpty() -> nothing(choice) to "Ajouter"
            else -> null
        }
        views.setViewVisibility(R.id.list, if (message == null) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.empty, if (message == null) View.GONE else View.VISIBLE)
        if (message != null) {
            views.setTextViewText(R.id.message, message.first)
            views.setTextColor(R.id.message, look.soft)
            views.setViewVisibility(R.id.act, if (message.second == null || (rows.isEmpty() && signedIn && height < 170)) View.GONE else View.VISIBLE)
            views.setTextViewText(R.id.act, message.second)
            views.setInt(R.id.act, "setBackgroundResource", look.pill)
            views.setTextColor(R.id.act, look.onButton)
            views.setOnClickPendingIntent(R.id.act, sheet(context, id, if (signedIn) "add" else "home"))
        } else {
            list(context, views, id, rows)
        }
        foot(context, views, id, look)
        return views
    }

    private fun about(choice: Choice): String {
        val state = State.entries.find { it.key == choice.status }?.label
        val kind = KINDS[choice.kind]
        return listOfNotNull(kind, state?.let { if (kind == null) it else it.replaceFirstChar(Char::lowercase) }).joinToString(", ").ifEmpty { "Tout" }
    }

    private fun nothing(choice: Choice) = when (choice.status) {
        State.InProgress.key -> "Rien en cours ici."
        State.Wishlist.key -> "Rien à découvrir ici."
        State.Done.key -> "Rien de terminé ici."
        else -> "Rien ici."
    }

    /** One tap to see what is to be discovered, or what is done, without opening anything. */
    private fun states(context: Context, views: RemoteViews, id: Int, choice: Choice, look: Look, width: Int) {
        // Larger letters take more room.
        val room = width / context.resources.configuration.fontScale.coerceAtLeast(1f)
        views.setViewVisibility(R.id.states, if (room < 285) View.GONE else View.VISIBLE)
        for ((at, state) in STATES.withIndex()) {
            val chip = CHIPS[at]
            val on = choice.status == state.first
            views.setTextViewText(chip, state.second)
            views.setViewVisibility(chip, if (at < 3 || room >= 325) View.VISIBLE else View.GONE)
            views.setInt(chip, "setBackgroundResource", if (on) look.chipOn else look.chip)
            views.setTextColor(chip, if (on) look.onChip else look.soft)
            views.setContentDescription(chip, if (on) "${state.second}, choisi" else state.second)
            views.setOnClickPendingIntent(chip, tell(context, id, MediaWidget.STATE, state.first))
        }
    }

    /** What just happened, and how to take it back; or what the server refused. */
    private fun foot(context: Context, views: RemoteViews, id: Int, look: Look) {
        val last = context.alvea.last
        val refused = context.alvea.refused
        views.setViewVisibility(R.id.foot, if (last == null && refused == null) View.GONE else View.VISIBLE)
        views.setInt(R.id.foot, "setBackgroundResource", look.foot)
        views.setTextColor(R.id.said, look.ink)
        views.setTextColor(R.id.undo, look.accent)
        if (refused != null) {
            views.setTextViewText(R.id.said, "Un changement a été refusé par le serveur.")
            views.setTextViewText(R.id.undo, "Compris")
            views.setOnClickPendingIntent(R.id.undo, tell(context, id, MediaWidget.SEEN))
            views.setOnClickPendingIntent(R.id.said, tell(context, id, MediaWidget.SEEN))
        } else if (last != null) {
            views.setTextViewText(R.id.said, "${last.now} : ${last.title}")
            views.setTextViewText(R.id.undo, "Annuler")
            views.setOnClickPendingIntent(R.id.undo, tell(context, id, MediaWidget.UNDO))
            views.setOnClickPendingIntent(R.id.said, tell(context, id, MediaWidget.FORGET))
        }
    }

    // --- The list

    class Row(val id: Long, val views: () -> RemoteViews)

    private fun list(context: Context, views: RemoteViews, id: Int, rows: List<Row>) {
        views.setPendingIntentTemplate(R.id.list, TapActivity.template(context, id))
        if (Build.VERSION.SDK_INT >= 31) {
            val items = RemoteViews.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(1)
            for (row in rows) items.addItem(row.id, row.views())
            views.setRemoteAdapter(R.id.list, items.build())
        } else {
            val service = Intent(context, RowsService::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
            // Told apart by its address: extras do not count.
            service.data = Uri.parse("alvea:rows/$id")
            @Suppress("DEPRECATION")
            views.setRemoteAdapter(R.id.list, service)
        }
    }

    fun rows(context: Context, id: Int): List<Row> {
        val library: Library = context.alvea.library()
        val choice = choice(context, id)
        val look = Look.of(choice.theme)
        val all = library.of(choice)
        val rows = all.take(MOST).map { item -> Row(number(item.id)) { row(context, item, choice, look) } }
        if (all.size <= MOST) return rows
        return rows + Row(1) {
            RemoteViews(context.packageName, R.layout.row).apply {
                setTextViewText(R.id.name, "Et ${all.size - MOST} de plus dans Alvéa")
                setTextColor(R.id.name, look.accent)
                for (gone in intArrayOf(R.id.cover, R.id.where, R.id.next)) setViewVisibility(gone, View.GONE)
                setOnClickFillInIntent(R.id.row, TapActivity.fill(TapActivity.SITE, ""))
            }
        }
    }

    /** The same for the same id, and apart for others: what a list needs to keep its place. */
    private fun number(id: String): Long = id.fold(1125899906842597L) { h, c -> 31 * h + c.code }

    private fun row(context: Context, item: Item, choice: Choice, look: Look) = RemoteViews(context.packageName, R.layout.row).apply {
        setTextViewText(R.id.name, item.title)
        setTextColor(R.id.name, look.ink)
        // Among those "En cours", saying so on each line says nothing: its kind, then.
        val kind = KIND[item.kind]
        val where = if (item.progress <= 0 || item.unit == null) (if (choice.status != null && item.state?.key == choice.status) kind else listOfNotNull(kind, item.state?.label?.replaceFirstChar(Char::lowercase)).joinToString(", ")) else item.where
        setTextViewText(R.id.where, where)
        setViewVisibility(R.id.where, if (where.isNullOrEmpty()) View.GONE else View.VISIBLE)
        setTextColor(R.id.where, look.soft)
        val cover = Covers.of(context, item)
        if (cover != null) setImageViewBitmap(R.id.cover, cover) else setImageViewResource(R.id.cover, look.noCover)
        setOnClickFillInIntent(R.id.row, TapActivity.fill(TapActivity.OPEN, item.id))
        setContentDescription(R.id.row, listOfNotNull(item.title, where).joinToString(", "))

        val next = item.next
        setViewVisibility(R.id.next, if (next == null) View.GONE else View.VISIBLE)
        if (next == null) return@apply
        setViewVisibility(R.id.more, if (next == Next.Further) View.VISIBLE else View.GONE)
        setViewVisibility(R.id.sign, if (next == Next.Further) View.GONE else View.VISIBLE)
        setInt(R.id.more, "setBackgroundResource", look.round)
        setTextColor(R.id.more, look.accent)
        setInt(R.id.sign, "setBackgroundResource", look.round)
        setInt(R.id.sign, "setColorFilter", look.accent)
        setImageViewResource(R.id.sign, if (next == Next.Start) R.drawable.play else R.drawable.check)
        setOnClickFillInIntent(R.id.next, TapActivity.fill(TapActivity.NEXT, item.id))
        setContentDescription(
            R.id.next,
            when (next) {
                Next.Further -> "${item.title} : un ${item.unit?.lowercase()} de plus"
                Next.Start -> "${item.title} : commencer"
                Next.Finish -> "${item.title} : ${if (item.type == Item.VIDEO || item.kind == "movie") "vu" else "terminé"}"
            },
        )
    }

    // --- Where taps go

    private fun tell(context: Context, id: Int, what: String, state: String? = null): PendingIntent {
        val intent = Intent(context, MediaWidget::class.java).setAction(what).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(MediaWidget.STATE, state)
        intent.data = Uri.parse("alvea:$what/$id/${state ?: ""}")
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun sheet(context: Context, id: Int, screen: String): PendingIntent =
        PendingIntent.getActivity(context, 0, SheetActivity.intent(context, screen, id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    private val CHIPS = intArrayOf(R.id.state1, R.id.state2, R.id.state3, R.id.state4)
    private val STATES = listOf("in_progress" to "En cours", "wishlist" to "À découvrir", "done" to "Terminé", null to "Tous")
    private val KIND = mapOf("manga" to "Manga", "anime" to "Anime", "series" to "Série", "movie" to "Film", "game" to "Jeu", "book" to "Livre", "video" to "Vidéo", "music" to "Musique")
    private val KINDS = mapOf("manga" to "Mangas", "anime" to "Animes", "series" to "Séries", "movie" to "Films", "game" to "Jeux", "book" to "Livres", "video" to "Vidéos")
}
