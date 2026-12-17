import Foundation

public struct CheckoutContext: Codable, Equatable, Sendable {
    public let language: String

    public var card: String?

    public init(language: String) {
        let base = language.replacingOccurrences(of: "_", with: "-").split(separator: "-").first.map(String.init) ?? "en"
        self.language = ["ru", "en", "de", "fr", "es", "zh"].contains(base) ? base : "en"
    }

    public var currency: String { language == "ru" ? "RUB" : "USD" }

    public static var current: CheckoutContext {
        let chosen = UserDefaults.standard.string(forKey: "language") ?? "system"
        return CheckoutContext(language: chosen == "system" ? (Locale.preferredLanguages.first ?? "en") : chosen)
    }
}
