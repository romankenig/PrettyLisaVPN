import XCTest
@testable import PrettyLisaCore
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

private actor EntryTransport: HTTPTransport {
    var hosts: [String] = []
    var requests: [URLRequest] = []
    let status: Int
    init(status: Int = 200) { self.status = status }
    func send(_ request: URLRequest) async throws -> (Data, Int) {
        hosts.append(request.url!.host!)
        requests.append(request)
        if status != 200 { return (Data(#"{"error":{"code":"BUSINESS_ERROR"}}"#.utf8), status) }
        if request.url!.host == "api-a.prettylisavpn.com" { throw ClientError("TIMEOUT") }
        return (Data("{}".utf8), 200)
    }
}
final class APIFailoverTests: XCTestCase {
    func testFixedEntriesAndStickySuccess() async throws {
        UserDefaults.standard.set("https://evil.example", forKey: "PrettyLisaVPN.apiOrigin")
        defer { UserDefaults.standard.removeObject(forKey: "PrettyLisaVPN.apiOrigin") }
        let upstream = EntryTransport(), transport = APIFailoverTransport(upstream: upstream)
        let request = URLRequest(url: URL(string: "https://api.prettylisavpn.com/version")!)
        _ = try await transport.send(request); _ = try await transport.send(request)
        let hosts = await upstream.hosts
        XCTAssertEqual(hosts, ["api-a.prettylisavpn.com", "api-b.prettylisavpn.com", "api-b.prettylisavpn.com"])
    }
    func testDoesNotBypassAuthenticationOrRateLimit() async throws {
        UserDefaults.standard.removeObject(forKey: "PrettyLisaVPN.apiOrigin")
        for status in [401, 403, 429, 503] {
            let upstream = EntryTransport(status: status), transport = APIFailoverTransport(upstream: upstream)
            let result = try await transport.send(URLRequest(url: URL(string: "https://api.prettylisavpn.com/me")!))
            XCTAssertEqual(result.1, status)
            let hosts = await upstream.hosts; XCTAssertEqual(hosts.count, 1)
        }
    }
    func testOnlyDurableMutationsMayReplay() {
        var request = URLRequest(url: URL(string: "https://api.prettylisavpn.com/auth/verify-otp")!)
        request.httpMethod = "POST"; request.httpBody = Data("{}".utf8)
        XCTAssertFalse(APIFailoverTransport.replayable(request))
        request.url = URL(string: "https://api.prettylisavpn.com/auth/refresh")!
        XCTAssertFalse(APIFailoverTransport.replayable(request))
        request.httpBody = Data(#"{"rotation_id":"718c0460-6418-4e51-9566-dca8f6cc4bbc"}"#.utf8)
        XCTAssertTrue(APIFailoverTransport.replayable(request))
    }
    func testAmbiguousBillingResponseRetainsBodyAndAuthorization() async throws {
        UserDefaults.standard.removeObject(forKey: "PrettyLisaVPN.apiOrigin")
        defer { UserDefaults.standard.removeObject(forKey: "PrettyLisaVPN.apiOrigin") }
        let upstream = EntryTransport(), transport = APIFailoverTransport(upstream: upstream)
        var request = URLRequest(url: URL(string: "https://api.prettylisavpn.com/billing/operations")!)
        request.httpMethod = "POST"
        request.httpBody = Data(#"{"request_id":"718c0460-6418-4e51-9566-dca8f6cc4bbc"}"#.utf8)
        request.setValue("Bearer fixture", forHTTPHeaderField: "Authorization")
        _ = try await transport.send(request)
        let sent = await upstream.requests
        XCTAssertEqual(sent.map { $0.url!.host! }, ["api-a.prettylisavpn.com", "api-b.prettylisavpn.com"])
        for item in sent {
            XCTAssertEqual(item.httpBody, request.httpBody)
            XCTAssertEqual(item.httpMethod, "POST")
            XCTAssertEqual(item.value(forHTTPHeaderField: "Authorization"), "Bearer fixture")
        }
    }
}
