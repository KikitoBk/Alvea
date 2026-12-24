package alvea.widget

import alvea.Refused
import alvea.SignedOut
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import java.io.IOException
import kotlin.concurrent.thread

/** Sends what waits and reads what changed, when there is a network: Android says when, even with the app closed. */
class SendJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        if (params.jobId == TIDY) {
            Widgets.draw(this)
            return false
        }
        thread {
            var again = false
            try {
                // Again when one tapped meanwhile.
                var left = 3
                do alvea.sync() while (alvea.waiting > 0 && --left > 0)
                Widgets.draw(this)
                if (Covers.fetch(this, Widgets.shown(this))) Widgets.draw(this)
            } catch (_: IOException) {
                again = true
            } catch (_: SignedOut) {
                // The widget says to sign in again.
            } catch (_: Refused) {
                again = true
            }
            if (again || alvea.expired) Widgets.draw(this)
            // The regular one comes back by itself.
            jobFinished(params, again && params.jobId != REGULAR)
        }
        return true
    }

    override fun onStopJob(params: JobParameters) = params.jobId == SOON

    companion object {
        private const val SOON = 1
        private const val REGULAR = 2
        private const val TIDY = 3
        private const val HOUR = 3_600_000L

        private fun job(context: Context, id: Int) = JobInfo.Builder(id, ComponentName(context, SendJob::class.java))
        private fun Context.jobs() = getSystemService(JobScheduler::class.java)

        /** In a moment, so that five taps leave together; or right now, when asked for. */
        fun soon(context: Context, now: Boolean = false) {
            val job = job(context, SOON).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
            when {
                !now -> job.setMinimumLatency(1500)
                Build.VERSION.SDK_INT >= 31 -> job.setExpedited(true)
                else -> job.setOverrideDeadline(0)
            }
            context.jobs().schedule(job.build())
        }

        fun regularly(context: Context) {
            if (context.jobs().getPendingJob(REGULAR) == null)
                context.jobs().schedule(job(context, REGULAR).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(3 * HOUR).setPersisted(true).build())
        }

        /** Takes "Annuler" away once its time is over. */
        fun tidy(context: Context, after: Long) {
            context.jobs().schedule(job(context, TIDY).setMinimumLatency(after).build())
        }

        fun stop(context: Context) = context.jobs().cancelAll()
    }
}
