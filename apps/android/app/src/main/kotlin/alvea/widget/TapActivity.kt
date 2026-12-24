package alvea.widget

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle

/** A list gives all its taps to one place, which has to be an activity to open the sheet. This one shows nothing. */
class TapActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val item = intent.getStringExtra(ITEM)
        when (intent.getStringExtra(WHAT)) {
            NEXT -> if (item != null && alvea.next(item)) Widgets.changed(this)
            OPEN -> startActivity(SheetActivity.intent(this, "item", intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0), item))
            SITE -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.SITE)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        finish()
    }

    companion object {
        private const val WHAT = "what"
        private const val ITEM = "item"
        const val NEXT = "next"
        const val OPEN = "open"
        const val SITE = "site"

        /** What each line fills in. */
        fun fill(what: String, item: String): Intent = Intent().putExtra(WHAT, what).putExtra(ITEM, item)

        fun template(context: Context, widget: Int): PendingIntent {
            val intent = Intent(context, TapActivity::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
            // Lines fill it in, so it can change; it names this activity, so it goes nowhere else.
            val filled = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            return PendingIntent.getActivity(context, widget, intent, PendingIntent.FLAG_UPDATE_CURRENT or filled)
        }
    }
}
