package dev.simol.xyzlog.widget

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.notify.NotificationScheduler
import java.util.concurrent.TimeUnit

/**
 * Periodically refreshes the widgets so changes arriving via Obsidian Sync show
 * up without opening the app, and keeps the reminder schedule current.
 */
class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        TrackerStore.reload(applicationContext)
        Widgets.repaint(applicationContext)
        NotificationScheduler.scheduleNext(applicationContext)
        return Result.success()
    }

    companion object {
        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<RefreshWorker>(15, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                "xyzlog-refresh",
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }
    }
}
