import SwiftUI
import CryptoKit
import PrettyLisaCore

@MainActor final class AppModel: ObservableObject {
    enum Page: String, CaseIterable, Identifiable {
        case home, subscription, devices, messages, support, settings, about
        var id: String { rawValue }
        var key: String { ["home": "home", "subscription": "ui_subscription", "devices": "ui_devices", "messages": "ui_account_messages", "support": "ui_help_and_support", "settings": "settings", "about": "about"][rawValue]! }
        var icon: String { ["home": "shield.lefthalf.filled", "subscription": "creditcard", "devices": "desktopcomputer.and.iphone", "messages": "envelope", "support": "questionmark.bubble", "settings": "gearshape", "about": "info.circle"][rawValue]! }
    }
    @Published var page: Page = .home
    @Published var profile: Profile?
    @Published var countries: Countries?
    @Published var devices: [Device] = []
    @Published var messages: [AccountMessage] = []
    @Published var messageVisit = MessageVisit()
    @Published var messageError = false
    @Published var messageBusy = false
    @Published var messageNow = Date()
    private var messagesLoaded = false
    private var messagesLoading = false
    private var messageEpoch = 0
    private var messageAttempt = Date.distantPast
    var popupMessage: AccountMessage? {
        guard profile != nil, !needsSignIn, !deviceLimited else { return nil }
        return messageVisit.next(messages, now: messageNow)
    }
    @Published var billing: BillingOverview?
    @Published var backendVersion: String?
    @Published var error: String?
    @Published var busy = false
    @Published var otpSent = false
    @Published var needsSignIn = false
    @Published var country = "AUTO"
    @Published var methods = Methods.all
    @Published private(set) var traffic: TrafficSelection = {
        guard let data = UserDefaults.standard.data(forKey: "traffic:v1"),
              let saved = try? JSONDecoder().decode(TrafficSelection.self, from: data),
              (try? saved.policy()) != nil else { return TrafficSelection() }
        return saved
    }()
    @Published var supportReceipt: SupportReceipt?
    @Published var supportFrozen = false
    #if DEBUG && targetEnvironment(simulator)
    let simulator = SimulatorVPNController()
    #endif
    let session: Session
    let vpn: VPNCoordinator
    let vault: KeychainStore
    let websiteOrigin: String
    let platform: String
    let version: String
    let simulation: Bool
    let fixtures: Bool
    private var supportRequest: SupportReport?
    private var supportImages: [SupportImage] = []

