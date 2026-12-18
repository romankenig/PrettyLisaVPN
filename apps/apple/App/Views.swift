import SwiftUI
import UniformTypeIdentifiers
import PrettyLisaCore

struct RootView: View {
    @ObservedObject var model: AppModel
    @Environment(\.scenePhase) private var phase
    @Environment(\.colorScheme) private var colors
    @AppStorage("language") private var language = "system"
    @State private var logout = false
    var body: some View {
        VStack(spacing: 0) {
            #if os(iOS)
            IOSRootView(model: model, onLogout: { logout = true }) { banners }
            #else
            banners
            if model.profile == nil || model.needsSignIn { LoginView(model: model) }
            else {
                NavigationSplitView {
                    List(AppModel.Page.allCases, selection: Binding<AppModel.Page?>(get: { model.page }, set: { model.page = $0 ?? .home })) { page in
                        NavigationLink(value: page) { Label(L(page.key), systemImage: page.icon) }
                            .accessibilityIdentifier("nav-" + page.rawValue)
                            .disabled(model.deviceLimited && ![.home, .settings, .devices].contains(page))
                    }
                    .navigationTitle("PrettyLisaVPN")
                    .safeAreaInset(edge: .bottom) {
                        Button(role: .destructive) { logout = true } label: { Label(L("ui_sign_out"), systemImage: "rectangle.portrait.and.arrow.right") }
                            .padding()
                    }
                    .navigationSplitViewColumnWidth(min: 200, ideal: 230, max: 300)
                } detail: {
                    pageContent.navigationTitle(L(model.page.key))
                        .toolbar { Button { Task { await model.loadPage() } } label: { Label(L("ui_refresh"), systemImage: "arrow.clockwise") }.disabled(model.busy) }
                }
            }
            #endif
        }
        .tint(colors == .dark ? Color(red: 0.675, green: 0.451, blue: 1) : Color(red: 0.373, green: 0.133, blue: 0.851))
        .environment(\.locale, language == "system" ? .current : Locale(identifier: language))
        .task { await model.restore() }
        .task(id: model.page) { await model.loadPage() }
        .task(id: model.profile?.id) { await model.loadMessages() }
        .task(id: model.deviceLimited) { await model.loadMessages() }
        .task(id: phase) {
            guard phase == .active else { return }
            if model.profile != nil { await model.loadPage() }
            await model.loadMessages()
            while !Task.isCancelled {
                await model.syncPreferences()
                do { try await Task.sleep(nanoseconds: 20_000_000_000) } catch { return }
                await model.loadMessages()
                if model.profile != nil && !model.fixtures && !model.simulation { await model.reconcileIfAllowed() }
            }
        }
        .sheet(item: Binding(get: { model.popupMessage }, set: { _ in })) { message in
            AccountMessagePopup(model: model, message: message)
                .id(message.key)
                .interactiveDismissDisabled(true)
        }
        .confirmationDialog(L("ui_sign_out_54"), isPresented: $logout, titleVisibility: .visible) {
            Button(L("ui_sign_out"), role: .destructive) { model.logout() }
        } message: { Text(L("ui_end_this_server_session_on_this_device_if_the_network_is_unavaila")) }
    }
    var banners: some View {
        VStack(spacing: 0) {
            if model.simulation { Text(L("apple_simulation")).font(.callout.bold()).frame(maxWidth: .infinity).padding(10).background(Color(red: 0.843, green: 0.678, blue: 0.051), ignoresSafeAreaEdges: []).foregroundStyle(.black).accessibilityIdentifier("simulation-banner") }
            if model.fixtures { Text(L("test_data_notice")).font(.callout.bold()).frame(maxWidth: .infinity).padding(8).background(Color(red: 0.894, green: 0.894, blue: 0.894), ignoresSafeAreaEdges: []).foregroundStyle(.black) }
            if let error = model.error { ErrorBanner(code: error) { model.error = nil } }
            if model.busy { ProgressView().frame(maxWidth: .infinity).padding(6).accessibilityLabel(L("processing")) }
        }
    }
    @ViewBuilder var pageContent: some View {
        if model.deviceLimited { DeviceLimitView(model: model) }
        else {
        switch model.page {
        case .home: HomeView(model: model)
        case .devices: DevicesView(model: model)
        case .subscription: SubscriptionView(model: model)
        case .messages: MessagesView(model: model)
        case .support: SupportView(model: model)
        case .settings: SettingsView(model: model)
        case .about: AboutView(model: model)
        }
        }
    }
}

