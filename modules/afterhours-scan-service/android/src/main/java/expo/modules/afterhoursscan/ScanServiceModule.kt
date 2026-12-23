package expo.modules.afterhoursscan

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

internal object ScanNotification {
  const val ID = 4917
  private const val CHANNEL = "afterhours_scan"

  fun ensureChannel(ctx: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    if (nm.getNotificationChannel(CHANNEL) != null) return
    val ch = NotificationChannel(CHANNEL, "Análise da galeria", NotificationManager.IMPORTANCE_LOW)
    ch.setShowBadge(false)
    ch.lockscreenVisibility = Notification.VISIBILITY_SECRET
    nm.createNotificationChannel(ch)
  }

  // Texto neutro, sem miniaturas nem nomes de arquivos; oculto na tela de bloqueio.
  fun build(ctx: Context, text: String, done: Int, total: Int): Notification {
    ensureChannel(ctx)
    @Suppress("DEPRECATION")
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else Notification.Builder(ctx)
    b.setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle("AfterHours")
      .setContentText(text)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setVisibility(Notification.VISIBILITY_SECRET)
      .setCategory(Notification.CATEGORY_PROGRESS)
      .setProgress(if (total > 0) total else 0, if (total > 0) done.coerceIn(0, total) else 0, total <= 0)
    ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let { launch ->
      launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      b.setContentIntent(PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    return b.build()
  }

  fun post(ctx: Context, text: String, done: Int, total: Int) {
    try {
      ctx.getSystemService(NotificationManager::class.java)?.notify(ID, build(ctx, text, done, total))
    } catch (_: Exception) {
      // sem permissão de notificação: o serviço continua, só não atualiza o texto
    }
  }
}

class ScanServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AfterHoursScanService")

    Function("start") { text: String ->
      val ctx = appContext.reactContext ?: return@Function false
      val intent = Intent(ctx, ScanForegroundService::class.java).putExtra("text", text)
      try {
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent) else ctx.startService(intent)
        true
      } catch (_: Exception) {
        false // ex.: o sistema não permite iniciar agora; a análise segue só com o app aberto
      }
    }

    Function("update") { text: String, done: Int, total: Int ->
      val ctx = appContext.reactContext
      if (ctx != null && ScanForegroundService.running) ScanNotification.post(ctx, text, done, total)
      null
    }

    Function("stop") {
      val ctx = appContext.reactContext
      ctx?.stopService(Intent(ctx, ScanForegroundService::class.java))
      null
    }
  }
}
