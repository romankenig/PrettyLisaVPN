import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Only fixed production control-plane entries can receive a copied credential.
public actor APIFailoverTransport: HTTPTransport {
    private let upstream: any HTTPTransport
    private let origins = ["https://api-a.prettylisavpn.com", "https://api-b.prettylisavpn.com", "https://api.prettylisavpn.com"]
    private var selected: String
    private var failures: [String: (Int, Date)] = [:]
    private var readyUntil = Date.distantPast
    public init(upstream: any HTTPTransport) {
        self.upstream = upstream
        let saved = UserDefaults.standard.string(forKey: "PrettyLisaVPN.apiOrigin")
        selected = ["https://api-a.prettylisavpn.com", "https://api-b.prettylisavpn.com", "https://api.prettylisavpn.com"].contains(saved ?? "")
            ? saved! : "https://api-a.prettylisavpn.com"
    }
    private func candidates() -> [String] {
        ([selected] + origins.filter { $0 != selected }).filter { (failures[$0]?.1 ?? .distantPast) <= Date() }
    }
    private func failed(_ origin: String) {
        let count = min(5, (failures[origin]?.0 ?? 0) + 1)
        failures[origin] = (count, Date().addingTimeInterval(min(300, 15 * pow(2, Double(count - 1)))))
        if selected == origin { readyUntil = .distantPast }
    }
    private func accepted(_ origin: String) {
        selected = origin; failures[origin] = nil
        readyUntil = Date().addingTimeInterval(30)
        UserDefaults.standard.set(origin, forKey: "PrettyLisaVPN.apiOrigin")
    }
    public static func replayable(_ request: URLRequest) -> Bool {
        if ["GET", "HEAD"].contains(request.httpMethod ?? "GET") { return true }
        guard request.httpMethod == "POST", let path = request.url?.path else { return false }
        if ["/vpn/sessions", "/vpn/wireguard/sessions"].contains(path) {
            return UUID(uuidString: request.value(forHTTPHeaderField: "Idempotency-Key") ?? "") != nil
        }
        guard let data = request.httpBody, let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        if path == "/auth/refresh" { return UUID(uuidString: body["rotation_id"] as? String ?? "") != nil }
        if ["/billing/operations", "/support/requests"].contains(path) {
            return UUID(uuidString: body["request_id"] as? String ?? "") != nil
        }
        return false
    }
    private func choose() async throws {
        if readyUntil > Date() { return }
        for origin in candidates() {
            try Task.checkCancellation()
            var request = URLRequest(url: URL(string: origin + "/ready")!)
            request.timeoutInterval = 2
            do {
                let (data, status) = try await upstream.send(request)
                if [401, 403, 429].contains(status) { throw ClientError("API_ENTRY_REJECTED", status: status) }
                let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                let dependencies = body?["dependencies"] as? [String: Bool]
                if status == 200, body?["status"] as? String == "ready", dependencies?["postgresql"] == true, dependencies?["valkey"] == true {
                    accepted(origin); return
                }
            } catch is CancellationError { throw CancellationError() }
            catch let error as ClientError where error.code == "API_ENTRY_REJECTED" { throw error }
            catch { }
            failed(origin)
        }
        throw ClientError("NETWORK_UNCERTAIN")
    }
    public func send(_ original: URLRequest) async throws -> (Data, Int) {
        guard let url = original.url, url.scheme == "https", url.host == "api.prettylisavpn.com", url.port == nil,
              url.user == nil, url.password == nil else { return try await upstream.send(original) }
        let retry = Self.replayable(original)
        if !retry { try await choose() }
        let entries = retry ? candidates() : [selected]
        var last: (Data, Int)?
        for origin in entries {
            try Task.checkCancellation()
            var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)!
            parts.host = URL(string: origin)!.host
            var request = original; request.url = parts.url; request.timeoutInterval = min(original.timeoutInterval, 12)
            do {
                let result = try await upstream.send(request)
                if ![502, 503, 504].contains(result.1) {
                    if (200...299).contains(result.1) { accepted(origin) }
                    return result
                }
                if let body = try? JSONSerialization.jsonObject(with: result.0) as? [String: Any], body["error"] != nil { return result }
                last = result
            } catch is CancellationError { throw CancellationError() }
            catch let error as ClientError where !["TIMEOUT", "NETWORK_UNCERTAIN"].contains(error.code) { throw error }
            catch { }
            failed(origin)
        }
        if let last { return last }
        throw ClientError("NETWORK_UNCERTAIN")
    }
}
