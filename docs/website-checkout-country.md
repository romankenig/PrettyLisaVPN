# Website checkout country — 1.0.20 → 1.0.21

Testing and production, website only. Russian pages use RUB without a lookup.
Other languages request the current country on page load, account refresh and
before a new purchase. RU allows RUB/SBP subject to live offer checks. Other
or unknown countries show USD and unavailable payment. The existing API field
initial_country carries this current observation. Old browser and handoff country
hints are ignored. A client may still block entry before opening the site.
Existing operations keep their original commands and idempotency keys.
Email renewal tokens remain bound to their existing server-side terms.

Run npm run check, npm test and node tests/browser-review.mjs in sites/public-website.
The browser suite uses simulated networks and billing. Verify the same browser
can switch between DE and RU without clearing storage. Check both deployments
against their own website artifacts. Record product and build SHAs, run IDs,
attempts and verification in the respective PRs. No backend migration or deploy.
Client follow-ups: #246, #247, #248, #249.
