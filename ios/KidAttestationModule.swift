import DeviceCheck
import ExpoModulesCore

// App Attest as the iOS SDK uses it, with the attested key id kept under the same name.
public final class KidAttestationModule: Module {
  private let keyIdName = "com.k-id.core.appAttestKeyId"

  public func definition() -> ModuleDefinition {
    Name("KidAttestation")

    Function("isAppAttestSupported") { DCAppAttestService.shared.isSupported }

    Function("loadAppAttestKeyId") { () -> String? in
      UserDefaults.standard.string(forKey: self.keyIdName)
    }

    Function("saveAppAttestKeyId") { (keyId: String?) in
      UserDefaults.standard.set(keyId, forKey: self.keyIdName)
    }

    AsyncFunction("generateAppAttestKey") { () async throws -> String in
      try await DCAppAttestService.shared.generateKey()
    }

    AsyncFunction("attestAppAttestKey") { (keyId: String, clientDataHash: String) async throws -> String in
      try await DCAppAttestService.shared.attestKey(keyId, clientDataHash: Self.data(clientDataHash)).base64EncodedString()
    }

    AsyncFunction("generateAppAttestAssertion") { (keyId: String, clientDataHash: String) async throws -> String in
      try await DCAppAttestService.shared.generateAssertion(keyId, clientDataHash: Self.data(clientDataHash))
        .base64EncodedString()
    }
  }

  private static func data(_ base64: String) throws -> Data {
    guard let data = Data(base64Encoded: base64) else { throw InvalidClientDataHashException() }
    return data
  }
}

final class InvalidClientDataHashException: Exception, @unchecked Sendable {
  override var reason: String { "clientDataHash is not base64" }
}
