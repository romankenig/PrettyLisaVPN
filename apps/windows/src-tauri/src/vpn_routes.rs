//! Read-only conflict detection without PowerShell/CIM startup on every connect.
use std::{collections::HashMap, ptr};
use windows_sys::Win32::{
    NetworkManagement::{
        IpHelper::{
            FreeMibTable, GetIfEntry2Ex, GetIpForwardTable2, MibIfEntryNormalWithoutStatistics,
            MIB_IF_ROW2, MIB_IPFORWARD_ROW2, MIB_IPFORWARD_TABLE2,
        },
        Ndis::IfOperStatusUp,
    },
    Networking::WinSock::AF_INET,
};

#[derive(Default)]
pub(super) struct Policy {
    pub conflict: bool,
    pub kaspersky_active: bool,
}

impl Policy {
    fn observe(&mut self, prefix: u8, description: &str, up: bool) {
        if prefix > 1 {
            return;
        }
        let description = description.to_lowercase();
        self.conflict |= prefix == 1
            || ["wireguard", "wintun", "tap", "vpn", "kaspersky"]
                .iter()
                .any(|word| description.contains(word));
        self.kaspersky_active |= up
            && description.starts_with("kaspersky")
            && (description.contains("vpn") || description.contains("tunnel"));
    }
}

struct Table(*mut MIB_IPFORWARD_TABLE2);
impl Drop for Table {
    fn drop(&mut self) {
        // GetIpForwardTable2 owns this allocation; release on every error path too.
        unsafe { FreeMibTable(self.0.cast()) };
    }
}

pub(super) fn inspect() -> Result<Policy, &'static str> {
    let mut pointer = ptr::null_mut();
    // AF_INET returns only IPv4 rows, matching the previous conflict policy.
    if unsafe { GetIpForwardTable2(AF_INET, &mut pointer) } != 0 || pointer.is_null() {
        return Err("VPN_CONFLICT");
    }
    let table = Table(pointer);
    // The SDK layout includes alignment before Table and between its rows.
    // Windows supplies NumEntries elements, not just the flexible-array sentinel.
    let rows: &[MIB_IPFORWARD_ROW2] = unsafe {
        std::slice::from_raw_parts(
            ptr::addr_of!((*table.0).Table).cast(),
            (*table.0).NumEntries as usize,
        )
    };
    let mut adapters = HashMap::new();
    let mut policy = Policy::default();
    for row in rows {
        if row.DestinationPrefix.PrefixLength > 1 {
            continue;
        }
        if let std::collections::hash_map::Entry::Vacant(entry) = adapters.entry(row.InterfaceIndex)
        {
            let mut adapter = MIB_IF_ROW2 {
                InterfaceIndex: row.InterfaceIndex,
                ..Default::default()
            };
            // Statistics are irrelevant; don't ask the driver to collect counters.
            if unsafe { GetIfEntry2Ex(MibIfEntryNormalWithoutStatistics, &mut adapter) } != 0 {
                return Err("VPN_CONFLICT");
            }
            let end = adapter
                .Description
                .iter()
                .position(|c| *c == 0)
                .unwrap_or(adapter.Description.len());
            entry.insert((
                String::from_utf16_lossy(&adapter.Description[..end]),
                adapter.OperStatus == IfOperStatusUp,
            ));
        }
        let (description, up) = &adapters[&row.InterfaceIndex];
        policy.observe(row.DestinationPrefix.PrefixLength, description, *up);
    }
    Ok(policy)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_full_route_conflicts_and_ignores_specific_routes() {
        for (prefix, name, conflict) in [
            (0, "Intel Ethernet", false),
            (1, "Intel Ethernet", true),
            (0, "WireGuard Tunnel", true),
            (0, "WINTUN", true),
            (0, "TAP-Windows Adapter", true),
            (0, "Other VPN", true),
            (0, "Kaspersky Adapter", true),
            (32, "WireGuard Tunnel", false),
            (24, "Kaspersky VPN Tunnel", false),
        ] {
            let mut policy = Policy::default();
            policy.observe(prefix, name, true);
            assert_eq!(policy.conflict, conflict, "{prefix} / {name}");
        }
    }

    #[test]
    fn handoff_only_considers_active_kaspersky_vpn_full_routes() {
        for (prefix, name, up, expected) in [
            (0, "Kaspersky VPN WG Nt Adapter Tunnel", true, true),
            (1, "kaspersky tunnel", true, true),
            (0, "Kaspersky VPN", false, false),
            (0, "Kaspersky Anti-Virus", true, false),
            (0, "Other VPN", true, false),
            (32, "Kaspersky VPN", true, false),
        ] {
            let mut policy = Policy::default();
            policy.observe(prefix, name, up);
            assert_eq!(policy.kaspersky_active, expected, "{prefix} / {name}");
        }
    }
}