struct Logo: View {
    var body: some View {
        Image("Logo").resizable().renderingMode(.template).scaledToFit()
            .frame(maxWidth: 300, maxHeight: 150).accessibilityLabel("PrettyLisaVPN")
    }
}

struct LoginView: View {
    @ObservedObject var model: AppModel
    @State private var email = ""
    @State private var code = ""
    @State private var forget = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Logo().frame(maxWidth: .infinity)
                Text(L("ui_sign_in_by_email")).font(.largeTitle.bold())
                Text(L(model.otpSent ? "ui_enter_the_code" : "ui_we_will_email_you_a_one_time_sign_in_code")).foregroundStyle(.secondary)
                TextField(L("ui_email"), text: $email).textFieldStyle(.roundedBorder).accessibilityIdentifier("email")
                    #if os(iOS)
                    .keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                    #endif
                if model.otpSent {
                    TextField(L("ui_6_digit_code"), text: $code).textFieldStyle(.roundedBorder).accessibilityIdentifier("otp")
                        #if os(iOS)
                        .keyboardType(.numberPad).textContentType(.oneTimeCode)
                        #endif
                    Button(L("ui_sign_in")) { model.login(email: email, code: code) }
                        .buttonStyle(.borderedProminent).disabled(model.busy || code.count != 6).keyboardShortcut(.defaultAction)
                    Button(L("ui_change_email")) { model.otpSent = false; code = "" }
                } else {
                    Button(L("ui_continue")) { model.requestOTP(email) }.buttonStyle(.borderedProminent)
                        .disabled(model.busy || !email.contains("@") || email.count > 254).keyboardShortcut(.defaultAction)
                }
                if model.error != nil {
                    Button(L("ui_sign_in_again")) { forget = true }
                }
                if model.vpn.state != .disconnected {
                    Button(L("vpn_disconnect")) { Task { await model.disconnect() } }
                }
                Text("PrettyLisaVPN").font(.caption).foregroundStyle(.secondary)
            }.padding(28).frame(maxWidth: 480)
        }
        .confirmationDialog(L("ui_remove_local_session"), isPresented: $forget, titleVisibility: .visible) {
            Button(L("ui_remove_and_sign_in"), role: .destructive) { model.forget() }
        } message: { Text(L("ui_this_removes_local_credentials_and_opens_sign_in_it_does_not_conf")) }
    }
}

