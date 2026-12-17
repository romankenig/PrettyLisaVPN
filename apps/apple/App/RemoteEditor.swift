import SwiftUI
import PrettyLisaCore

#if os(iOS)
import Vision
import VisionKit
import AVFoundation

private struct Camera: UIViewControllerRepresentable {
    let finish: (String?) -> Void

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var finish: ((String?) -> Void)?
        init(_ finish: @escaping (String?) -> Void) { self.finish = finish }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let barcode) in items {
                guard let text = barcode.payloadStringValue else { continue }
                scanner.stopScanning()
                finish?(text)
                finish = nil
                return
            }
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(finish) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])])
        scanner.delegate = context.coordinator
        DispatchQueue.main.async {
            do { try scanner.startScanning() } catch { finish(nil) }
        }
        return scanner
    }
    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}
    static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
        controller.stopScanning()
        coordinator.finish = nil
    }
}

struct TVScanner: View {
    @ObservedObject var model: AppModel
    @State private var scanning = false
    @State private var challenge: String?
    @State private var message = ""

    var body: some View {
        Button(L("tv_scan")) {
            Task {
                guard DataScannerViewController.isSupported, await AVCaptureDevice.requestAccess(for: .video),
                      DataScannerViewController.isAvailable else { message = L("tv_problem"); return }
                message = ""
                scanning = true
            }
        }
        .sheet(isPresented: $scanning) {
            Camera { raw in
                scanning = false
                guard let raw, raw.count == 83, raw.hasPrefix("PrettyLisaVPN:tv:1:"),
                      raw.suffix(64).allSatisfy({ "0123456789abcdef".contains($0) }) else {
                    message = L("tv_problem"); return
                }
                challenge = String(raw.suffix(64))
            }
        }
        if let code = challenge {
            Text(L("tv_confirm") + " · " + String(code.prefix(8))).foregroundStyle(.white)
            Button(L("ui_sign_in")) {
                challenge = nil
                Task {
                    do {
                        _ = try await model.session.request("auth/tv/approve", method: "POST",
                            body: WireJSON.encode(["challenge": code]))
                        message = L("tv_done")
                    } catch { message = L("tv_problem") }
                }
            }
            Button(L("ui_cancel")) { challenge = nil }
        }
        if !message.isEmpty { Text(message).foregroundStyle(.white) }
    }
}

#endif

struct RemoteEditor: View {
    @ObservedObject var model: AppModel
    let device: Device
    @Environment(\.dismiss) private var dismiss
    @State private var snapshot: RemoteSnapshot?
    @State private var rules = RemoteRules(TrafficSelection(), methods: [])
    @State private var catalog: [TrafficService] = []
    @State private var error = false
    @State private var busy = false
    private var path: String { "devices/" + device.id.uuidString.lowercased() + "/preferences" }
    private struct Change: Encodable { let revision: Int; let rules: RemoteRules }

    var body: some View {
        NavigationStack {
            Form {
                if error { Text(L("traffic_save_failed")).foregroundStyle(.red) }
                if let snapshot, let methods = snapshot.available {
                    Text(L(snapshot.pending == true ? "remote_wait" : "remote_applied"))
                    Text(L("remote_info")).font(.footnote)
                    Picker(L("traffic_services"), selection: $rules.mode) {
                        ForEach(TrafficMode.allCases, id: \.self) { mode in
                            Text(L(mode == .all ? "traffic_all_short" : mode == .include ? "traffic_include_short" : "traffic_exclude_short")).tag(mode)
                        }
                    }
                    Text(L(rules.mode == .all ? "remote_all" : rules.mode == .include ? "remote_include" : "remote_exclude"))
                    if rules.mode != .all {
                        let ids = rules.mode == .include ? rules.include : rules.exclude
                        let names = catalog.filter { ids.contains($0.id) }.map { $0.name }.joined(separator: ", ")
                        Text(L("remote_selected") + " (" + String(ids.count) + ") · " + (names.isEmpty ? "—" : names))
                    }
                    Toggle(L("automatic_route"), isOn: $rules.automatic)
                    Text(L("remote_direct")).font(.footnote)
                    if rules.mode != .all {
                        Section(L("traffic_services")) {
                            ForEach(catalog) { item in
                                let ids = rules.mode == .include ? rules.include : rules.exclude
                                Toggle(item.name, isOn: choice(item.id, rules.mode == .include ? $rules.include : $rules.exclude))
                                    .disabled(ids.count >= 64 && !ids.contains(item.id))
                            }
                        }
                    }
                    Section(L("connection_methods")) {
                        ForEach(methods, id: \.self) { id in
                            let selected = rules.methods.isEmpty ? methods : rules.methods
                            let prefix = selected.firstIndex(of: id).map { String($0 + 1) + " · " } ?? ""
                            Toggle(prefix + (id == "https_proxy" ? "HTTPS proxy" : Methods.label(id)),
                                   isOn: choice(id, $rules.methods, available: methods))
                                .disabled(selected == [id])
                        }
                    }
                    Button(L("traffic_save")) { Task { await update(save: true) } }
                } else if snapshot != nil { Text(L("remote_none")) }
                Button(L("ui_refresh")) { Task { await update(save: false) } }
            }
            .disabled(busy)
            .navigationTitle(device.device_name)
            .toolbar { Button(L("ui_cancel")) { dismiss() } }
        }
        #if os(macOS)
        .frame(minWidth: 430, minHeight: 420)
        .formStyle(.grouped)
        #endif
        .task { await update(save: false) }
    }

    private func choice(_ id: String, _ binding: Binding<[String]>, available: [String] = []) -> Binding<Bool> {
        Binding(get: { (binding.wrappedValue.isEmpty ? available : binding.wrappedValue).contains(id) }, set: { enabled in
            var values = binding.wrappedValue.isEmpty ? available : binding.wrappedValue
            values.removeAll { $0 == id }
            if enabled { values.append(id) }
            if available.isEmpty || !values.isEmpty { binding.wrappedValue = values }
        })
    }

    private func update(save: Bool) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let data: Data
            if save, let snapshot {
                _ = try rules.resolve(TrafficSelection(), catalog: catalog)
                data = try await model.session.request(path, method: "POST",
                    body: WireJSON.encode(Change(revision: snapshot.revision, rules: rules)))
            } else {
                data = try await model.session.request(path)
            }
            let next = try WireJSON.decode(RemoteSnapshot.self, from: data)
            if !save && next.rules != nil { catalog = try await model.trafficCatalog() }
            snapshot = next
            if let value = next.rules { rules = value }
            error = false
        } catch { self.error = true }
    }
}
