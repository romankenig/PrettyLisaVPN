# Почасовой график и публикация сайта на A/B

Область: **Тестовый контур + Продакшен**, оба production-сервера, разрешение владельца 2026-12-11.
Backend **1.6.2 → 1.6.3**, dashboard **0.22.1 → 0.22.2**: подтверждённые PATCH.
Сайт **1.0.16 — version unchanged** (только CI/инфраструктура), все клиенты без изменений.
macOS 0.9.1 остаётся только в тесте до подписи/notarization по решению владельца.

## График

Существующий detail API возвращает накопительные итоги на запуск, каждый полный час
после запуска и последний момент наблюдения, если он между часами. SQL агрегирует
receipts по часовым интервалам за один запрос; точное часовое событие входит в точку
этого часа. Последний неполный интервал ограничен текущим временем/expiry.
Будущие значения отсутствуют. Старые поля и отдельный acted_at сохраняются; миграции нет.
Размер ответа теперь пропорционален числу часов кампании вместо прежнего лимита 101.
Dashboard соединяет точки линейно, рисует маркеры, сохраняет таблицу и ползунок.
Линия между точками не утверждает точное время отдельных показов/нажатий.

## Публикация сайта

Production push main после check + browser использует `infra/ha/website_publication.py`:
строго A **72.56.83.148**, B **62.83.149.83**, фактически обслуживаемый store
`/opt/prettylisavpn-ha/public-entry/assets/website`. Старый адрес 95.140.152.42 исключён.
Тестовая публикация develop на 5.129.211.150 сохраняется.

В production environment нужны отдельные `WEBSITE_PAIR_SSH_PRIVATE_KEY` и
`WEBSITE_PAIR_KNOWN_HOSTS`. Установка серверного receiver:
`infra/ha/website-publication.yml`, inventory ha_data, owner-approved
`website_publication_approved=true`, отдельный public key. CI-ключ допускает только
`website-publication prepare|activate SHA256`; нет shell/SFTP/PTY/forwarding.
Receiver принадлежит root, не загружается и не исполняется через CI-ключ.
Build identity сохраняет original SHA/run/attempt; CI проверяет совпадение со своей сборкой.

Оба узла сначала принимают и проверяют один ZIP (digest, лимиты, пути/типы,
identity). Затем каждый атомарно переключает `current` на неизменяемый release.
Первый запуск атомарно обменивает импортированный каталог и symlink через Linux
renameat2; прежний каталог сохраняется в releases/imported-before-pair-publication.
Более старый run не может перезаписать новый. Повтор идентичного запуска допустим;
изменение содержимого под прежним identity запрещено.
После переключения CI проверяет SHA256 каждого файла через HTTPS с обычной проверкой
сертификата/SNI, отдельно на A и B. DNS, Caddy, backend, платёжные операции не меняются
публикатором. Общая атомарность двух машин не заявляется: частичный сбой — failed CI,
повтор того же артефакта восстанавливает вторую машину. Старые releases сохраняются
для явно согласованного rollback указателя.

## Проверки и фактический выпуск

Локально: backend hourly unit + PostgreSQL integration; dashboard tests + typecheck/build;
receiver Linux tests (traversal, symlinks, digest/size, stale/conflicting/repeated release,
initial directory exchange, pair sequencing), ruff и mypy.
Фактические remote HEAD, полный CI, source/build SHA/run/attempt и результаты
публикации фиксируются в PR после завершения запусков. Этот документ не является
утверждением о выполненном production deploy.
