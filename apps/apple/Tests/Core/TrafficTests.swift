import XCTest
@testable import PrettyLisaCore

final class TrafficTests: XCTestCase {
    func testRemoteRulesNeverShareLocalMasks() throws {
        var local = TrafficSelection()
        local.include.masks = ["private.example"]
        var rules = RemoteRules(local, methods: ["wireguard"])
        let data = try WireJSON.encode(rules)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("private.example"))
        rules.mode = .include
        XCTAssertEqual(try rules.resolve(local, catalog: []).include.masks, local.include.masks)
        rules.include = [UUID().uuidString]
        XCTAssertThrowsError(try rules.resolve(local, catalog: []))
    }

    func testDefaultsAndIndependentSelections() throws {
        var selection = TrafficSelection()
        XCTAssertTrue(try selection.policy().automatic_route)
        selection.include.masks = ["EXAMPLE.COM", "*.example.com"]
        selection.exclude.masks = ["other.example"]
        XCTAssertEqual(try selection.policy().domains, [])
        selection.mode = .include
        XCTAssertEqual(try selection.policy().domains, ["*.example.com", "example.com"])
        selection.mode = .exclude; selection.automatic_route = false
        XCTAssertEqual(try selection.policy().domains, ["other.example"])
        XCTAssertFalse(try selection.policy().automatic_route)
        let saved = try JSONDecoder().decode(TrafficSelection.self, from: JSONEncoder().encode(selection))
        XCTAssertEqual(saved, selection)
    }
    func testInvalidMasksAndCatalogNeverReachEngine() throws {
        for mask in ["https://example.com", "example.com/path", "*example.com", "example..com", "127.0.0.1", "evil.example\nother.example"] {
            XCTAssertThrowsError(try TrafficSelection.normalizeMask(mask))
        }
        var selection = TrafficSelection()
        selection.include.services = [TrafficService(id: UUID().uuidString, name: "Service", domains: ["example.com"], ipv4_cidrs: ["127.0.0.0/8"])]
        XCTAssertThrowsError(try selection.policy())
        selection.include.services = [TrafficService(id: UUID().uuidString, name: "Service", domains: ["example.com"], ipv4_cidrs: ["91.108.4.0/22"])]
        selection.mode = .include
        XCTAssertEqual(try selection.policy().ipv4_cidrs, ["91.108.4.0/22"])
    }
}
