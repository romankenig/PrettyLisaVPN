import XCTest
@testable import PrettyLisaCore

final class CheckoutContextTests: XCTestCase {
    func testCurrency() {
        XCTAssertEqual(CheckoutContext(language: "ru-RU").currency, "RUB")
        XCTAssertEqual(CheckoutContext(language: "en").currency, "USD")
    }
    func testWireContextHasNoConnectionIPOrAccountIdentity() throws {
        let data = try WireJSON.encode(CheckoutContext(language: "ru"))
        let value = try JSONSerialization.jsonObject(with: data) as! [String: String]
        XCTAssertEqual(value, ["language": "ru"])
    }
}