struct HomeView: View {
    @ObservedObject var model: AppModel
    @Environment(\.locale) private var locale
    var stateKey: String {
        switch model.connection {
        case .disconnected: return "ui_not_connected"
        case .connecting: return "vpn_connecting"
        case .verifying: return "apple_verifying"
        case .connected: return model.simulation ? "ui_simulated_connection" : "vpn_connected"
        case .reconnecting: return "apple_reconnecting"
        case .disconnecting: return "vpn_disconnecting"
        case .failed: return "vpn_failed"
        }
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Logo().frame(maxWidth: .infinity)
                GroupBox {
                    VStack(spacing: 16) {
                        Image(systemName: model.connection.protected && !model.simulation ? "checkmark.shield.fill" : "shield.slash")
                            .font(.system(size: 52)).foregroundStyle(model.connection.protected && !model.simulation ? Color.teal : Color.secondary)
                        Text(L(stateKey)).font(.title2.bold()).accessibilityIdentifier("vpn-status")
                        if case .connecting(let method) = model.connection { Text(Methods.label(method)).font(.callout).foregroundStyle(.secondary) }
                        if case .connected(let method) = model.connection { Text(Methods.label(method)).font(.callout).foregroundStyle(.secondary) }
                        if case .failed(let code) = model.connection { Text(errorText(code)).foregroundStyle(.red).font(.callout) }
                        if let ip = model.vpn.verifiedIP, !model.simulation { Text(ip).font(.body.monospaced()).textSelection(.enabled) }
                        HStack {
                            Button(L("dash_connect")) { model.connect() }.buttonStyle(.borderedProminent)
                                .disabled(model.busy || model.vpn.busy || model.connection.protected || model.countries == nil)
                                .accessibilityIdentifier("connect")
                            Button(L("vpn_disconnect")) { Task { await model.disconnect() } }.buttonStyle(.bordered)
                                .disabled(model.connection == .disconnected)
                                .accessibilityIdentifier("disconnect")
                        }.controlSize(.large)
                    }.padding().frame(maxWidth: .infinity)
                }
                GroupBox(L("dash_where")) {
                    Picker(L("dash_where"), selection: $model.country) {
                        Text(L("ui_autopilot")).tag("AUTO")
                        ForEach(model.countries?.countries ?? []) { country in
                            Text((locale.localizedString(forRegionCode: country.country_code) ?? country.country_code) + " · \(country.quality)%")
                                .tag(country.country_code).disabled(!country.available)
                        }
                    }.disabled(model.connection != .disconnected && !isFailed).padding(8)
                    if model.countries?.autopilot.available == false { Text(L("dash_no_countries")).foregroundStyle(.secondary) }
                }
                GroupBox(L("ui_what_to_protect")) { TrafficRoutingView(model: model).padding(8) }
                GroupBox(L("dash_account")) {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(model.profile?.email ?? "").textSelection(.enabled)
                        LabeledContent(L("dash_plan"), value: model.profile?.plan ?? L("unavailable"))
                        if model.profile?.plan == "FREE" {
                            Button(L("upgrade_plan")) { model.page = .subscription }.accessibilityIdentifier("home-upgrade")
                        }
                        LabeledContent(L("dash_devices"), value: "\(model.profile?.active_device_count ?? 0) / 5")
                        if let quota = model.profile?.entitlements, let seconds = quota.remaining {
                            LabeledContent(L("free_time_remaining"), value: "\(max(0, seconds) / 60):" + String(format: "%02d", max(0, seconds) % 60))
                            if let reset = quota.free_quota_resets_at { Text(formatDate(reset)).font(.caption).foregroundStyle(.secondary) }
                        }
                    }.padding(8)
                }
                if !model.messages.isEmpty { Button(L("ui_account_messages") + " (\(model.messages.count))") { model.page = .messages } }
                Text(L("apple_full_tunnel")).font(.footnote).foregroundStyle(.secondary)
            }.padding().frame(maxWidth: 760).frame(maxWidth: .infinity)
        }
    }
    var isFailed: Bool { if case .failed = model.connection { return true }; return false }
}

struct DevicesView: View {
    @State private var editing: Device?
    @ObservedObject var model: AppModel
    @State private var revoke: Device?
    var body: some View {
        List {
            if model.devices.isEmpty { Text(L("ui_no_devices_to_display")).foregroundStyle(.secondary) }
            ForEach(model.devices) { device in
                VStack(alignment: .leading, spacing: 8) {
                    let canEdit = device.status == "ACTIVE" && !model.deviceLimited && !model.fixtures
                    let details = VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Label(device.device_name, systemImage: device.platform == "IOS" ? "iphone" : "desktopcomputer").font(.headline)
                            Spacer()
                            if canEdit {
                                Label(L("ui_settings"), systemImage: "chevron.right")
                            }
                        }
                        if device.is_current { Text(L("ui_current_device")).foregroundStyle(.secondary) }
                        Text(device.id.uuidString).font(.caption.monospaced()).textSelection(.enabled)
                        LabeledContent(L("dash_added"), value: formatDate(device.created_at))
                        LabeledContent(L("dash_last_login"), value: device.last_login_at.map(formatDate) ?? L("unavailable"))
                        if device.status == "PENDING" { Text(L("device_pending")).foregroundStyle(.secondary) }
                    }.contentShape(Rectangle())
                    if canEdit {
                        Button { editing = device } label: { details }.buttonStyle(.plain)
                    } else {
                        details
                    }
                    if device.status == "ACTIVE" || device.status == "PENDING" { Button(L("dash_end_session"), role: .destructive) { revoke = device }.buttonStyle(.borderless).disabled(model.busy || model.fixtures) }
                    else { Text(device.status).foregroundStyle(.secondary) }
                }.padding(.vertical, 8)
            }
        }
        .sheet(item: $editing) { device in RemoteEditor(model: model, device: device) }
        .confirmationDialog(L("dash_end_session"), isPresented: Binding(get: { revoke != nil }, set: { if !$0 { revoke = nil } }), titleVisibility: .visible) {
            if let device = revoke { Button(L("ui_confirm"), role: .destructive) { model.revoke(device) } }
        } message: { Text(L("ui_this_device_will_lose_account_access_revoking_this_device_ends_it")) }
    }
}

