import ExpoModulesCore
import UIKit

#if canImport(DeclaredAgeRange)
  import DeclaredAgeRange
#endif

// Apple's Declared Age Range as the iOS SDK asks for it: the jurisdiction's age gates, presented over the top view
// controller. It needs the app's com.apple.developer.declared-age-range entitlement; without it the request throws and
// no range is shared.
public final class KidAgeRangeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KidAgeRange")

    Function("isSupported") { () -> Bool in
      if #available(iOS 26, *) { return true }
      return false
    }

    AsyncFunction("requestAgeRange") { (ageGates: [Int]) async -> [String: Any]? in
      #if canImport(DeclaredAgeRange)
        if #available(iOS 26, *) { return await Self.requestAgeRange(ageGates) }
      #endif
      return nil
    }
  }

  #if canImport(DeclaredAgeRange)
    @available(iOS 26, *)
    @MainActor
    private static func requestAgeRange(_ ageGates: [Int]) async -> [String: Any]? {
      guard let first = ageGates.first, let presenter = topViewController(),
        case .sharing(let range)? = try? await AgeRangeService.shared.requestAgeRange(
          ageGates: first, ageGates.dropFirst().first, ageGates.dropFirst(2).first, in: presenter)
      else { return nil }
      var signal: [String: Any] = [
        "name": "apple-ios",
        "ageLow": range.lowerBound ?? 0,
        "ageHigh": range.upperBound ?? -1,
      ]
      // The case names are the server's declaration types; describing them avoids switching over the deprecated ones.
      if let declaration = range.ageRangeDeclaration { signal["declarationType"] = String(describing: declaration) }
      return signal
    }
  #endif

  @MainActor
  private static func topViewController() -> UIViewController? {
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .filter { $0.activationState == .foregroundActive }
      .flatMap(\.windows)
      .first(where: \.isKeyWindow)
    var top = window?.rootViewController
    while let presented = top?.presentedViewController { top = presented }
    return top
  }
}
