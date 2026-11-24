import SwiftUI
import PrettyLisaCore

struct TrafficRoutingView: View {
    @ObservedObject var model: AppModel
    @State private var editing = false
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker(L("ui_what_to_protect"), selection: Binding(get: { model.traffic.mode }, set: { mode in
                var next = model.traffic; next.mode = mode; model.saveTraffic(next)
            })) {
                Text(L("traffic_all_short")).tag(TrafficMode.all)
                Text(L("traffic_include_short")).tag(TrafficMode.include)
                Text(L("traffic_exclude_short")).tag(TrafficMode.exclude)
            }.accessibilityIdentifier("traffic-mode")
            if model.traffic.mode != .all {
                Button(L("traffic_services")) { editing = true }.accessibilityIdentifier("traffic-services")
                let list = model.traffic.mode == .include ? model.traffic.include : model.traffic.exclude
                Text((list.services.map(\.name) + list.masks).joined(separator: ", ")).font(.caption)
            }
        }.disabled(model.busy || model.deviceLimited)
            .sheet(isPresented: $editing) { TrafficEditor(model: model, draft: model.traffic) }
    }
}

struct AutomaticRouteSettingView: View {
    @ObservedObject var model: AppModel
    var body: some View {
        Toggle(L("automatic_route"), isOn: Binding(get: { model.traffic.automatic_route }, set: { enabled in
            var next = model.traffic; next.automatic_route = enabled; model.saveTraffic(next)
        })).accessibilityIdentifier("automatic-route").disabled(model.busy || model.deviceLimited)
        Text(L("automatic_route_description")).font(.caption).foregroundStyle(.secondary)
    }
}

private struct TrafficEditor: View {
    @ObservedObject var model: AppModel
    @State var draft: TrafficSelection
    @State private var catalog: [TrafficService] = []
    @State private var input = ""
    @State private var invalid = false
    @State private var loading = true
    @State private var failed = false
    @Environment(\.dismiss) private var dismiss
    private var list: TrafficList { draft.mode == .exclude ? draft.exclude : draft.include }
    private func update(_ list: TrafficList) {
        if draft.mode == .exclude { draft.exclude = list } else { draft.include = list }
    }
    private func load() async {
        loading = true; failed = false
        do {
            catalog = try await model.trafficCatalog()
            var next = list
            next.services = next.services.map { old in catalog.first { $0.id == old.id } ?? old }
            update(next)
        } catch { failed = true }
        loading = false
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(L("traffic_services")).font(.title2.bold())
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if loading { ProgressView() }
                    if failed { Button(L("ui_retry")) { Task { await load() } } }
                    ForEach(catalog + list.services.filter { saved in !catalog.contains { $0.id == saved.id } }) { service in
                        Toggle(service.name, isOn: Binding(get: { list.services.contains { $0.id == service.id } }, set: { enabled in
                            var next = list; next.services.removeAll { $0.id == service.id }
                            if enabled { next.services.append(service) }; update(next)
                        }))
                    }
                    ForEach(list.masks, id: \.self) { mask in
                        HStack { Text(mask); Spacer(); Button(L("traffic_remove")) { var next = list; next.masks.removeAll { $0 == mask }; update(next) } }
                    }
                    TextField("example.com / *.example.com", text: $input).textFieldStyle(.roundedBorder)
                    Button(L("traffic_add")) {
                        do {
                            let mask = try TrafficSelection.normalizeMask(input)
                            var next = list; if !next.masks.contains(mask) { next.masks.append(mask) }
                            update(next); _ = try draft.policy(); input = ""; invalid = false
                        } catch { invalid = true }
                    }
                    if invalid { Text(L("traffic_mask_invalid")).foregroundStyle(.red) }
                }
            }
            HStack {
                Button(L("ui_close")) { dismiss() }
                Spacer()
                Button(L("traffic_save")) {
                    do { _ = try draft.policy(); model.saveTraffic(draft); dismiss() }
                    catch { invalid = true }
                }.buttonStyle(.borderedProminent)
            }
        }.padding(24).frame(minWidth: 300, minHeight: 400).task { await load() }
    }
}