private struct PackagePicker: View {
    let cards: [NativeCard]
    let context: CheckoutContext
    let renew: Bool
    let paymentDisabled: Bool
    let pay: (String) -> Void
    @State private var choice: String?
    @State private var dollars = false
    private let mint = Color(red: 81/255.0, green: 214/255.0, blue: 202/255.0)
    private var preview: Bool {
        context.currency == "USD" ? cards.first?.currency == "RUB" : dollars && cards.allSatisfy { $0.usd_preview != nil }
    }
    private func amount(_ value: Int64, monthly: Bool = false) -> String {
        let usd = preview || context.currency == "USD"
        let digits = usd ? (monthly ? 1 : 2) : (value % 100 == 0 ? 0 : 2)
        let locale = Locale(identifier: context.language)
        let formatted = (Decimal(value) / 100).formatted(.number.locale(locale).precision(.fractionLength(digits)))
        if usd && context.language == "en" { return "$" + formatted }
        return formatted + (usd ? " $" : " ₽")
    }
    var body: some View {
        let selected = cards.first { $0.id == choice } ?? cards.first { $0.recommended } ?? cards.first
        VStack(spacing: 10) {
            if context.currency == "RUB", cards.allSatisfy({ $0.usd_preview != nil }) {
                Picker("RUB / USD", selection: $dollars) {
                    Text(verbatim: "RUB").tag(false)
                    Text(verbatim: "USD").tag(true)
                }.labelsHidden().pickerStyle(.segmented).frame(maxWidth: 150).frame(maxWidth: .infinity, alignment: .trailing)
            }
            ForEach(cards) { card in
                Button { choice = card.id } label: {
                    row(card, selected: selected?.id == card.id)
                }.buttonStyle(.plain)
                 .accessibilityAddTraits(selected?.id == card.id ? .isSelected : [])
            }
            if preview {
                Text(L("detail_11")).font(.footnote)
            } else if let selected {
                Button { pay(selected.id) } label: {
                    Text(L(renew ? "subscription_renew" : "subscription_buy") + " · " + amount(selected.amount_minor))
                        .bold().frame(maxWidth: .infinity).padding(.vertical, 14)
                        .background(mint, in: RoundedRectangle(cornerRadius: 14)).foregroundStyle(.black)
                }.buttonStyle(.plain).disabled(paymentDisabled).accessibilityIdentifier("package-pay")
            }
        }
    }

    private func row(_ card: NativeCard, selected: Bool) -> some View {
        let original = preview ? card.usd_preview?.original_amount_minor : card.original_amount_minor
        let monthly = preview ? card.usd_preview?.monthly_minor : card.monthly_minor
        let shape = RoundedRectangle(cornerRadius: 16)
        return HStack(spacing: 10) {
            Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                .foregroundStyle(selected ? mint : Color.white.opacity(0.7))
            VStack(alignment: .leading, spacing: 5) {
                Text(verbatim: card.titles[context.language] ?? card.titles["en"] ?? "").font(.headline)
                HStack(spacing: 6) {
                    if let original { Text(amount(original)).strikethrough().opacity(0.72) }
                    Text(amount(preview ? (card.usd_preview?.amount_minor ?? 0) : card.amount_minor))
                }.font(.subheadline).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 0)
            if let monthly {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(amount(monthly, monthly: true)).font(.title3.bold()).foregroundStyle(mint)
                    Text(L("package_monthly")).font(.caption)
                }
            }
        }.padding(12).foregroundStyle(.white)
         .background(Color(red: 0.19, green: 0.03, blue: selected ? 0.36 : 0.52), in: shape)
         .overlay(shape.stroke(selected ? mint : .clear, lineWidth: 2))
         .contentShape(shape)
    }
}

