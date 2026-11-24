import Foundation

public enum TrafficMode: String, Codable, CaseIterable, Sendable { case all, include, exclude }
public struct TrafficService: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let domains: [String]
    public let ipv4_cidrs: [String]?
}
public struct TrafficCatalog: Decodable, Sendable { public let services: [TrafficService] }
public struct TrafficList: Codable, Equatable, Sendable {
    public var services: [TrafficService] = []
    public var masks: [String] = []
    public init() {}
}
public struct RoutingPolicy: Codable, Equatable, Sendable {
    public var mode: TrafficMode = .all
    public var domains: [String] = []
    public var ipv4_cidrs: [String] = []
    public var automatic_route: Bool = true
    public init() {}
}
public struct TrafficSelection: Codable, Equatable, Sendable {
    public var mode: TrafficMode = .all
    public var include = TrafficList()
    public var exclude = TrafficList()
    public var automatic_route: Bool = true
    public init() {}
    public func policy() throws -> RoutingPolicy {
        func checked(_ list: TrafficList) throws -> ([String], [String]) {
            guard list.services.count <= 64, list.masks.count <= 256,
                  Set(list.services.map(\.id)).count == list.services.count else { throw ClientError("INVALID_TRAFFIC_RULES") }
            for service in list.services {
                guard UUID(uuidString: service.id) != nil, (1...80).contains(service.name.count),
                      (1...64).contains(service.domains.count), (service.ipv4_cidrs?.count ?? 0) <= 64
                else { throw ClientError("INVALID_TRAFFIC_RULES") }
            }
            let domains = try Array(Set((list.masks + list.services.flatMap(\.domains)).map(Self.normalizeMask))).sorted()
            let networks = Array(Set(list.services.flatMap { $0.ipv4_cidrs ?? [] })).sorted()
            guard domains.count <= 1024, networks.count <= 256, networks.allSatisfy(Self.validNetwork)
            else { throw ClientError("INVALID_TRAFFIC_RULES") }
            return (domains, networks)
        }
        let included = try checked(include), excluded = try checked(exclude)
        var result = RoutingPolicy()
        result.mode = mode; result.automatic_route = automatic_route
        if mode != .all {
            let chosen = mode == .include ? included : excluded
            result.domains = chosen.0; result.ipv4_cidrs = chosen.1
        }
        return result
    }
    public static func normalizeMask(_ input: String) throws -> String {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let host = raw.hasPrefix("*.") ? String(raw.dropFirst(2)) : raw
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard host.utf8.count <= 253, parts.count >= 2,
              parts.last?.range(of: "[a-z]", options: .regularExpression) != nil,
              parts.allSatisfy({ $0.range(of: "^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$", options: .regularExpression) != nil })
        else { throw ClientError("INVALID_TRAFFIC_RULES") }
        return raw
    }
    private static func validNetwork(_ value: String) -> Bool {
        let parts = value.split(separator: "/")
        guard parts.count == 2, TunnelPayload.isIPv4(String(parts[0])), let bits = Int(parts[1]),
              (8...32).contains(bits), String(bits) == parts[1] else { return false }
        func number(_ ip: Substring) -> UInt64 { ip.split(separator: ".").reduce(0) { $0 * 256 + (UInt64($1) ?? 0) } }
        let first = number(parts[0]), size = UInt64(1) << (32-bits), last = first+size-1
        guard first % size == 0 else { return false }
        for reserved in ["0.0.0.0/8","10.0.0.0/8","100.64.0.0/10","127.0.0.0/8","169.254.0.0/16","172.16.0.0/12","192.0.0.0/24","192.0.2.0/24","192.88.99.0/24","192.168.0.0/16","198.18.0.0/15","198.51.100.0/24","203.0.113.0/24","224.0.0.0/3"] {
            let range = reserved.split(separator: "/"), low = number(range[0])
            let high = low + (UInt64(1) << (32-Int(range[1])!))-1
            if first <= high && last >= low { return false }
        }
        return true
    }
}
