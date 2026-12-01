# Chrome method checkboxes and automatic selection

**Тестовый контур. Chrome 0.10.1 → 0.10.1, version unchanged by explicit owner
request. Backend 1.4.0 unchanged; other clients unchanged.** No schema, backend
deployment or production publication. Base develop/product SHA:
`dd3aa1cc9c7a3021f5a9d94ed6a36d0dd3c27049`.

Advanced settings replaces the single-method dropdown with 23 checkboxes, using
the existing backend method identifiers, including relay variants marked `+`.
At least one remains selected. Preferences persist locally across browser exits;
old installations without this list migrate to all methods enabled. The legacy
internal single-method command still pins exactly one method. Changing settings
does not disconnect a healthy session; connection transitions lock the controls.

Connect tries only checked methods available on this installation. The last
verified method is preferred when still checked, then VLESS Reality, WireGuard,
AmneziaWG, HTTPS proxy, remaining direct methods and relay variants. The backend
selects an eligible node for each requested method and country. Explicit country
selection is retained through retries; DEMO/FREE/Premium restrictions are unchanged.
Without Chrome Bridge, native methods are skipped and the UI explains the setup
requirement. HTTPS is never inserted when unchecked. With only unavailable native
methods selected, connection reports NATIVE_UNAVAILABLE.

Network, setup and method/node/relay availability failures can try the next method.
Authentication, quota, device-limit, rate-limit, proxy-ownership and egress-mismatch
errors stop selection. Ambiguous allocation failures retain their idempotent journal;
only explicit admission rejections can discard an uncreated lease. The previous
lease must be confirmed closed before another request is allocated. Existing proxy
protection remains during switching; cancellation interrupts retries. Only verified
egress marks a method successful. A single effective method retains the existing
bounded AUTO node retry. Native engines remain browser-only via a local proxy;
there is no TUN or system route change, and Kaspersky is untouched.

Validation covers persisted selections, ordered/checked candidates, missing host,
manual-country fallback, cleanup, cancellation, admission/setup failures and errors
that must not retry. Installed-browser UI review checks checkbox persistence across
popup reload, all-method selection and the nonempty selection rule. Existing
identity/routing checks remain applicable. Fixture tests do not establish real
node reachability. Final verified HEAD, all CI runs/jobs, published build SHA/run/
attempt and live artifact evidence are recorded in the task PR after publication;
the baseline artifact is not acceptance of these changes. No backend follow-up is
required for the selection contract; individual transport reachability still
depends on the chosen node/network and installed bridge.