struct SubscriptionView: View {
    @Environment(\.openURL) private var openURL
    @ObservedObject var model: AppModel
    var body: some View {
        Form {
            if let billing = model.billing {
                let context = CheckoutContext.current
                let available = billing.cards ?? []
                let local = available.filter { $0.currency == context.currency }
                let cards = (local.isEmpty && context.currency == "USD"
                    ? available.filter { $0.usd_preview != nil } : local).sorted { ($0.term ?? 0) > ($1.term ?? 0) }
                Section(L("ui_subscription")) {
                    if !cards.isEmpty {
                        PackagePicker(cards: cards, context: context, renew: billing.plan == "PREMIUM", paymentDisabled: model.fixtures) { id in
                            model.openBillingPortal(card: id) { url in openURL(url) }
                        }
                        .disabled(model.busy)
                    }
                    if cards.isEmpty {
                        Button(L(billing.plan == "PREMIUM" && billing.new_contract_required != true ? "subscription_renew" : "subscription_buy")) { model.openBillingPortal { url in openURL(url) } }
                            .disabled(model.busy || model.fixtures || billing.pending_operation_id != nil)
                    }
                    LabeledContent(L("dash_plan"), value: billing.plan).font(.subheadline)
                    if let paidUntil = billing.paid_until {
                        LabeledContent(L("apple_paid_until"), value: formatDate(paidUntil))
                        if let date = WireJSON.date(paidUntil) {
                            TimelineView(.periodic(from: .now, by: 60)) { context in
                                LabeledContent(L("subscription_days_left_label"), value: String(max(0, Int(ceil(date.timeIntervalSince(context.date) / 86400)))))
                            }
                        }
                    }
                    if billing.new_contract_required != true, let price = billing.current_price {
                        LabeledContent(L("apple_contract_price"), value: money(price.amount_minor, price.currency ?? ""))
                    } else if cards.isEmpty {
                        ForEach(billing.offers) { offer in
                            let currency = CheckoutContext.current.currency
                            if let price = offer.prices[currency] { LabeledContent(currency, value: money(price.amount_minor, currency)) }
                        }
                    }
                    if let next = billing.next_charge_at, let price = billing.next_charge_price {
                        LabeledContent(L("billing_next_payment"), value: formatDate(next) + " · " + money(price.amount_minor, price.currency ?? ""))
                    }
                    if let summary = billing.payment_method?.summary { Label(billing.payment_method?.kind == "SBP" ? L("billing_sbp_account") : summary, systemImage: "creditcard") }
                    if billing.provider_mode == "LIVE", billing.payment_operations_available == true, billing.actions.contains("CANCEL") {
                        Button(L("subscription_cancel"), role: .destructive) { model.openBillingPortal(cancel: true) { url in openURL(url) } }
                            .font(.subheadline)
                            .tint(Color(red: 170/255.0, green: 43/255.0, blue: 40/255.0))
                            .disabled(model.busy || model.fixtures || billing.pending_operation_id != nil)
                    }
                    if billing.pending_operation_id != nil {
                        Button(L("billing_portal")) { model.openBillingPortal { url in openURL(url) } }.disabled(model.busy || model.fixtures)
                    }
                }
            } else {
                Section("Premium") {
                    Text(L("billing_reference_month"))
                    Button(L("subscription_buy")) { model.openBillingPortal { url in openURL(url) } }.disabled(model.busy || model.fixtures)
                    Text(L("billing_reference_prices")).font(.footnote).foregroundStyle(.secondary)
                }.accessibilityIdentifier("billing-reference-prices")
            }
        }.formStyle(.grouped)
    }
}

struct MessagesView: View {
    @ObservedObject var model: AppModel
    var body: some View {
        List {
            if model.messages.isEmpty { Text(L("apple_no_messages")).foregroundStyle(.secondary) }
            ForEach(model.messages) { message in
                VStack(alignment: .leading, spacing: 14) {
                    Text(message.title).font(.headline)
                    Text(message.body).textSelection(.enabled)
                    if message.canAcknowledge {
                        if let action = message.primary_action { Button(action.label) { model.acknowledge(message, navigate: true) } }
                        Button(message.dismiss_label) { model.acknowledge(message) }
                    }
                }.padding(.vertical, 12).disabled(model.busy)
            }
        }
    }
}

