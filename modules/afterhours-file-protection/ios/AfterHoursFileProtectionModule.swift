import ExpoModulesCore
import Foundation

internal final class InvalidFileUriException: Exception {
  override var reason: String {
    "Expected a file:// URI"
  }
}

// Marca diretórios do cofre com NSURLIsExcludedFromBackupKey (iCloud/Finder não copiam)
// e aplica a classe de Data Protection `completeUnlessOpen`: os arquivos ficam cifrados
// pelo iOS quando o aparelho está bloqueado, mas uma importação já aberta pode terminar.
public final class AfterHoursFileProtectionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AfterHoursFileProtection")

    Function("protectDirectory") { (uri: String) -> Bool in
      guard var url = URL(string: uri), url.isFileURL else {
        throw InvalidFileUriException()
      }
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try url.setResourceValues(values)
      try FileManager.default.setAttributes(
        [.protectionKey: FileProtectionType.completeUnlessOpen],
        ofItemAtPath: url.path
      )
      return true
    }

    Function("isExcludedFromBackup") { (uri: String) -> Bool in
      guard let url = URL(string: uri), url.isFileURL else {
        return false
      }
      let values = try url.resourceValues(forKeys: [.isExcludedFromBackupKey])
      return values.isExcludedFromBackup ?? false
    }
  }
}