    init() throws {
        guard let address = Bundle.main.object(forInfoDictionaryKey: "APIBaseURL") as? String,
              let url = URL(string: address) else { throw ClientError("INVALID_API_URL") }
        websiteOrigin = url.host == "api.test.prettylisavpn.com" ? "https://test.prettylisavpn.com" : "https://prettylisavpn.com"
        let api = try API(base: url)
        #if targetEnvironment(simulator)
        vault = KeychainStore(group: nil)
        #else
        guard let group = Bundle.main.object(forInfoDictionaryKey: "SharedKeychainGroup") as? String,
              !group.contains("$("), !group.isEmpty else { throw ClientError("SIGNING_REQUIRED") }
        vault = KeychainStore(group: group)
        #endif
        #if os(iOS)
        platform = "IOS"
        #else
        platform = "MACOS"
        #endif
        version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.1.0"
        session = Session(api: api, store: vault)
        let driver = NetworkTunnelDriver(store: vault, extensionID: (Bundle.main.bundleIdentifier ?? "") + ".tunnel")
        vpn = VPNCoordinator(session: session, driver: driver) {
            let key = Curve25519.KeyAgreement.PrivateKey()
            return (key.rawRepresentation.base64EncodedString(), key.publicKey.rawRepresentation.base64EncodedString())
        }
        #if DEBUG
        fixtures = ProcessInfo.processInfo.arguments.contains("-ui-fixtures")
        #if targetEnvironment(simulator)
        simulation = ProcessInfo.processInfo.arguments.contains("-simulate-vpn")
        #else
        simulation = false
        #endif
        #else
        fixtures = false; simulation = false
        #endif
        if let saved = UserDefaults.standard.stringArray(forKey: "methods"), !saved.isEmpty, saved.allSatisfy(Methods.all.contains) { methods = saved }
        vpn.onChange = { [weak self] in self?.objectWillChange.send() }
        vpn.onAuthorizationLost = { [weak self] in self?.error = "REAUTH_REQUIRED"; self?.needsSignIn = true }
        #if DEBUG && targetEnvironment(simulator)
        simulator.onChange = { [weak self] in self?.objectWillChange.send() }
        if ProcessInfo.processInfo.arguments.contains("-verify-keychain") {
            try verifySimulatorKeychain(vault)
        }
        #endif
    }
    var controller: any VPNControlling {
        #if DEBUG && targetEnvironment(simulator)
        if simulation { return simulator }
        #endif
        return vpn
    }
    var connection: ConnectionState { controller.state }
    var deviceLimited: Bool { profile?.deviceLimited == true }
    func reconcileIfAllowed() async {
        guard profile != nil, !deviceLimited else { return }
        await vpn.reconcile()
    }
    func perform(_ action: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true; error = nil
        Task {
            defer { busy = false }
            do { try await action() }
            catch { self.handle(error) }
        }
    }
    private func handle(_ failure: Error) {
        let value = failure as? ClientError
        error = value?.code ?? "NETWORK_UNCERTAIN"
        if value?.terminal == true || value?.status == 401 { needsSignIn = true }
    }
    func restore() async {
        #if DEBUG
        if fixtures {
            do {
                profile = try fixture(ProcessInfo.processInfo.arguments.contains("-device-limit-fixture") ? "profile-pending" : "profile", Profile.self)
                countries = try fixture("countries", Countries.self)
                devices = try fixture(deviceLimited ? "devices-pending" : "devices", [Device].self)
                let billingFixture = ProcessInfo.processInfo.arguments.contains("-subscription-canceled-fixture") ? "billing-canceled" : (ProcessInfo.processInfo.arguments.contains("-subscription-paid-fixture") ? "billing-paid" : "billing")
                billing = try fixture(billingFixture, BillingOverview.self)
                if ProcessInfo.processInfo.arguments.contains("-message-fixture") {
                    let inbox = try fixture("messages", Messages.self)
                    try inbox.validate()
                    let mode: MessageDismissalMode = ProcessInfo.processInfo.arguments.contains("-mandatory-message") ? .requireLink : (ProcessInfo.processInfo.arguments.contains("-repeat-message") ? .nextVisit : .once)
                    messages = inbox.messages.filter { $0.dismissal_mode == mode }
                }
            } catch { self.error = "INVALID_FIXTURE" }
            return
        }
        #endif
        do {
            backendVersion = try? WireJSON.decode(BackendVersion.self, from: await session.api.data("version")).application_version
            if try await session.hasCredentials() { try await refresh(); await reconcileIfAllowed() }
            await rememberInitialBillingCountry()
        } catch { handle(error) }
    }
    func requestOTP(_ email: String) {
        perform { try await self.session.requestOTP(email: email.trimmingCharacters(in: .whitespacesAndNewlines)); self.otpSent = true }
    }
    func login(email: String, code: String) {
        perform {
            // Stop the previous identity's tunnel before replacing credentials. A revoked/expired
            // session may prevent remote cleanup, but cannot justify keeping its local tunnel up.
            await self.vpn.disconnect()
            guard self.vpn.localTunnelDown else { throw ClientError("TUNNEL_STOP_FAILED") }
            try await self.session.login(email: email.trimmingCharacters(in: .whitespacesAndNewlines), code: code,
                                         installation: self.vault.installationID(), platform: self.platform, name: "PrettyLisaVPN " + self.platform)
            self.resetAccount()
            self.needsSignIn = false
            try await self.refresh(); await self.reconcileIfAllowed()
        }
    }
    func refresh() async throws {
        if fixtures { return }
        let current = try WireJSON.decode(Profile.self, from: await session.request("me"))
        guard ["FREE", "PREMIUM", "PLATINUM"].contains(current.plan), (0...5).contains(current.active_device_count) else { throw ClientError("INVALID_RESPONSE") }
        profile = current
        if deviceLimited { countries = nil; messages = []; billing = nil; return }
        countries = try WireJSON.decode(Countries.self, from: await session.request("vpn/countries"))
    }
    func loadMessages() async {
        messageNow = Date()
        guard profile != nil, !needsSignIn, !deviceLimited, !fixtures, !messagesLoading,
              !messagesLoaded || popupMessage?.requiresLink == true,
              Date().timeIntervalSince(messageAttempt) >= 10 else { return }
        messagesLoading = true; messageAttempt = Date()
        let epoch = messageEpoch
        defer { if epoch == messageEpoch { messagesLoading = false } }
        var context = [URLQueryItem(name: "platform", value: platform), .init(name: "app_version", value: version),
                       .init(name: "locale", value: Locale.current.identifier.replacingOccurrences(of: "_", with: "-")), .init(name: "schema_version", value: "2")]
        do {
            let data: Data
            do { data = try await session.request("messages", query: context) }
            catch let failure as ClientError where failure.status == 422 {
                context[3] = .init(name: "schema_version", value: "1")
                data = try await session.request("messages", query: context)
            }
            let inbox = try WireJSON.decode(Messages.self, from: data); try inbox.validate()
            guard epoch == messageEpoch, !Task.isCancelled else { return }
            messages = inbox.messages.filter { $0.fresh() }; messagesLoaded = true
        } catch {
            // Optional delivery never breaks profile/login; retain a known mandatory popup on outages.
        }
    }
    func deferMessage(_ message: AccountMessage) {
        guard !deviceLimited, !messageBusy, messageVisit.canClose(message), message.dismissal_mode != .once else { return }
        messageVisit.deferMessage(message); messageError = false
    }
    func closeMessage(_ message: AccountMessage) {
        guard messageVisit.canClose(message) else { return }
        if message.dismissal_mode == .once { acknowledge(message) } else { deferMessage(message) }
    }
    func loadPage() async {
        guard profile != nil, !fixtures else { return }
        if deviceLimited && ![.home, .devices, .settings].contains(page) { page = .home; return }
        do {
            switch page {
            case .devices:
                try await activateDevice()
                devices = try WireJSON.decode([Device].self, from: await session.request("devices"))
            case .subscription:
                let value = try WireJSON.decode(BillingOverview.self, from: await session.request("billing/overview"))
                try value.validate(); billing = value
            case .home: try await refresh(); await reconcileIfAllowed()
            default: break
            }
        } catch { handle(error) }
    }
    private func activateDevice() async throws {
        guard deviceLimited else { return }
        do {
            let device = try WireJSON.decode(Device.self, from: await session.request("devices/activate", method: "POST", body: Data("{}".utf8)))
            guard device.status == "ACTIVE", device.is_current else { throw ClientError("INVALID_RESPONSE") }
        } catch let failure as ClientError where failure.code == "device_limit_reached" { }
        try await refresh()
    }
    private func rememberInitialBillingCountry() async {
        guard !fixtures, !simulation, vpn.localTunnelDown,
              UserDefaults.standard.string(forKey: "billingInitialCountry") == nil else { return }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 5
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        let client = URLSession(configuration: configuration)
        defer { client.invalidateAndCancel() }
        do {
            let (data, response) = try await client.data(from: URL(string: "https://ipwho.is/")!)
            guard vpn.localTunnelDown, (response as? HTTPURLResponse)?.statusCode == 200,
                  data.count <= 16_384,
                  let value = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  value["success"] as? Bool == true,
                  let country = CheckoutContext.validCountry(value["country_code"] as? String),
                  UserDefaults.standard.string(forKey: "billingInitialCountry") == nil else { return }
            UserDefaults.standard.set(country, forKey: "billingInitialCountry")
        } catch { /* Unknown country does not prevent the Russian-language route. */ }
    }
    func openBillingPortal(cancel: Bool = false, _ open: @escaping (URL) -> Void) {
        guard !deviceLimited else { return }
        guard !fixtures else { error = "FIXTURE_NO_PAYMENT"; return }
        perform {
            await self.rememberInitialBillingCountry()
            let chosen = UserDefaults.standard.string(forKey: "language") ?? "system"
            let language = chosen == "system" ? (Locale.preferredLanguages.first ?? "en") : chosen
            let context = CheckoutContext(language: language, initialCountry: UserDefaults.standard.string(forKey: "billingInitialCountry"))
            let portal = try WireJSON.decode(BillingPortal.self, from: await self.session.request("billing/portal", method: "POST", body: WireJSON.encode(context)))
            let validated = try portal.validatedURL(websiteOrigin: self.websiteOrigin)
            guard let destination = URL(string: validated.absoluteString + (cancel ? "&action=cancel" : "")) else { throw ClientError("INVALID_RESPONSE") }
            open(destination)
        }
    }
    struct DeviceReport: Encodable {
        let available: [String]
        let rules: RemoteRules
    }

