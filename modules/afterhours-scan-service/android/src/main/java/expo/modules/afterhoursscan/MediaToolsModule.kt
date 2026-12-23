package expo.modules.afterhoursscan

import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Acesso total à galeria para apagar originais: permissão especial "Acesso a todos os
 * arquivos" (MANAGE_EXTERNAL_STORAGE, Android 11+), concedida pelo usuário nas
 * configurações. Com ela o app apaga o arquivo e o registro na galeria diretamente, sem
 * diálogo do sistema; a confirmação é feita no próprio AfterHours antes de chamar isto.
 *
 * Também confere quais itens ainda existem, para relatar o resultado real.
 */
class MediaToolsModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext ?: throw IllegalStateException("Sem contexto")

  private fun files() = MediaStore.Files.getContentUri("external")

  private data class Row(val id: Long, val type: Int, val path: String?)

  /** Itens que ainda existem no MediaStore. */
  private fun rows(ids: List<Long>): Map<Long, Row> {
    if (ids.isEmpty()) return emptyMap()
    val out = HashMap<Long, Row>()
    @Suppress("DEPRECATION")
    val projection = arrayOf(
      MediaStore.Files.FileColumns._ID,
      MediaStore.Files.FileColumns.MEDIA_TYPE,
      MediaStore.Files.FileColumns.DATA,
    )
    ids.chunked(400).forEach { chunk ->
      val selection = "${MediaStore.Files.FileColumns._ID} IN (${chunk.joinToString(",")})"
      ctx.contentResolver.query(files(), projection, selection, null, null)?.use { c ->
        while (c.moveToNext()) {
          val id = c.getLong(0)
          out[id] = Row(id, c.getInt(1), c.getString(2))
        }
      }
    }
    return out
  }

  private fun uriFor(r: Row): Uri = when (r.type) {
    MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO -> ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, r.id)
    MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE -> ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, r.id)
    else -> ContentUris.withAppendedId(files(), r.id)
  }

  private fun allFiles(): Boolean = Build.VERSION.SDK_INT >= 30 && Environment.isExternalStorageManager()

  /** Ainda existe: registro na galeria ou arquivo no disco. */
  private fun stillThere(ids: List<Long>, known: Map<Long, Row>): List<Long> {
    val now = rows(ids)
    return ids.filter { id -> now.containsKey(id) || (known[id]?.path?.let { File(it).exists() } ?: false) }
  }

  override fun definition() = ModuleDefinition {
    Name("AfterHoursMediaTools")

    /** 'granted' | 'denied' | 'unsupported' (Android 10 ou anterior: não precisa). */
    Function("manageMediaStatus") {
      when {
        Build.VERSION.SDK_INT < 30 -> "unsupported"
        allFiles() -> "granted"
        else -> "denied"
      }
    }

    /** Abre a tela do sistema "Acesso a todos os arquivos" do AfterHours. */
    Function("openManageMediaSettings") {
      if (Build.VERSION.SDK_INT < 30) return@Function false
      val activity = appContext.currentActivity
      val specific = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${ctx.packageName}"))
      val general = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
      for (intent in listOf(specific, general)) {
        try {
          if (activity != null) activity.startActivity(intent)
          else ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return@Function true
        } catch (_: Exception) {
          // tenta a tela geral
        }
      }
      false
    }

    /** Ids que ainda existem na galeria. */
    AsyncFunction("existing") { ids: List<String> ->
      val longs = ids.mapNotNull { it.toLongOrNull() }
      rows(longs).keys.map { it.toString() }
    }

    /**
     * Apaga direto (só com "Acesso a todos os arquivos"): registro na galeria e arquivo.
     * Retorna { deleted, errors }.
     */
    AsyncFunction("deleteDirect") { ids: List<String> ->
      if (!allFiles()) throw IllegalStateException("Acesso a todos os arquivos não concedido")
      val longs = ids.mapNotNull { it.toLongOrNull() }
      val before = rows(longs)
      val errors = mutableListOf<String>()
      val scan = mutableListOf<String>()
      before.values.forEach { r ->
        try {
          ctx.contentResolver.delete(uriFor(r), null, null)
        } catch (e: Exception) {
          errors.add("${e.javaClass.simpleName}: ${e.message}")
        }
        // Se o arquivo continuar no disco, apaga direto e avisa a galeria.
        val path = r.path
        if (path != null) {
          val f = File(path)
          if (f.exists()) {
            if (!f.delete()) errors.add("não foi possível apagar o arquivo")
            scan.add(path)
          }
        }
      }
      if (scan.isNotEmpty()) {
        try {
          MediaScannerConnection.scanFile(ctx, scan.toTypedArray(), null, null)
        } catch (_: Exception) {
        }
        // Remove registros que apontam para arquivos já apagados.
        before.values.filter { it.path != null && !File(it.path).exists() }.forEach { r ->
          try {
            ctx.contentResolver.delete(ContentUris.withAppendedId(files(), r.id), null, null)
          } catch (_: Exception) {
          }
        }
      }
      val remaining = stillThere(before.keys.toList(), before)
      mapOf("deleted" to (before.size - remaining.size), "errors" to errors.distinct().take(3))
    }
  }
}
