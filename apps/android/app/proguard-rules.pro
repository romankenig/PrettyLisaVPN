-keep class com.prettylisavpn.android.data.Remote** { *; }
# Gson reads these persisted/wire model fields by their original names. Preserve
# constructors as well: R8 full mode must not treat reflection-only types as dead.
-keep class com.prettylisavpn.android.auth.Credentials { *; }
-keep class com.prettylisavpn.android.data.AccountJournal { *; }
-keep class com.prettylisavpn.android.data.SupportSubmission { *; }
-keep class com.prettylisavpn.android.data.SupportUpload { *; }
-keep class com.prettylisavpn.android.data.SupportReceipt { *; }
-keep class com.prettylisavpn.android.data.BillingIntent { *; }
-keep class com.prettylisavpn.android.data.OperationReceipt { *; }
-keep class com.prettylisavpn.android.diagnostics.Diagnostic** { *; }
-keep class com.prettylisavpn.android.diagnostics.NetworkDiagnostic { *; }
-keep class com.prettylisavpn.android.vpn.Traffic** { *; }
# Serialized into the managed engine protocol by Gson, including full-traffic mode.
-keep class com.prettylisavpn.android.vpn.RoutingPolicy { *; }
-keep class com.prettylisavpn.android.vpn.ManagedLease { *; }
-keep class com.prettylisavpn.android.vpn.ManagedConfiguration { *; }
-keep class com.prettylisavpn.android.vpn.WireGuardLease { *; }
-keep class com.prettylisavpn.android.vpn.WireGuardConfiguration { *; }
# gomobile resolves generated Java bindings from native code.
-keep class go.** { *; }
-keep class com.prettylisavpn.enginecore.** { *; }
# Keep the names checked by the existing real-engine packaging gate.
-keepnames class com.wireguard.android.backend.GoBackend
-keepnames class com.prettylisavpn.engine.EngineService
