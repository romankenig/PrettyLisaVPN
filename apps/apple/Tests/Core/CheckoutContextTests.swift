import XCTest
@testable import PrettyLisaCore

final class CheckoutContextTests: XCTestCase {
    func testRoutingUsesLanguageOrInitialCountry() {
        XCTAssertTrue(CheckoutContext(language: "ru-RU", initialCountry: nil).plategaAvailable)
        XCTAssertTrue(CheckoutContext(language: "en", initialCountry: "RU").plategaAvailable)
        XCTAssertFalse(CheckoutContext(language: "en", initialCountry: "DE").plategaAvailable)
        XCTAssertFalse(CheckoutContext(language: "en", initialCountry: nil).plategaAvailable)
        XCTAssertNil(CheckoutContext.validCountry("Russia"))
    }
    func testWireContextHasNoConnectionIPOrAccountIdentity() throws {
        let data = try WireJSON.encode(CheckoutContext(language: "ru", initialCountry: "DE"))
        let value = try JSONSerialization.jsonObject(with: data) as! [String: String]
        XCTAssertEqual(value, ["language": "ru", "initial_country": "DE"])
    }
}
