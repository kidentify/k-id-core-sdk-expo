package com.kid.core.expo

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.os.Bundle
import com.google.android.gms.tasks.Task
import com.google.android.play.agesignals.AgeSignalsAccessRequest
import com.google.android.play.agesignals.AgeSignalsManagerFactory
import com.google.android.play.agesignals.AgeSignalsRequest
import com.google.android.play.agesignals.AgeSignalsResult
import com.google.android.play.agesignals.model.AgeRangeSource
import com.google.android.play.agesignals.model.AgeSignalsStatus
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

// Google Play Age Signals as the Android SDK asks for it, from the app's current activity. Play takes an app's age
// gates from Play Console, not the request.
class KidAgeSignalsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KidAgeSignals")

    AsyncFunction("requestAgeSignal") Coroutine { ->
      withContext(Dispatchers.Main) { appContext.currentActivity?.let { requestAgeSignal(it) } }
    }
  }

  private suspend fun requestAgeSignal(activity: Activity): Map<String, Any>? {
    if (!activity.isInForeground()) return null
    return try {
      val manager = AgeSignalsManagerFactory.create(activity.applicationContext)
      val access = manager
        .requestAgeSignalsAccess(AgeSignalsAccessRequest.builder().setActivity(activity).build())
        .awaitUnlessBlocked(activity)
      if (access?.ageSignalsStatus() != AgeSignalsStatus.SHARED) return null
      googlePlayAgeSignal(manager.checkAgeSignals(AgeSignalsRequest.builder().build()).await())
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      null
    }
  }

  // Android silently blocks Play's consent screen from opening in the background, and the access request then never
  // completes. Play posts its answer before the activity can resume from that screen, so access still open when the
  // activity resumes after a stop was blocked. The check opens no screen and is simply awaited.
  private suspend fun <T> Task<T>.awaitUnlessBlocked(activity: Activity): T? = coroutineScope {
    val answer = async { await() }
    val returned = async { activity.returnsFromStop() }
    select<T?> {
      answer.onAwait { it }
      returned.onAwait { if (isComplete) answer.await() else null }
    }.also { coroutineContext.cancelChildren() }
  }
}

private val ageRangeSources = mapOf(
  AgeRangeSource.TIER_A to "TIER_A",
  AgeRangeSource.TIER_B to "TIER_B",
  AgeRangeSource.TIER_C to "TIER_C",
  AgeRangeSource.TIER_D to "TIER_D",
)

private fun googlePlayAgeSignal(result: AgeSignalsResult): Map<String, Any>? {
  val ageLow = result.ageLower() ?: return null
  val signal = mutableMapOf<String, Any>("name" to "google-play", "ageLow" to ageLow, "ageHigh" to (result.ageUpper() ?: -1))
  ageRangeSources[result.ageRangeSource()]?.let { signal["declarationType"] = it }
  return signal
}

private suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { continuation ->
  addOnCompleteListener(Runnable::run) { task ->
    val error = task.exception
    if (error == null) continuation.resume(task.result) else continuation.resumeWithException(error)
  }
}

private suspend fun Activity.returnsFromStop(): Unit = suspendCancellableCoroutine { continuation ->
  val callbacks = object : Application.ActivityLifecycleCallbacks {
    private var stopped = false

    private fun end() {
      unregisterActivityLifecycleCallbacks(this)
      continuation.resume(Unit)
    }

    override fun onActivityStopped(activity: Activity) {
      stopped = true
    }

    override fun onActivityResumed(activity: Activity) {
      if (stopped) end()
    }

    override fun onActivityDestroyed(activity: Activity) = unregisterActivityLifecycleCallbacks(this)

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityStarted(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
  }
  registerActivityLifecycleCallbacks(callbacks)
  continuation.invokeOnCancellation { unregisterActivityLifecycleCallbacks(callbacks) }
}

private fun Activity.isInForeground(): Boolean {
  if (isFinishing || isDestroyed) return false
  val process = ActivityManager.RunningAppProcessInfo()
  ActivityManager.getMyMemoryState(process)
  return process.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
}
