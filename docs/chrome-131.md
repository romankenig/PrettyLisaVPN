# Chrome Extension 1.3.1

Scope: **Тестовый контур и Продакшен**. Testing source 1.3.0 → 1.3.1;
production 1.2.0 → 1.3.1 includes the previously implemented account messages.
Owner approved version 1.3.1 for both channels. Backend/other clients: version unchanged.

First installation attempts chrome.action.openPopup. Rejection (including no active
browser window or unavailable API) is ignored; no fallback tab/window is created.
Updates do not open UI. Manual toolbar opening remains unchanged.
Setup keeps the existing channel/platform-specific verified installer selection,
automatic component detection and retry. Copy is shorter in all six locales;
unsigned macOS test labels and Linux package choices remain explicit.

Messages retain the existing GET/ACK adapter, session/DEMO guards, plain text
rendering, required-link behavior and account-wide receipts from 1.3.0.
See [message contract and acceptance](chrome-account-messages.md).
Native handshake accepts 1.3.1 and retains older supported versions.
No endpoint, schema, migration or backend follow-up is needed.

Validation: lint, TypeScript, 232 unit tests, formatting, Vite build; installed
Chromium setup review across six locales at 480×600, including retry visibility.
Browser API/native delivery fixtures do not prove real VPN or personal message delivery.
The task PR records exact checked product HEAD, build SHA/run/attempt, all CI jobs,
artifacts and actual channel publication after merge. Local screenshots are from
this task's compiled source, not a historical installer or published binary.
Stable dashboard/public URLs and original build identities must be verified after
both channel publications; see [A/B publication](client-publication-ab.md).
