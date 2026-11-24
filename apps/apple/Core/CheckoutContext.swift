import Foundation

public struct CheckoutContext: Codable, Equatable, Sendable {
    public let language: String
    public let initial_country: String?

    public init(language: String, initialCountry: String?) {
        let base = language.replacingOccurrences(of: "_", with: "-").split(separator: "-").first.map(String.init) ?? "en"
        self.language = ["ru", "en", "de", "fr", "es", "zh"].contains(base) ? base : "en"
        self.initial_country = Self.validCountry(initialCountry)
    }

    public var plategaAvailable: Bool { language == "ru" || initial_country == "RU" }

    public static func validCountry(_ value: String?) -> String? {
        guard let value, value.range(of: "^[A-Z]{2}$", options: .regularExpression) != nil else { return nil }
        return value
    }
}