struct SupportView: View {
    @ObservedObject var model: AppModel
    @State private var subject = ""
    @State private var description = ""
    @State private var email = ""
    @State private var images: [SupportImage] = []
    @State private var importing = false
    var body: some View {
        Form {
            Section {
                Text(L("ui_send_a_message_to_prettylisavpn_support_only_your_text_reply_addr"))
                TextField(L("subject"), text: $subject)
                TextField(L("reply_email"), text: $email)
                TextEditor(text: $description).frame(minHeight: 150).accessibilityLabel(L("description"))
                Text("\(description.count) / 4000").font(.caption).foregroundStyle(.secondary)
                Button(L("ui_attach_screenshots")) { importing = true }.disabled(images.count >= 3)
                ForEach(images.indices, id: \.self) { index in
                    HStack { Text("\(index + 1) · \(images[index].data.count / 1024) KB"); Spacer(); Button(L("dash_remove_image"), role: .destructive) { images.remove(at: index) } }
                }
                Button(L("ui_send_to_support")) { model.submitSupport(subject: subject, description: description, email: email, images: images) }
                    .disabled(subject.trimmingCharacters(in: .whitespaces).isEmpty || subject.count > 120 || description.isEmpty || description.count > 4000 || !email.contains("@"))
            }.disabled(model.busy || model.supportFrozen)
            if model.supportFrozen {
                Section {
                    if let receipt = model.supportReceipt {
                        Text(receipt.status).font(.headline)
                        Text(receipt.request_id.uuidString).font(.caption.monospaced()).textSelection(.enabled)
                        Text(L("ui_a_delivery_is_not_confirmed_until_the_server_reports_sent")).foregroundStyle(.secondary)
                        Button(L("ui_new_request")) { model.newSupport(); subject = ""; description = ""; images = [] }
                    } else { Text(L("ui_not_yet_confirmed")) }
                    Button(L("ui_check_status")) { model.perform { try await model.supportStatus() } }.disabled(model.busy)
                }
            }
        }.formStyle(.grouped)
        .task { email = model.profile?.email ?? ""; await model.recoverSupport() }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.png, .jpeg, .webP], allowsMultipleSelection: true) { result in
            do {
                let urls = try result.get()
                guard urls.count + images.count <= 3 else { throw ClientError("ATTACHMENT_REJECTED") }
                var loaded: [SupportImage] = []
                for url in urls {
                    let access = url.startAccessingSecurityScopedResource()
                    defer { if access { url.stopAccessingSecurityScopedResource() } }
                    let info = try url.resourceValues(forKeys: [.fileSizeKey, .contentTypeKey])
                    guard (info.fileSize ?? Int.max) <= 5 * 1024 * 1024,
                          let type = info.contentType?.preferredMIMEType else { throw ClientError("ATTACHMENT_REJECTED") }
                    loaded.append(SupportImage(data: try Data(contentsOf: url), type: type))
                }
                guard (images + loaded).reduce(0, { $0 + $1.data.count }) <= 10 * 1024 * 1024 else { throw ClientError("ATTACHMENT_REJECTED") }
                images += loaded
            } catch { model.error = "ATTACHMENT_REJECTED" }
        }
    }
}

