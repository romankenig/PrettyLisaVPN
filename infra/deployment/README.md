# Development deployment

Штатная выкладка выполняется workflow [Backend](../../.github/workflows/backend.yaml).
Job `Deploy development` запускается после успешных quality/tests/migrations/image
на push в `develop`, когда `DEV_DEPLOY_ENABLED=true`. Секреты берутся из GitHub
Environment `development`; SSH проверяет known_hosts. Не переносить секреты в git.

Push-фильтр охватывает `backend/**`, `infra/docker/**`, `infra/deployment/**`
и сам workflow. Изменения только Windows не запускают backend deployment.
Текущий `workflow_dispatch` запускает проверки, но deploy-job ограничен push.

Runtime identity формируется [runtime_version.py](runtime_version.py) из версии
backend, SHA, run и attempt. Проверять фактические health/readiness/version и
результат post-deploy smoke checks; успешное слияние само по себе не доказывает
выкладку. Сведения о run/runtime и конечные результаты сохранять в PR, чтобы
документированием результата не запускать повторный deploy.

Конфигурация: [compose.yaml](compose.yaml), [.env.example](.env.example),
[Caddyfile](Caddyfile), [deploy.sh](deploy.sh).
Общий контекст: [backend handoff](../../docs/backend-cloud-handoff.md).

## Durable owner configuration

`deployment_config.py prepare` records absolute paths for fleet enrollment,
dashboard, website and optional DEMO/payment environment files in `deployment.env`.
On development updates it inherits only these paths and required-file markers from
the previous canonical env; application credentials still come from the new build's
protected input. Existing owner files remain on the server and must have mode 0600.
Once present, an env file becomes required. A missing enrolled file aborts before
migrations or container replacement, including on rollback. Disable a feature in
its retained protected file rather than deleting the file.

CI deploys using the retained **release** env, then copies that same prepared file
to the canonical secrets directory. It no longer launches Compose against a deleted
incoming env or depends on temporary `FLEET_ENV_FILE` exports. A manual recreation
uses the same project, release env and Compose file, with `--no-deps --pull never`
when updating only backend. Do not substitute a newly generated or historical env.

After `up`, the helper compares the running backend and enrolled fleet-worker with
the resolved Compose image and environment. A missing worker or configuration drift
fails deployment even when `/health`, `/ready` and `/version` are green. Comparison
stays in memory and never logs secret values or resolved Compose configuration.

See [VPN configuration recovery](../../docs/vpn-deployment-config-recovery.md) for
the November 19 incident, verification and rollback boundaries.

## Public draft website

Current indexing policy (website 1.0.6): the production apex opens only localized
homepages, the available Android information page and public legal documents.
`/sitemap.xml` is public. Caddy retains noindex for all other paths/hosts and serves
closed robots.txt outside production. See [indexing handoff](../../docs/website-indexing.md).
The draft/noindex descriptions below are historical and do not override this policy.

The owner authorized publishing the website on https://prettylisavpn.com and then
requested the minimalist 0.2.0 revision. The current prelaunch site has one launch
notice, six languages, four documents and public downloads. Commercial payment
activation remains separate; noindex is retained. Backend/client versions do not
change and this publication does not imply provider approval.

Caddy serves allowlisted static routes from `/srv/public-website/current`, mounted
read-only from `PUBLIC_WEBSITE_DIR` (default `/opt/prettylisavpn/public-website`).
The host directory contains `releases/<source SHA>-<run>-<attempt>` and a **relative**
`current` symlink, so atomic selection works inside the container. Never place
credentials in this directory. Only verified CI website artifacts belong here.

`/api/payments/cardlink/callback` is an exact public provider-notification route;
missing credentials fail closed. `CARDLINK_ENV_FILE` is a separate optional 0600
file, injected only into the API container. See [Cardlink handoff](../../docs/cardlink-callback.md).
The exact `/shop-verification-xO2ZZeK02A.txt` file is served from the website build.

`/payment/success`, `/payment/failure` and their existing assets still proxy to the
backend. `/support` redirects to `/#help`, `/setup` to `/#download`. Checkout POST returns
503 / `WEB_CHECKOUT_DISABLED`; unknown and private API/dashboard paths remain 404
on the apex domain. API-domain dashboard authentication is unchanged. Public-host
access logs stay disabled, and security/no-store/noindex headers cover the website.

Public GET/HEAD `/downloads/{android.apk,windows.exe,android-sources.tar.gz,
windows-sources.tar.gz,windows-licenses.txt,chrome-extension.zip,index.json}` reads the existing verified
client publisher's `downloads/current` snapshot through a separate read-only
`/srv/client-downloads` mount containing only the downloads subdirectory.
This is an exact file allowlist, not a public dashboard root. No other paths
or methods expose it; API-host dashboard authentication remains unchanged. Client
updates through `publish_client.py` update both download channels automatically.
The browser ignores URL fields in `index.json` and uses fixed public file paths.

Before first activation, validate the candidate Caddyfile and run
`python3 sites/public-website/tests/test_caddy.py` against the built artifact.
The test uses a disposable container with `--network=none`, checking all pages,
assets, payment denial, removed-provider/private paths and preserved return routes.
It never binds host ports or touches the production container.

For the initial publication, retain the active Caddyfile/compose pair and container
identity in `/opt/prettylisavpn/website-deployments/<deployment id>`, install the
verified artifact under the separate website root, add the read-only mount, validate
Compose/Caddy and recreate **only Caddy** with `--no-deps --pull never`. Preserve the
existing deployment env, dashboard directory, ACME volumes and backend containers.
Record source/build SHA/run/attempt, URL, verification results and backup directory
in PR50. Build metadata's `deployment` value is a build-time fact, not a live status.

Rollback of the initial proxy change: restore the backed-up Caddyfile and compose,
then recreate only Caddy using the same project/env/dashboard settings. Rollback
of later static revisions: atomically point `current` at a retained relative
release path. No database rollback or payment activation is involved.

Website files survive backend releases. Until this PR's proxy configuration is
merged, deployment of an older backend branch can restore the former apex routing;
review that config before another deployment. This publication does not authorize
merging PR50. Its tested HEAD and actual deployment evidence remain separate.

## Выкладка после Windows acceptance — 2026-10-19

Владелец поручил merge и development deployment PR #17. Merge commit:
`8e9ac69b9bea5ec7ac1c3e35f7eab47e85e232f7`.
Проверенный Windows source HEAD:
`4452327e6904a1cbf520f3088f908f51e453e00d`.

Windows: **0.11.1**, backend: **0.10.0**, schema: **0026**.
Эта запись — docs-only; version unchanged. Backend application code не менялся;
его новая runtime identity после выкладки определяется фактическим workflow run.
Windows binary собирается отдельно в Windows UI review; backend deploy не
устанавливает приложение на пользовательские компьютеры.

До слияния успешно завершены все три workflow, пять jobs/check-runs и три suites.
Прошли 339 frontend tests, 2 native Rust tests, 65 sandbox payment integration
scenarios и 8 native Windows flows против development HTTPS; девять API endpoint
вернули 200. Native screenshots и точные run/artifact IDs приведены в
[PR #17](https://github.com/romankenig/PrettyLisaVPN/pull/17).

OTP остаётся на паузе по решению владельца. Доставка поддержки и WireGuard data
plane не объявляются проверенными. Реальный платёжный провайдер не подключается;
его отдельная будущая задача —
[issue #18](https://github.com/romankenig/PrettyLisaVPN/issues/18).
См. [границы приёмки](../../docs/windows-development-acceptance.md).
