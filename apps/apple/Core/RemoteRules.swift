import Foundation

public struct RemoteRules: Codable, Equatable, Sendable {
    public var mode: TrafficMode
    public var include: [String]
    public var exclude: [String]
    public var automatic: Bool
    public var methods: [String]

    public init(_ traffic: TrafficSelection, methods: [String]) {
        mode = traffic.mode
        include = traffic.include.services.map(\.id)
        exclude = traffic.exclude.services.map(\.id)
        automatic = traffic.automatic_route
        self.methods = methods
    }

    public func resolve(_ local: TrafficSelection, catalog: [TrafficService]) throws -> TrafficSelection {
        func service(_ id: String) throws -> TrafficService {
            guard let item = catalog.first(where: { $0.id == id }) else { throw ClientError("INVALID_TRAFFIC_RULES") }
            return item
        }
        var result = local
        result.mode = mode
        result.include.services = try include.map(service)
        result.exclude.services = try exclude.map(service)
        result.automatic_route = automatic
        _ = try result.policy()
        return result
    }
}

public struct RemoteSnapshot: Decodable, Sendable {
    public let revision: Int
    public let available: [String]?
    public let pending: Bool?
    public let rules: RemoteRules?
}