struct SettingsView: View {
    @ObservedObject var model: AppModel
    @AppStorage("theme") private var theme = "system"
    @AppStorage("language") private var language = "system"
    var body: some View {
        Form {
            Section(L("apple_appearance")) {
                #if os(macOS)
                Picker(L("apple_theme"), selection: $theme) {
                    Text(L("apple_system")).tag("system"); Text(L("apple_light")).tag("light"); Text(L("apple_dark")).tag("dark")
                }
                #endif
                Picker(L("apple_language"), selection: $language) {
                    Text(L("apple_system")).tag("system")
                    Text("English").tag("en"); Text("Русский").tag("ru"); Text("Deutsch").tag("de")
                    Text("Español").tag("es"); Text("Français").tag("fr"); Text("简体中文").tag("zh-Hans")
                }
            }
            Section(L("advanced_settings")) {
                AutomaticRouteSettingView(model: model)
            }
            Section(L("apple_methods")) {
                HStack {
                    Text(L("apple_methods_detail")).font(.footnote).foregroundStyle(.secondary)
                    Spacer(minLength: 8)
                    Button {
                        model.saveMethods(Methods.randomSelection(current: model.methods))
                    } label: {
                        Image(systemName: "arrow.clockwise").frame(width: 44, height: 44)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(L("randomize_methods"))
                    .accessibilityIdentifier("randomize-methods")
                    .help(L("randomize_methods"))
                }
                ForEach(model.methods + Methods.all.filter { !model.methods.contains($0) }, id: \.self) { method in
                    Toggle(Methods.label(method), isOn: Binding(get: { model.methods.contains(method) }, set: { enabled in
                        var selected = model.methods
                        if enabled { selected.append(method) } else if selected.count > 1 { selected.removeAll { $0 == method } }
                        model.saveMethods(selected)
                    })).accessibilityIdentifier("method-" + method)
                }
            }.disabled(model.connection != .disconnected)
            #if DEBUG && targetEnvironment(simulator)
            if model.simulation {
                Section(L("apple_simulation")) {
                    Button("Disconnected") { model.simulator.select(.disconnected) }
                    Button("Connecting") { model.simulator.select(.connecting("WireGuard")) }
                    Button("Connected (simulation)") { model.simulator.select(.connected("WireGuard")) }
                    Button("Disconnecting") { model.simulator.select(.disconnecting) }
                    Button("Error") { model.simulator.select(.failed("SIMULATED_ERROR")) }
                    Button("Reconnecting") { model.simulator.select(.reconnecting) }
                }
            }
            #endif
        }.formStyle(.grouped)
    }
}

struct AboutView: View {
    @ObservedObject var model: AppModel
    var body: some View {
        Form {
            Section { Logo(); Text("PrettyLisaVPN").font(.title.bold()); Text(model.version); LabeledContent("Backend", value: model.backendVersion ?? L("unavailable")) }
            Section("FAQ") {
                ForEach(faqEntries) { entry in
                    DisclosureGroup(L("faq_\(entry.id)_q")) {
                        FAQAnswer(entry: entry) { model.page = .support }
                    }
                }
            }
            Section {
                Link("prettylisavpn.com", destination: URL(string: "https://prettylisavpn.com")!)
                Button(L("about_contact_support")) { model.page = .support }
                Text(L("apple_licenses")).font(.footnote)
            }
        }.formStyle(.grouped)
    }
}

struct ErrorBanner: View {
    let code: String
    let dismiss: () -> Void
    var body: some View {
        HStack(alignment: .top) {
            Image(systemName: "exclamationmark.triangle")
            VStack(alignment: .leading) { Text(errorText(code)); Text(code).font(.caption.monospaced()) }
            Spacer()
            Button(action: dismiss) { Image(systemName: "xmark") }.accessibilityLabel(L("ui_close"))
        }.padding().background(Color.red.opacity(0.14), ignoresSafeAreaEdges: []).accessibilityElement(children: .contain)
    }
}
func errorText(_ code: String) -> String {
    let key = ["otp_invalid_or_expired": "error_1", "otp_rate_limited": "error_2", "device_limit_reached": "error_3",
               "device_revoked": "error_4", "user_blocked": "error_5", "REAUTH_REQUIRED": "error_6", "invalid_session": "error_6",
               "SECURE_STORAGE_UNAVAILABLE": "error_7", "ROTATION_UNCERTAIN": "error_8", "NETWORK_UNCERTAIN": "error_0", "TIMEOUT": "error_0",
               "PHYSICAL_DEVICE_REQUIRED": "apple_physical_required", "CLEANUP_UNCONFIRMED": "vpn_cleanup", "LOCAL_TEARDOWN_UNCONFIRMED": "vpn_cleanup",
               "ATTACHMENT_REJECTED": "error_14", "INVALID_REQUEST": "error_15", "INTERNET_UNVERIFIED": "vpn_failed"][code] ?? "error_9"
    return L(key)
}
func formatDate(_ value: String) -> String { WireJSON.date(value)?.formatted(date: .abbreviated, time: .shortened) ?? L("unavailable") }
func money(_ minor: Int64, _ currency: String) -> String { (Decimal(minor) / 100).formatted(.currency(code: currency)) }