    func syncPreferences() async {
        guard let owner = profile?.id, !fixtures, !simulation, !deviceLimited, !needsSignIn else { return }
        let local = traffic
        let order = methods
        do {
            let report = DeviceReport(available: Methods.all, rules: RemoteRules(local, methods: order))
            let data = try await session.request("devices/preferences/sync", method: "POST", body: WireJSON.encode(report))
            let snapshot = try WireJSON.decode(RemoteSnapshot.self, from: data)
            guard snapshot.pending == true, let rules = snapshot.rules, connection == .disconnected,
                  rules.methods.allSatisfy(Methods.all.contains), Set(rules.methods).count == rules.methods.count else { return }
            let catalog = try await trafficCatalog()
            let next = try rules.resolve(local, catalog: catalog)
            guard profile?.id == owner, traffic == local, methods == order, connection == .disconnected,
                  !deviceLimited, !Task.isCancelled else { return }
            UserDefaults.standard.set(try JSONEncoder().encode(next), forKey: "traffic:v1")
            traffic = next
            saveMethods(rules.methods.isEmpty ? Methods.all : rules.methods)
        } catch { /* Retry after the next foreground heartbeat. */ }
    }

    func saveMethods(_ selected: [String]) {
        guard !deviceLimited else { return }
        guard !selected.isEmpty, selected.allSatisfy(Methods.all.contains) else { return }
        methods = selected
        UserDefaults.standard.set(methods, forKey: "methods")
    }
    func connect() {
        guard !deviceLimited else { return }
        if simulation {
            controller.connect(country: country, methods: methods)
            return
        }
        guard !fixtures else { error = "FIXTURE_NO_VPN"; return }
        #if targetEnvironment(simulator)
        error = "PHYSICAL_DEVICE_REQUIRED"
        #else
        do { vpn.connect(country: country, methods: methods, routing: try traffic.policy()) }
        catch { self.error = "INVALID_TRAFFIC_RULES" }
        #endif
    }
    func disconnect() async {
        await controller.disconnect()
    }
    func saveTraffic(_ selection: TrafficSelection) {
        perform {
            _ = try selection.policy()
            // Fixture accounts cannot start a real tunnel or authenticate cleanup.
            // Simulator lifecycle tests still exercise their injected controller.
            if !self.fixtures || self.simulation { await self.disconnect() }
            guard self.connection == .disconnected else { throw ClientError("CLEANUP_UNCONFIRMED") }
            let data = try JSONEncoder().encode(selection)
            UserDefaults.standard.set(data, forKey: "traffic:v1")
            self.traffic = selection
        }
    }
    func trafficCatalog() async throws -> [TrafficService] {
        let catalog = try WireJSON.decode(TrafficCatalog.self, from: await session.request("vpn/traffic/services"))
        var selection = TrafficSelection(); selection.include.services = catalog.services
        _ = try selection.policy()
        return catalog.services
    }
    func logout() {
        perform {
            if !self.deviceLimited { await self.disconnect() }
            guard self.connection == .disconnected else { throw ClientError("CLEANUP_UNCONFIRMED") }
            try await self.session.logout(); self.resetAccount()
        }
    }
    func forget() {
        perform {
            // Explicit local reset never claims that server-side logout or quota release succeeded.
            if !self.deviceLimited { await self.disconnect() }
            guard self.vpn.localTunnelDown else { throw ClientError("TUNNEL_STOP_FAILED") }
            try await self.session.forget(); self.resetAccount()
        }
    }
    private func resetAccount() {
        messageEpoch += 1; messageVisit = MessageVisit(); messagesLoaded = false
        messagesLoading = false; messageAttempt = .distantPast; messageError = false; messageBusy = false
        profile = nil; billing = nil; devices = []; messages = []; countries = nil
        supportRequest = nil; supportImages = []; supportReceipt = nil; supportFrozen = false
        otpSent = false; needsSignIn = false; page = .home
    }
    func revoke(_ device: Device) {
        perform {
            if device.is_current && !self.deviceLimited { await self.disconnect(); guard self.connection == .disconnected else { throw ClientError("CLEANUP_UNCONFIRMED") } }
            _ = try await self.session.request("devices/" + device.id.uuidString.lowercased(), method: "DELETE")
            if device.is_current { try await self.session.forget(); self.resetAccount() }
            else { await self.loadPage() }
        }
    }
    private func sendMessageTarget(_ message: AccountMessage, kind: String) async throws {
        guard !fixtures else { return }
        struct Body: Encodable { let revision: Int; let kind: String }
        let data = try await session.request("messages/\(message.id.uuidString.lowercased())/actions", method: "POST", body: WireJSON.encode(Body(revision: message.revision, kind: kind)))
        try WireJSON.decode(MessageTargetReceipt.self, from: data).validate(for: message)
    }
    func messageLinkOpened(_ message: AccountMessage) {
        guard !deviceLimited, message.fresh() else { return }
        messageVisit.linkOpened(message)
        let epoch = messageEpoch
        Task {
            guard epoch == messageEpoch else { return }
            try? await sendMessageTarget(message, kind: "LINK")
        }
    }
    func acknowledge(_ message: AccountMessage, navigate: Bool = false) {
        guard !deviceLimited, message.canAcknowledge, message.fresh(), !messageBusy else { return }
        let epoch = messageEpoch
        messageBusy = true; messageError = false
        Task {
            defer { if epoch == messageEpoch { messageBusy = false } }
            do {
                guard epoch == messageEpoch else { return }
                if navigate { try? await sendMessageTarget(message, kind: "PRIMARY") }
                guard epoch == messageEpoch else { return }
                if !fixtures {
                    let data = try await session.request("messages/\(message.id.uuidString.lowercased())/acknowledgements", method: "POST", body: WireJSON.encode(["revision": message.revision]))
                    try WireJSON.decode(MessageReceipt.self, from: data).validate(for: message)
                }
                guard epoch == messageEpoch, message.fresh() else { return }
                messages.removeAll { $0.key == message.key }
                if navigate { page = ["OPEN_SUBSCRIPTION": Page.subscription, "OPEN_SETTINGS": .settings, "OPEN_ABOUT": .about][message.primary_action?.type ?? ""] ?? page }
            } catch {
                if epoch == messageEpoch { messageError = true }
            }
        }
    }
    func submitSupport(subject: String, description: String, email: String, images: [SupportImage]) {
        guard !deviceLimited else { return }
        guard !fixtures else { error = "FIXTURE_NO_VPN"; return }
        perform {
            if self.supportRequest == nil {
                let report = SupportReport(id: UUID(), subject: subject, description: description, email: email)
                _ = try report.multipart(images: images)
                let saved = SupportJournal(report: report, images: images)
                // Account-scoped journal survives lost responses and restarts; only its key is in Keychain.
                guard let account = self.profile?.id else { throw ClientError("REAUTH_REQUIRED") }
                try SupportJournalStore(vault: self.vault).save(WireJSON.encode(saved), account: account)
                self.supportRequest = report; self.supportImages = images; self.supportFrozen = true
            }
            try await self.sendSavedSupport()
        }
    }
    private var supportKey: String { "support-" + (profile?.id.uuidString ?? "signed-out") }
    private struct SupportJournal: Codable { let report: SupportReport; let images: [SupportImage] }
    func recoverSupport() async {
        guard let account = profile?.id, !fixtures else { return }
        do {
            if let data = try SupportJournalStore(vault: vault).read(account: account) {
                let saved = try WireJSON.decode(SupportJournal.self, from: data)
                supportRequest = saved.report; supportImages = saved.images; supportFrozen = true
            }
            try await supportStatus()
        } catch { self.error = (error as? ClientError)?.code ?? "NETWORK_UNCERTAIN" }
    }
    private func sendSavedSupport() async throws {
        guard let request = supportRequest else { return }
        let body = try request.multipart(images: supportImages)
        let receipt = try WireJSON.decode(SupportReceipt.self, from: await session.request("support/requests", method: "POST", body: body.body, headers: ["Content-Type": body.contentType]))
        try acceptSupport(receipt, expectedID: request.request_id)
    }
    private func acceptSupport(_ receipt: SupportReceipt, expectedID: UUID) throws {
        guard receipt.request_id == expectedID else { throw ClientError("INVALID_RESPONSE") }
        // Retain only the account-scoped identifier after acceptance, not attachments/content.
        try vault.save(WireJSON.encode(receipt), account: supportKey + "-receipt")
        if let account = profile?.id { try SupportJournalStore(vault: vault).remove(account: account) }
        supportReceipt = receipt; supportFrozen = true; supportImages = []; supportRequest = nil
    }
    func supportStatus() async throws {
        if supportReceipt == nil, let data = try vault.data(supportKey + "-receipt") { supportReceipt = try WireJSON.decode(SupportReceipt.self, from: data) }
        guard let id = supportRequest?.request_id ?? supportReceipt?.request_id else { return }
        do {
            let receipt = try WireJSON.decode(SupportReceipt.self, from: await session.request("support/requests/" + id.uuidString.lowercased()))
            try acceptSupport(receipt, expectedID: id)
        } catch let error as ClientError where error.code == "SUPPORT_NOT_FOUND" {
            if supportRequest != nil { try await sendSavedSupport() } else { throw error }
        }
    }
    func newSupport() {
        guard supportReceipt != nil else { return }
        supportRequest = nil; supportImages = []; supportReceipt = nil; supportFrozen = false
        if let account = profile?.id { try? SupportJournalStore(vault: vault).remove(account: account) }
        try? vault.delete(supportKey + "-receipt")
    }
    #if DEBUG
    private func fixture<T: Decodable>(_ name: String, _ type: T.Type) throws -> T {
        guard let url = Bundle.main.url(forResource: name, withExtension: "json", subdirectory: "Fixtures") else { throw ClientError("INVALID_FIXTURE") }
        return try WireJSON.decode(type, from: Data(contentsOf: url))
    }
    #endif
}

func L(_ key: String) -> String {
    let language = UserDefaults.standard.string(forKey: "language") ?? "system"
    let bundle = language == "system" ? Bundle.main : Bundle.main.path(forResource: language, ofType: "lproj").flatMap(Bundle.init(path:)) ?? .main
    return bundle.localizedString(forKey: key, value: nil, table: nil)
}
