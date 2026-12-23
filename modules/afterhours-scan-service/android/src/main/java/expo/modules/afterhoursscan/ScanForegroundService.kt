package expo.modules.afterhoursscan

import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Serviço em primeiro plano que roda a tarefa JS "AfterHoursScan" enquanto a análise da
 * galeria estiver em andamento. A tarefa headless mantém os timers do React Native
 * ativos com o app em segundo plano, e o HeadlessJsTaskService segura um wake lock
 * parcial (a CPU continua com a tela apagada). A tarefa termina quando a análise
 * termina ou é pausada, e o serviço se encerra sozinho.
 *
 * Não reinicia sozinho se o sistema matar o processo: ao abrir o app, a análise
 * continua do ponto salvo.
 */
class ScanForegroundService : HeadlessJsTaskService() {
  companion object {
    @Volatile
    var running = false
  }

  private var taskStarted = false

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val text = intent?.getStringExtra("text") ?: "Analisando a galeria"
    val notification = ScanNotification.build(this, text, 0, 0)
    try {
      when {
        Build.VERSION.SDK_INT >= 35 ->
          startForeground(ScanNotification.ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING)
        Build.VERSION.SDK_INT >= 29 ->
          startForeground(ScanNotification.ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else -> startForeground(ScanNotification.ID, notification)
      }
    } catch (_: Exception) {
      stopSelf()
      return START_NOT_STICKY
    }
    running = true
    if (!taskStarted) {
      taskStarted = true
      super.onStartCommand(intent, flags, startId)
    }
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig("AfterHoursScan", Arguments.createMap(), 0, true)

  // Android 15+: limite diário de serviços desse tipo. Para; a análise segue com o app aberto.
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    running = false
    stopForeground(STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}
