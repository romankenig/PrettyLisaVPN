# История изменений

Версии клиентов и backend независимы. Правила повышения и выпуска:
[docs/versioning.md](docs/versioning.md). Наличие записи под Unreleased не означает
опубликованный релиз, production deploy или проверку реального VPN.

## Unreleased

### Chrome / Connect 1.5.3 → 1.5.4

- Исправлена повторная просьба установить уже установленный Connect. Расширение
  1.3.2 распознаёт новый установщик, обновлённое расширение принимает прежние сборки.
  [Совместимость](docs/chrome-connect-120.md). Backend без изменений.

- Тестовый контур. Покупка и продление перед сведениями о подписке. Повторный
  выбор пакета после выхода из оплаты открывает новую ссылку после проверки провайдера.
  Backend 1.9.1 → 1.9.2, Android 1.3.5 (89) → 1.3.6 (90), Android TV 0.3.1 (7) → 0.3.2 (8),
  Windows 1.3.3 → 1.3.4, Chrome 1.5.2 → 1.5.3, iOS и macOS 0.11.2 → 0.11.3,
  сайт 1.2.1 → 1.2.2. [Повторная оплата](docs/subscriptions-ui.md#повторный-выбор-пакета).

- Тестовый контур. Android 1.3.4 (88) → 1.3.5 (89), Android TV 0.3.0 (6) → 0.3.1 (7), Windows 1.3.2 → 1.3.3. [Управление устройствами](docs/android-tv.md#удалённая-настройка-сервисов) использует общий выбор сервисов и повторяет запрос первой синхронизации. Windows передаёт настройки и за пределами главной страницы.

- Тестовый контур. [Android TV 0.2.3 (5) → 0.3.0 (6)](docs/android-tv.md#навигация-030). В боковом меню три раздела с иконками. «Подписка» и «Устройства» доступны в «Настройках». Фокус пульта и текущий раздел выделены отдельно.

- Компактный выбор пакета Premium в приложениях и личном кабинете. Одна кнопка с точной суммой, сравнение цен и округлённая стоимость месяца. USD без доступного маршрута можно только просмотреть. Тестовый контур, подготовка без публикации. По решению владельца PATCH. Backend 1.9.0 → 1.9.1, Windows 1.3.1 → 1.3.2, Android 1.3.3 (87) → 1.3.4 (88), Android TV 0.2.2 (4) → 0.2.3 (5), Chrome 1.5.1 → 1.5.2, iOS и macOS 0.11.1 → 0.11.2, сайт 1.2.0 → 1.2.1. [Контракт и проверка](docs/subscriptions-ui.md#компактный-выбор-пакета).

- Тестовый контур. Android 1.3.2 (86) → 1.3.3 (87). Значок QR слева от подписи компактной кнопки сканирования в «Устройствах».

- Тестовый контур. Android 1.3.1 (85) → 1.3.2 (86), Android TV 0.2.1 (3) → 0.2.2 (4), iOS и macOS 0.11.0 → 0.11.1, Windows 1.3.0 → 1.3.1, Chrome 1.5.0 → 1.5.1. Нажатие на активное устройство открывает [настройки маршрутизации](docs/android-tv.md). Backend 1.9.0 без изменений.

- Тестовый контур. Android 1.3.0 (84) → 1.3.1 (85). Компактная кнопка сканирования справа вверху в «Устройствах». Камера сохраняет портретное положение телефона. [Проверка](docs/android-tv.md).

- Тестовый контур. Android TV 0.2.0 (2) → 0.2.1 (3). Симметричные колонки входа, пояснение под QR и автоматическая смена кода каждые 90 секунд. [Описание и проверка](docs/android-tv.md).

- Тестовый контур. Backend 1.8.1 → 1.9.0, Windows и Android 1.2.0 → 1.3.0 (Android code 84), Android TV 0.1.0 → 0.2.0 (code 2), Chrome 1.4.0 → 1.5.0, iOS и macOS 0.10.0 → 0.11.0, сайт 1.1.1 → 1.2.0. Нативные карточки разовых пакетов и прямой переход к оплате выбранного срока. [Подробности](docs/commerce.md).

- Тестовый контур и продакшен. Backend 1.8.0 → 1.8.1 и 1.7.1 → 1.7.2 соответственно,
  Dashboard 0.25.2 → 0.25.3, сайт 1.1.0 → 1.1.1. Добавлены закрытая проверка
  вариантов, параллельные предложения, фильтры, редакции, пакеты и скидки.
  Текущие цены и разовая оплата сохранены. [Порядок проверки](docs/commerce.md).
- На обоих входах продакшена таймаут проверки готовности API увеличен с 1 до 2,5 с.
  Версии приложений для этой правки не менялись.

### Кнопка загрузки Android TV

- Dashboard 0.25.1 → 0.25.2. В тестовом каталоге рядом с Android появилась карточка Android TV с выбором ARM64, ARM32, x86-64 и x86. Версии клиентов и backend без дополнительного изменения.
- [Порядок публикации и проверок](docs/dashboard-client-downloads.md).

### Android TV и управление устройствами с телефона

- Тестовый контур. Android TV 0.1.0 (1), Android 1.1.2 → 1.2.0 (83), backend 1.7.1 → 1.8.0 (0066).
- Windows 1.1.2 → 1.2.0, iOS и macOS 0.9.2 → 0.10.0, Chrome 1.3.3 → 1.4.0.
- Вход по QR с подтверждением на Android или iOS. Настройка методов и сервисов активных устройств. [Условия и проверка](docs/android-tv.md).

### Тестовый контур и продакшен · ограничение предложений по email

Backend 1.7.0 → 1.7.1, Dashboard 0.25.0 → 0.25.1. Закрытый список
аккаунтов для проверки пакетов, промокодов и A/B-тестов. Ограничение
сохраняется при копировании. Действующие предложения и цены без изменений.


### Тестовый контур · предложения Premium и A/B-тесты

- Backend 1.6.7 → 1.7.0, миграция 0065. Пакеты, промокоды и закрепление
  вариантов за аккаунтами. Публикаций и изменений каталога при миграции нет.
- Dashboard 0.24.0 → 0.25.0, отдельный отчёт и черновики экспериментов.
  Сайт 1.0.21 → 1.1.0, выбор срока и скидки для разовой покупки.
- Windows и Android 1.1.1 → 1.1.2 (Android code 82), Chrome 1.3.2 → 1.3.3,
  iOS и macOS 0.9.1 → 0.9.2. Новая цена по языку интерфейса, оплата
  через сайт. Android запрашивает сообщения на языке приложения.
- [Приёмка и ограничения](docs/commerce.md).

### Website checkout region — 1.0.21

- Recheck the current country on non-Russian pricing and account pages. Ignore saved browser and client countries for new purchases. See [verification and release notes](docs/website-checkout-country.md).

### Country charts — backend 1.6.7 / dashboard 0.24.0

- Daily source countries for registrations and verified connections, count/share and tariff filters. Remove first-silence charts. Migration 0064_source_country. See docs/country-report.md.

### Website privacy policy — public website 1.0.20

- Update six privacy-policy locales to explain website analytics and ad measurement separately from VPN traffic. No consent UI, tag, billing, backend or client changes. Test only; production publication is not included. See [handoff](docs/website-analytics-privacy-120.md).

### Campaign reporting — backend 1.6.6 / dashboard 0.23.1

- Show effective start and end times, label open-ended active campaigns «бессрочно»
  and stop the timeline at the first withdrawal or expiry. See [handoff](docs/message-campaigns.md).

### Availability history — dashboard 0.23.0

- Replace Backend and reserve with period-based time availability, aligned node/service/reserve timelines, incident drill-down, role/version changes and hourly diagnostics.
- Persist independent public HTTPS and node observations: 15-second cadence, 90-day intervals and year-long Moscow daily rollups; explicitly preserve unknown gaps. Backend remains 1.6.5; no business database migration or client changes.
- Read the canonical history from the independent observer on both production entries; preserve stale evidence on delivery failure. Owner-approved testing and both production servers; see docs/backend-availability-history.md.

### Payment charts — backend 1.6.5 / dashboard 0.22.4

- Add payment counts and gross amounts beside new accounts, split into first and repeat payments across lifetime account history; RUB/USD switch with cent precision.
- Include successful live purchase operations and applied recurring charges without double-counting the initial subscription payment; exclude sandbox, test accounts and no-charge/unsuccessful operations.
- Add read-only payment history to product analytics, with Moscow days, current partial day and purchase-time tariff filtering. No database migration. Owner approved PATCH versions for testing and both production servers; see docs/payment-analytics-handoff.md.


### Campaign launch audience — backend 1.6.4 / dashboard 0.22.3

- Persist a one-time count of eligible registered accounts at campaign launch; migration 0063 leaves historical campaigns unknown.
- Show «Аудитория» with a definition in the campaign list and a horizontal dashed reference on the cumulative chart. Count unique accounts using effective plans and last-known versions of active devices; exclude DEMO and unknown versions.
- Scheduled launches are captured by the existing periodic worker or before first delivery, with actual capture time exposed. Delivery targeting remains dynamic; subsequent shows can exceed the launch reference.
- Owner approved PATCH versions and test/production scope; see docs/campaign-audience-handoff.md.


### Hourly campaign chart — backend 1.6.3 / dashboard 0.22.2

- Тестовый контур и Продакшен: почасовые накопительные точки от запуска кампании, включая последний неполный час; линейная интерполяция и видимые маркеры вместо ступеней. Подсказка отличает интерполяцию от времени отдельных событий.
- PATCH-версии подтверждены владельцем. Клиентские контракты и схема БД не меняются.
- Автовыкладка сайта 1.0.16 перенесена на действующие A/B production-серверы с ограниченным ключом, атомарным переключением и проверкой HTTPS на обоих узлах. Версия сайта и клиентов не меняется. См. [handoff](docs/website-pair-hourly.md).

### A/B entry preparation and private infrastructure report

- December 11 merge reconciliation: owner explicitly requested no version changes.
  Current develop versions are retained: Windows/Android 1.1.1 (Android code 81),
  Chrome 1.3.2, iOS/macOS 0.9.1, dashboard 0.22.1, backend 1.6.2 and website 1.0.16.
  This supersedes the planned bumps below; previous deployment evidence remains
  historical. Preserve target-button confirmations and the verified A/B client
  publisher from the intervening merged PRs. No production promotion is implied.

- Windows 1.1.0 → 1.2.0, Android 1.0.4/code 79 → 1.2.0/code 81
  (1.1.0/code 80 reserved by PR #209), Chrome 1.3.0 → 1.4.0,
  iOS/macOS 0.9.0 → 0.10.0: fixed production API entries, sticky selection,
  bounded failure cooldown and conservative replay of durable operations.
- Dashboard 0.19.1 → 0.20.0: private inventory, physical identities,
  timestamped observations, explicit stale/missing data and preserved HTTP history.
- Backend 1.5.2 and website 1.0.13 unchanged. Infrastructure has no product bump.
  Preparation does not constitute deployment, DNS change or client publication.
- Netcup tariff retained by owner decision; no saving or contract cancellation.
  See [audit, limitations and handoff](docs/ab-c-migration.md).
- Infrastructure-only follow-up: history seeding verifies the production probe
  database metadata and accepts the actual cleaned origin-row format, preserving
  original timestamps and rejecting rehearsal history. Product versions unchanged.
- Infrastructure-only transition: independent DNS-01 certificate renewal with
  pinned lego 5.10.0, private Caddy reload socket and leased Timeweb DNS controller
  using two observers and durable reconciliation. Existing servers are reused;
  no DNS cutover is implied by these source changes. See the dated live ledger.
- Live transition ledger: direct A/B HTTPS accepted, common DNS moved off the
  legacy front, and an observer-only fault caused an automatic provider update
  to B in about 64 seconds. Authoritative propagation is slower than TTL 60;
  this is not physical-node outage acceptance. Legacy rollback routes retained.
  Latest isolated restore covers schema 0061 with a verified off-pair encrypted
  copy. Infrastructure version unchanged.
- Concurrent campaigns PR #211 already owns backend 1.6.0/dashboard 0.20.0.
  The earlier source baseline above is historical. Combined dashboard 0.21.0
  was approved on December 11; the manifest and lockfile now match. Publication
  is recorded separately from this source change; no extra backend bump.

### Target-button confirmations — backend 1.6.2 / dashboard 0.22.1

- «Подтверждено» and its cumulative chart now count unique accounts activating a target button; dismiss/close/Escape/Back never count. Applies to all campaign modes. Historical closure ACKs are not backfilled.
- Add authenticated, idempotent target events and nullable receipt timestamp (migration 0062); retain legacy closure ACK and delivery behavior. Old clients remain compatible but do not supply target events.
- Windows/Android 1.1.1, iOS/macOS 0.9.1 and Chrome 1.3.2 send target events separately from dismissal; external links report after browser handoff. Reporting failure does not block navigation.
- Owner explicitly chose PATCH increments for every affected component. Test and both production hosts are in scope; source/CI/deployment evidence remains separate. See [handoff](docs/message-target-actions.md).

### Chrome Extension 1.3.1 — компактная установка

- После установки открывается обычный popup расширения; если Chrome не разрешает
  открытие, браузер остаётся без новых вкладок. Обновление не открывает интерфейс.
- Инструкция установки компонента сокращена до трёх шагов, кнопки «Скачать» и
  «Проверить ещё раз» помещаются в компактном окне. Обновлены шесть локализаций.
- Сохранены сообщения аккаунта из 1.3.0 и совместимость с прежними Connect.
  Тестовый контур и Продакшен; остальные компоненты — version unchanged.
  См. [handoff](docs/chrome-131.md).

### Campaign chart and metric explanations — backend 1.6.1 / dashboard 0.22.0

- Add accessible explanations for «Показы», «Подтверждено» and their ratio; shows remain unique account API deliveries, not measured screen renders or reading.
- Campaign details include two cumulative time series from actual publication/start through expiry (or now for open-ended campaigns), bounded to 101 samples. No future extrapolation; tests and other message IDs excluded; repeated modes have no ACK series.
- Dashboard charts refresh without overwriting unsaved edits, support a keyboard time selector and tabular values. Late confirmations remain in lifetime totals but are excluded past the chart end.
- Preserve the already deployed A/B infrastructure report and build identity from `f158e159`; owner approved combined dashboard 0.22.0 after detecting the independent 0.21.0 publication.
- Backend PATCH 1.6.0 → 1.6.1 explicitly selected by the owner; dashboard MINOR 0.21.0 → 0.22.0. Additive existing detail API only; schema and all clients unchanged. See docs/message-campaigns.md.
### Website 1.0.16 — политика конфиденциальности

- На шести языках описаны аналитика Android через Google Analytics for Firebase,
  её назначение, получатель данных и отличие от данных VPN. Версии клиентов и
  backend, настройки аналитики и условия остальных документов не меняются.
- См. [границы изменений и проверку](docs/website-android-analytics-privacy.md).

### Android 1.1.0 — синхронизация тестового контура

- Тестовый контур: Android 1.0.4/code79 → 1.1.0/code80, перенос точных
  Android-исходников production 1.1.0, включая Firebase-адаптер и проверки Release.
- Debug сохраняет тестовый API, пакет .dev и отключённую аналитику. VPN-движок
  между ветками уже совпадает; production APK не переименовывается и не подменяется.
- Публикация в тестовый кабинет после успешного develop push проверяет фактические
  файлы через A/B. [Handoff](docs/android-test-parity-110.md).

### Публикация клиентов на A/B — version unchanged

- Production-публикация направлена в реально обслуживаемые каталоги обоих HA-узлов.
- Оба узла проверяют файлы до переключения; CI сверяет HTTPS-каталоги, бинарники
  и исходники на каждом адресе. Ошибка второго узла не считается успехом.
- Тестовая выдача проверяется через оба входа; production Android принимает только
  подписанный Release, а не Debug из main. [Настройка и ограничения](docs/client-publication-ab.md).

### Рассылки — backend 1.6.0 / dashboard 0.20.0

- Тестовый контур и Продакшен: страница создания черновиков, выбора аудитории,
  предпросмотра, тестовой отправки, публикации и отзыва сообщений в приложении.
- Отдельные тестовые ID, защита от конкурентного редактирования и повторной
  публикации после отзыва; уникальные выдачи API и подтверждения ONCE без
  подмены показами/прочтениями. Клиенты без изменения версий.
- Миграция 0061 и scoped операторский API. [Контракт и выкладка](docs/message-campaigns.md).

### Chrome Extension account messages — 1.3.0

- Add account-wide v2 messages: one-time acknowledgement, next-visit reminders,
  and link-required notices, with safe HTTPS tabs and existing internal actions.
- Localize service text in Russian, English, German, French, Spanish and Chinese;
  display server-localized content without HTML or case transformation.
- Keep tokens in the worker, exclude DEMO/pending devices, and retain visible
  required notices through network failures; expiry/withdrawal removes them.
- Backend and all other clients retain their versions. See
  [compatibility and validation handoff](docs/chrome-account-messages.md).

### Chrome / Connect 1.2.0, Windows 1.1.0, macOS 0.9.0

- Тестовый контур и Продакшен: Chrome проверяет компонент до отправки OTP,
  открывает установку при первом запуске и автоматически продолжает после установки.
  Экран доступен на шести языках. Существующий компонент приложения переиспользуется.
- Добавлены Windows EXE, Linux DEB/RPM (x64/ARM64) и универсальный macOS PKG.
  Все существующие протоколы используют браузерный loopback-прокси; системные маршруты
  расширение не меняет. Установщики не сбрасывают постоянный ID устройства.
- Windows включает общий компонент; полный macOS PKG объединяет приложение и Connect.
  macOS пока только для тестов: публичная поставка ждёт подписи и нотарификации.
  Backend, Android и iOS: version unchanged.
- Выпуск и доказательства проверок: [handoff](docs/chrome-connect-120.md).

### Windows 1.0.2 / Backend 1.5.2 — Тестовый контур и Продакшен

- Windows различает HTTP 5xx API и отказ проверки VPN. Уже проверенный туннель
  сохраняется при временном сбое API максимум до 120 секунд от успешной проверки,
  с проверкой native UP и прежним сроком сессии. Отзыв доступа остаётся терминальным.
- В сообщениях подключения остаются названия способов без номера попытки.
- Поддержка: «Скопировать всё» копирует полный показанный JSON в буфер обмена;
  статистика включена в техническое приложение, убраны лишние пояснения.
- Backend объединяет одновременные одинаковые расчёты отчёта трафика,
  ограничивает один расчёт на процесс и 90 секунд, сохраняет результат на 30 секунд.
  Пакетный расчёт уступает исполнение API между партиями; соединения пула не
  занимаются очередью повторных отчётов; отчёт использует отдельный пул с одним
  соединением. Диагностика readiness различает зависимости.
- Необязательная закрытая статистика Windows v4 принимается с ограничениями
  200 попыток / 16 этапов. Старые клиенты совместимы; миграция БД не нужна.
  Статус проверок и выпуска: [handoff](docs/windows-102.md).

### Windows 1.0.1 — Тестовый контур и Продакшен

- Вместо общего обрыва через 10 секунд: один проход выбранных способов,
  отдельный бюджет 25 секунд, переход только после подтверждённой очистки.
  Показываются номер попытки и завершение предыдущей; промежуточные таймауты
  остаются в диагностике. Ожидание остановки native может занимать дополнительное время.
- Локальная статистика последних 200 попыток за 30 дней сохраняется между
  запусками; успешные/неуспешные/прерванные попытки, отмены и таймауты различаются.
  Отдельное скачивание и очистка; без идентификаторов, сайтов и автоматической отправки.
- FAQ и поддержка одинаковой высоты; чекбоксы способов больше не меняют порядок
  карточек. Backend 1.5.1 unchanged; [проверки и ограничения](docs/windows-101.md).

### Backend 1.5.1 — ограничение памяти отчёта скорости

- Недельная статистика объединяет соседние/перекрывающиеся интервалы покрытия
  вместо накопления каждого пятиисекундного замера. Пропуски сохраняются;
  пользовательские скорости, медианы, суммы и контракт ответа не меняются.
- Регрессионный тест на 1,2 млн замеров проверяет память и точность; schema unchanged.
  [Диагноз и порядок проверки](docs/backend-151-memory.md).
- Создание VPN-сессии объединяет повторные чтения БД и повторно использует уже
  проверенные записи. Порядок блокировок и повторная проверка доступа после
  account lock сохранены; квоты и идемпотентность не меняются.

### Windows 1.0.0 — Тестовый контур, подготовка production

- Подключение ограничено общими 10 секундами; поздний успех игнорируется, безопасная
  очистка удерживает повтор до подтверждённого завершения. Убрана повторная подготовка.
- Проверка конфликтующих маршрутов использует Windows IP Helper API без запуска
  PowerShell; прежний подписанный Kaspersky VPN handoff остаётся только при его
  активном маршруте. Проверка перед изменением маршрутов сохранена.
- Начальная проверка очистки заранее готовит процесс движка в состоянии DOWN,
  без туннеля и маршрутов; холодная распаковка не расходует время подключения.
- HTTPS-проверка получает 4 секунды вместо 2 внутри общего лимита, сохраняя
  обязательное подтверждение выхода через VPN и диагностические коды.
- Подписка оформлена одной компактной карточкой. В поддержке «Скачать всё» сохраняет
  весь показанный технический JSON через стандартный Save As Windows.
- Фоновое чтение профиля приостанавливается на время настройки/очистки VPN;
  временный сбой контрольной HTTPS-проверки подтверждается повтором.
- Первый выпуск Windows 1.x согласован владельцем вместо неопубликованной 0.38.0.
  [Диагноз и условия приёмки](docs/windows-100.md).

### Windows 0.37.0 / backend 1.5.0 — Тестовый контур

- Добавлен локальный журнал последних 100 событий подключения: этап, длительность,
  метод, ID попытки/сессии, фиксированный код, бюджет проверки и счётчик неуспехов.
  Последний сбой сохраняется после очистки туннеля и повторного подключения.
- DNS timeout, HTTPS timeout, отказ HTTP и несовпадение egress различаются в
  диагностике. Таймауты и правила отключения VPN не изменены.
- Поддержка принимает Windows diagnostics v4 и прикладывает diagnostics.json;
  прежние Windows v1, Android v2 и Chrome v3 остаются совместимыми. Сервер проверяет
  принадлежность всех ID VPN-сессий, включая закрытые client leases.
- Журнал хранится только в памяти до выхода/смены аккаунта или закрытия приложения,
  отправляется через существующий checkbox поддержки. Без ключей, токенов,
  адресов посещений и сырых исключений. [Приёмка](docs/windows-0370.md).

### Windows 0.36.1 / сайт 1.0.13 — Тестовый контур

- Упрощены пояснения расширенных настроек; экран подписки ограничен примерно
  половиной ширины. Кнопки сайта получили pointer и тень при наведении.
- Исправлен отказ поддержки при VPN_CONNECTION_LOST: диагностические коды Windows
  нормализуются в совместимый серверный словарь v1.
- Проверка соединения сохраняет строковые native-ошибки DNS/HTTPS и различает
  остановку runtime и отрицательный egress. Обрывы исследованы по серверным
  данным; полная первопричина пока не установлена. Предложен журнал событий.
- Backend 1.4.1 без изменений. [Разбор и приёмка](docs/windows-0361.md).

### Windows 0.36.0 — Тестовый контур

- Telegram-карточка оформлена по стилю сайта; главные карточки немного компактнее.
- Кнопки и статусы подключения переведены во всех языках; фоновое обновление
  стран больше не показывает надпись и не блокирует сохранённый выбор.
- Проверка интернет-соединения ограничена общим окном 8 секунд с одним повтором;
  provisioning — 15 секунд, как в Chrome/Android. Барьер безопасной очистки сохранён.
- Начальный набор «Кроме выбранного» расширен до десяти сервисов Chrome/Android;
  существующие установки могут применить его явной кнопкой в выборе сервисов.
- Backend 1.4.1 и остальные клиенты без изменений; [проверки](docs/windows-0360.md).

### Windows 0.35.0 — Тестовый контур

- Главная показывает использованные устройства из доступных; список принимает
  совместимые серверные UUID установки и повторяет чтение при кратком обрыве сети.
- Отзыв устройства повторяет тот же идемпотентный DELETE после временной сетевой
  или серверной ошибки (до трёх попыток); смена аккаунта/экрана прекращает повторы.
- Автоподбор маршрута оформлен тумблером. Карточки способов подключения получили
  пояснение автоматического выбора, вариантов с `+` и видимую кнопку перемешивания.
- Между FAQ/поддержкой и документами добавлен Telegram-канал @prettylisavpn.
- Очистка серверной VPN-сессии повторяет безопасные запросы после временного
  сетевого сбоя; отмена больше не пропускает повтор очистки из-за отклонённого
  Promise. Неподтверждённая очистка блокирует следующий туннель и поясняется в UI.
- Очистка DNS перенесена из обычного GUI в установленную службу: отказ прав
  стандартного пользователя больше не должен срывать запуск и очистку туннеля.
- Backend 1.4.1 и другие клиенты без изменений. Без production deploy.
  Проверки и ограничения: [Windows 0.35.0](docs/windows-0350.md).

### Chrome 1.1.2 — test and production

- Add Chrome-native manifest localization for the six existing UI languages,
  enabling separate localized Chrome Web Store descriptions. Backend unchanged.
- See [Store localization handoff](docs/chrome-112.md).

### Chrome 1.1.1 — test and production

- Resolve the durable Windows component identity before registration; retry startup
  failures without creating temporary account or DEMO devices.
- Register the verified Chrome Web Store origin with the unified installer; test
  identity across unpacked and Store origins. Backend remains 1.4.1.
- See [identity and Store handoff](docs/chrome-111.md).

### Chrome 1.1.0 / dashboard 0.19.1 — test and production

- One Windows EXE installs the browser extension files and every connection
  component; the final step guides adding the prepared folder in Chrome.
- The dashboard offers the verified EXE alongside the existing ZIP; publisher
  keeps installer/source/build identity together. Backend remains 1.4.1.
- See [installer handoff](docs/chrome-110.md).


### Visible Telegram handle — website 1.0.12

- Show `@prettylisavpn` beside the homepage subscription button so visitors can
  remember the channel. Stack the handle above the button on smaller screens.
- See [scope and publication evidence](docs/website-telegram.md#visible-handle--website-1012).

### Chrome 1.0.1 — test and production

- Format backend versions as three numbers; preserve Lisa casing and add the
  Telegram invitation below support.
- Register both official Chrome identities with the Windows bridge; show
  unavailable methods with a setup hint rather than silently hiding them.
- Backend remains 1.4.1; see [handoff](docs/chrome-101.md).


### Telegram channel invitation — website 1.0.11

- Add a compact purple/mint Telegram card before FAQ, with a direct channel link,
  responsive layout and copy in all six site languages.
- See [scope and validation](docs/website-telegram.md).

### Backend 1.4.1 — production HA deployment (2026-12-05)

- По разрешению владельца production runtime обновлён с 1.4.0 до 1.4.1 на
  Timeweb и Netcup из проверенного main-образа. Исходники приложения уже слиты;
  новых изменений кода и миграций БД в этой задаче нет.
- Сначала обновлена неактивная реплика Netcup, затем активный Timeweb через
  штатный HA-guard. Роли и синхронная репликация сохранены; старый образ и
  конфигурации оставлены для отката.
- Chrome 1.0.0, его опубликованный архив, тестовый backend и Kaspersky не изменены.
  Координаты образа и реальные проверки: [handoff](docs/backend-141-production.md).

### Chrome Extension 1.0.0 — production release

- Approved stable release of Chrome 0.14.1, including connection-only location
  display. Production binaries are rebuilt with production API targets.
- Backend, website and other client deployments are unchanged. Exact-SHA website
  publication exclusion complements the existing installer exclusion for scoped
  HA artifact publication; all quality gates still run. See docs/chrome-100.md.

### Chrome Extension 0.14.1 — геолокация после подключения

- Тестовый контур: 0.14.0 → 0.14.1. Запросы локации домашнего экрана запускаются
  только после успешного подключения с подтверждённым IP. При ошибке, отключении
  и во время новой попытки оба блока локации скрыты, старые запросы отменяются.
- Production-выпуск согласован отдельно как Chrome 1.0.0. Backend для этой правки
  не изменяется. Проверки и координаты публикации — в PR и handoff.

### Chrome Extension 0.14.0 — локации и выборочная маршрутизация

- Только тестовый контур. Добавлена приглушённая подсказка первого подключения;
  после окончательной неудачи основная кнопка предлагает подключиться повторно.
- В режимах «выбранное» и «кроме выбранного» прямой и VPN-маршрут показываются
  в соответствующих блоках. Резервный геосервис и обработка недоступных данных
  согласованы с Android; сбой геолокации не отключает VPN.
- Исправлено игнорирование настройки автоматического выбора маршрута.
  Запасной маршрут разрешается согласно настройке после строгой проверки VPN;
  сама проверка никогда не использует прямой запасной маршрут.
- Реальную доступность сайтов и совместимость с Kaspersky проверяет владелец.
  См. [план ручной проверки и ограничения](docs/chrome-0140.md).

### Chrome Extension 0.13.2 — статусы способов подключения

- Только тестовый контур. Во время подготовки и проверки показывается способ
  подключения; при неудаче — его результат, затем следующая попытка. Убраны
  технические подписи подготовки и переключения.
- После исчерпания способов таймер и события прокси не запускают неудачный
  метод снова. Результат сохраняется после перезапуска фонового процесса;
  новая попытка начинается явно. Восстановление ранее рабочего соединения
  после временного сбоя сохранено.
- Добавлена проверка зашифрованного WireGuard-трафика через HTTP CONNECT с
  повторным соединением, без системного TUN. Реальная проверка WireGuard+
  ещё не завершена; эта запись не означает исправление удалённого подключения.
  См. [handoff](docs/chrome-0132.md).

### Backend 1.4.1 — сокращение задержек VPN API

- Только тестовый контур. Чтения сессии, пользователя и устройства объединены;
  описание VPN-сессии и проверка выходного IP требуют меньше обращений к БД.
- Проверки доступа, блокировки refresh/logout, квоты и схема БД не изменены.
  Добавлены интеграционные проверки количества запросов и отказа в доступе.
- Независимые записи активности выполняются параллельно с прежними таймаутами.

### Chrome Extension 0.13.1 / сайт 1.0.10 — выбор сервисов и оформление оплаты

- Только тестовый контур. Группировка сервисов фиксируется до сохранения;
  фоновое удаление доступа больше не выводит глобальное уведомление.
- Подготовка серверной сессии и проверка доступа ограничены отдельно, до 10 секунд
  на этап: подготовка больше не забирает время у проверки рабочего подключения.
  Подготовка и переключение способа обозначаются отдельно от проверки доступа.
  Возобновление native-подключения в фоне имеет такой же лимит проверки.
  Подтверждённый отказ при восстановлении отменённого запроса очищает журнал;
  неопределённый сетевой результат сохраняет его для безопасного повтора.
- DNS браузерного native-прокси параллельно использует TCP/DoH через VPN; холодная проверка
  доступа использует общий бюджет вместо прежнего обрыва запроса на 4 секундах.
  Проверка ожидаемого выходного IP остаётся обязательной.
- После подтверждённого закрытия сессии следующий способ не тратит время на
  повторное чтение текущей сессии; после перезапуска восстановление сохраняется.
  На главном экране это чтение заранее выполняется в фоне, без ожидания в UI;
  устаревший ответ после отмены или смены аккаунта не используется.
- Сайт принимает намерение оплаты из Chrome и продолжает существующую
  идемпотентную операцию без повторной кнопки «купить»; Android-переход сохранён.
- Живая проверка итогового подключения и публикация пока не завершены.
  См. [Chrome 0.13.1](docs/chrome-0131.md).

### Chrome Extension 0.13.0 — управление подключением и выбор сайтов

- Тестовый контур; backend 1.4.0 unchanged. Режим защиты отделён от ссылки
  выбора сервисов; выбранные логотипы видны на главном экране. Свой домен
  добавляется в отдельном окне с примерами и проверкой ввода.
- Подключённый способ показан рядом с кнопкой сброса запомненного приоритета.
  Подтверждение повторяет подбор, сохраняя отмеченные в настройках способы.
- Сетевые этапы одной попытки делят бюджет 20 секунд; убраны скрытые тройные
  попытки одного способа. Очистка между способами ограничена 8 секундами:
  неопределённый результат сохраняет журнал и не разрешает новую сессию.
- Проверка ожидаемого выходного IP не ослаблена. Ускорение перебора не является
  обещанием пропускной способности туннеля. Замеры и ограничения проверки:
  [Chrome 0.13.0](docs/chrome-0130.md).

### Chrome Extension 0.12.0 — подбор подключения и сервисов

- Тестовый контур; backend 1.4.0 unchanged. Первый подтверждённый ранее способ
  приоритетен, остальные идут парами: WireGuard → WireGuard+ → AmneziaWG →
  AmneziaWG+ и далее. Неотмеченные/недоступные способы не добавляются.
- Выбор сервисов раскрывается компактным списком с поиском, мультивыбором,
  локальными логотипами и исходным регистром названий. Группы и начальные списки
  соответствуют Android; сохранённый пользовательский выбор не перезаписывается.
- Shadowsocks 2022/+, SoftEther/+ и SSTP/+ сохранены: измеренное уменьшение ZIP
  при их удалении — 166 970 байт, меньше установленного владельцем порога 1 МБ.
- Подробности и проверка выпуска: [Chrome 0.12.0](docs/chrome-0120.md).

### Chrome Extension 0.11.1 — задержки действий и подтверждение поддержки

- Тестовый контур; backend 1.4.0 unchanged. Пользовательские действия прерывают
  фоновое обновление аккаунта, не отключая VPN. Открытие popup больше не прерывает
  начатую проверку туннеля; сохранение чекбоксов не ждёт сетевого обновления.
- Как в Android, готовность серверной сессии ограничена общими 15 секундами,
  а проверка выхода с одной повторной попыткой — общими 8 секундами (4 на запрос).
  Проверка IP и подтверждённая очистка сессий сохранены.
- После потерянного ответа POST поддержки автоматически проверяется статус того
  же обращения; письмо повторно не отправляется. Неопределённый результат сохраняет
  исходный журнал и вложения. Сетевая ошибка больше не утверждает сбой прокси
  при обычном обращении к API.
- Проверки и ограничения: [Chrome 0.11.1](docs/chrome-0111.md).

### Chrome Extension 0.11.0 — установка и выбор сайтов

- Тестовый контур: выбор сайтов на главном экране; способы подключения остаются
  только в расширенных настройках (чекбоксы и тумблер автоподбора);
  включающие и исключающие списки применяются в Chrome, DEMO сохраняет полный
  трафик. Выбранные сайты не переходят на прямое соединение при ошибке VPN.
- Подключение не ждёт фонового обновления аккаунта; удалены повторные запросы
  текущей/готовой сессии, проверка выхода ограничена 6 секундами для HTTPS и
  12 секундами для нативного транспорта с первоначальным handshake/DNS.
  После сетевого сбоя проверка повторяется один раз на той же сессии без
  повторного выделения сервера и без пропуска подтверждения IP выхода.
- Нативный прокси разрешает имена сайтов через защищённый IPv4 DNS, чтобы
  двухстековые домены не блокировались правилом IPv6 на сервере выхода.
- Общая установка готовит нативный компонент и постоянную папку расширения,
  автоматически определяет ID Chrome. Сохраняются WireGuard, WireGuard+ и
  остальные протоколы; XZ уменьшает пакет без изменения движка.
- Backend 1.4.0 unchanged. Ограничения установки распакованного расширения,
  старых дубликатов устройств и размера: [handoff](docs/chrome-0110.md).

### Chrome Extension 0.10.2 — responsive disconnect and compact packaging

- Тестовый контур: автоподбор перенесён с домашнего экрана в расширенные настройки
  и включается тумблером. При выключении остаётся один выбранный способ.
  Подключение показывает текущую попытку и переход после неудачи.
- Выход без подтверждающего диалога; локальный прокси отключается сразу.
  Ответы сервера и повторная очистка выполняются в фоне, незавершённый выход
  сохраняется между перезапусками и не возвращает авторизацию в интерфейс.
- Нативный Bridge хранится сжатым и проверяется при установке: все протоколы
  сохранены, распакованная папка расширения меньше. Backend 1.4.0 unchanged.
  [Изменения и ограничения](docs/chrome-responsive-0102.md).

### Chrome connection-method selection — 0.10.1 unchanged by owner request

- Тестовый контур: способы подключения выбираются чекбоксами, настройки
  сохраняются между открытиями браузера. При подключении расширение подбирает
  рабочий способ среди отмеченных, сохраняя выбранную страну и проверяя внешний IP.
- После сетевой ошибки следующая попытка начинается только после подтверждённого
  закрытия предыдущей сессии; ошибки доступа и квот прекращают перебор.
  Нативные способы требуют Chrome Bridge, без него доступен только HTTPS proxy.
  Backend остаётся 1.4.0; [подробности и приёмка](docs/chrome-method-selection.md).

### Chrome Extension 0.10.1 — quota and account fixes

- Тестовый контур: остаток времени обновляется каждую секунду по серверной квоте;
  учитываются активные устройства и повторное открытие окна.
- Убраны лишние пояснения в настройках HTTPS; инструкции нативных способов
  доступны по раскрытию. Проверка соединения возобновляется после обновления
  аккаунта без ожидания следующего фонового таймера.
- Зафиксирован ID расширения отдельно для test/production: следующие обновления
  из другой папки сохраняют устройство. Переход с прежнего ID и уже созданные
  дубликаты требуют отдельного переноса, описанного в
  [handoff](docs/chrome-account-0101.md). Backend остаётся 1.4.0.

### Chrome AUTO reachability follow-up — 0.10.0 / backend 1.4.0 unchanged

- Итоговая проверка: HTTPS-прокси и VLESS Reality подключились в реальном Chrome
  с подтверждённым внешним IP; Kaspersky оставлен без изменений. На US FREE узле
  включён HTTPS с публично доверенным IP-сертификатом и проверенным продлением.
  Backend сборки `2db4e04c`, run `46596531374/1`, установлен на обоих production
  серверах. WireGuard/AmneziaWG и relay на этой сети пока не прошли живую проверку.
- Продакшен: по отдельному разрешению владельца backend 1.4.0 перенесён с
  тестового контура на оба HA-сервера с сохранением исходного SHA/run/attempt.
- Продолжение исправления подключения: Chrome AUTO делает до трёх попыток,
  сохраняя блокирующий прокси между ними и ожидая подтверждённого удаления
  предыдущего соединения. Сервер предпочитает другой разрешённый узел после
  недавней непроверенной закрытой сессии этого устройства. Квоты и ограничения
  FREE/DEMO сохраняются; выбор страны и способов `+` не подменяется.
- Новый нативный профиль по умолчанию использует VLESS Reality без обязательного
  промежуточного узла; сохранённый выбор пользователя сохраняется.
  [Развёртывание и живая проверка](docs/chrome-native-0100.md).

### Production VPN verification after failover — version unchanged

- Продакшен, both HA data hosts: reconcile stopped or running containers with the
  approved Compose configuration before reporting application readiness. An old
  Timeweb container retained localhost-only forwarded-IP trust after promotion,
  causing new VPN egress verification to fail. Keep backend 1.2.0, Android 1.0.4,
  accepted images and schema unchanged. Add real Docker regression coverage and
  a production-only guard update playbook; see [handoff](infra/ha/vpn-failover-config.md).

### Chrome Extension — 0.10.0; backend — 1.4.0

- Тестовый контур: добавлен Windows-компонент Chrome Bridge с настоящими
  WireGuard/AmneziaWG/VLESS/VMess/Shadowsocks/Hysteria/SSTP/SoftEther и вариантами
  через промежуточный сервер. Он обслуживает только браузерный прокси; системные
  маршруты и Kaspersky не меняются. HTTPS-прокси сохраняется без установки.
- Постоянный ID компонента предотвращает новые дубли устройств при смене папки
  после первичной привязки. Отозванные устройства скрыты. Добавлены общий индикатор
  действий и рейтинги стран; проверка VPN не задерживает поддержку и не подменяет
  её ошибку отправки. Изменения схемы БД и других клиентов отсутствуют.
- Backend разрешает Chrome существующие VPN-протоколы с прежними проверками
  аккаунта, устройства, подписки и квот. Старые HTTPS-клиенты совместимы.
  Живая приёмка исправила запрос стран после входа с нативным способом:
  параметр `method=https_proxy` отправляется только для HTTPS-прокси.
  На главном экране ссылка способа подключения отделена от входа в аккаунт.
  [Установка, ограничения и проверка](docs/chrome-native-0100.md); реальная
  выкладка и VPN-выход подтверждаются отдельно по текущему артефакту.

### Chrome Extension — 0.9.0; backend — 1.3.0

- Тестовый контур: исправлен CSP для начального определения страны; кнопка
  подключения сразу меняется на отключение, добавлена анимация и отмена ожидающего
  подключения. Добавлены возврат из DEMO к авторизации, повтор OTP с таймером,
  скриншоты, диагностические логи и редактируемый email ответа в поддержке.
- BREAKING (Chrome до 1.0): удалены выборочная маршрутизация и прямой fallback.
  Переход: сохранённые настройки прежних версий игнорируются; применяется только
  защищённый прокси для всего обычного веб-трафика Chrome. Другие клиенты unchanged.
- Backend принимает отдельный ограниченный формат диагностики CHROME_EXTENSION
  через существующий support API; схема БД не меняется. Windows/Android совместимы.
  Реальная недоступность VPN-узла с текущего компьютера остаётся открытой, несмотря
  на успешный авторизованный probe с тестового хоста. См.
  [проверки, ограничения и публикацию](docs/chrome-flow-support.md).

### Chrome Extension — 0.8.1

- Тестовый контур: release completed proxy-authentication guard entries, preserve
  gateway/network/auth errors and validate OTP acceptance before code entry.
  Render uppercase FAQ using the existing synchronized nine-question catalogue.
  Backend and other clients unchanged. Live workstation-to-proxy timeout and
  Chrome's unexplained disable toggle remain open; see
  [diagnosis and acceptance](docs/chrome-connection-auth-fixes.md).

### Independent production ingress — version unchanged

- Продакшен и Тестовый контур: move the reachable public entry to 5.129.211.150,
  with independent SSH/WireGuard paths through both HA providers. Preserve
  real VPN client IPs, protected download routes and inner test listener settings
  across deploys. Backend, dashboard, clients and schema remain unchanged.
  See [deployment and acceptance](infra/ha/public-front.md).
  Preserve the owner's bindings ahead of CI-generated defaults; the first automatic
  test rollout exposed a port conflict, fixed without changing production's front.
  Share duplicate proxy health handlers to avoid false origin outages under
  concurrent checks; retain the existing readiness and fencing conditions.

### Website — 1.0.9

- Show a working localized logout button in the header after server-confirmed authentication, on public pages and in the account portal. Restore sign-in after logout/session expiry; failed logout retains session state. Backend and clients unchanged.


### Website Yandex.Metrika — version unchanged (1.0.8)

- Продакшен: add counter `114764646` alongside GTM with the supplied Webvisor,
  clickmap, link tracking and dataLayer settings on public pages. Account/payment
  screens and previews are excluded. A same-origin noscript fallback redirects
  to Yandex only on production. Extend CSP for the documented collector/viewer
  origins. Owner explicitly requested no version change; backend/clients/schema
  are unchanged. See [handoff](docs/website-yandex-metrika.md).

### Public website — 1.0.8

- Продакшен: connect the owner-supplied Google Tag Manager `GTM-WJ3FT55D`
  on all localized website pages; exclude local/test hosts from initialization.
  Permit Google Analytics transport in CSP without unsafe inline/eval execution.
  Backend and client versions are unchanged. See [handoff](docs/website-google-tag.md).

### Backend HTTP availability — dashboard 0.19.0

- Продакшен: restore the previous HTTPS forwarding address after Android could
  not reach the new public ingress. Keep the active Netcup backend and replicated
  data unchanged; document both required ingress hosts and mobile-network
  acceptance before another DNS cutover. Correct the trusted proxy chain so VPN
  egress verification sees the VPN node instead of the internal proxy; test
  spoof rejection. All application versions unchanged.

- Продакшен и Тестовый контур: completed the working PostgreSQL/Valkey migration,
  independent public ingress and production monitoring. All 52 tables, 1,142,401
  rows, two sequences and four cache keys matched the frozen source and replica.
  A full production Timeweb VPS shutdown recovered authenticated HTTPS on Netcup
  in 24.781 seconds; session/refresh continuity, new writes and replica rejoin passed.
  Keep the former primary inactive, reject deployment on retired hosts and publish
  the explicit automation setting. Same task: backend 1.2.0/dashboard 0.19.0,
  client versions unchanged. See [current evidence](infra/ha/operations-evidence.md).
  Testing downloads use two private HTTPS relays when the edge cannot reach the
  test network directly; authentication and accepted client artifacts are preserved.

- Тестовый контур: execution retry succeeded after the owner reported restriction
  removal. Verified graceful primary loss, watchdog-triggered candidate reboot,
  replica rejoin, authenticated HTTP/refresh continuity and Valkey value survival.
  These earlier synthetic tests preceded the production cutover recorded above.

- Тестовый контур и подготовка Продакшена: validate binary-safe Valkey migration
  with atomic value/absolute-expiry capture, expired-key skipping and empty-target
  safeguards. Real isolated Valkey acceptance passed before the subsequent working
  transfer. Same HA task; all component versions unchanged.

- Тестовый контур и подготовка Продакшена: isolate production HTTP histories and
  incident baselines, reject cross-scope evidence, and stage API/site probes over
  WireGuard without copied origin-certificate dependencies. Report unhealthy
  replication and stale offsite verification. Same HA task; versions unchanged.

- Correct idle API accounting using fresh healthy-replica evidence; retain old
  failures, show waiting separately, align GMT+3 date markers and explain filters.
  Same HA task, version unchanged. Prepare explicitly scoped production
  backup jobs; synthetic copies cannot satisfy production backup health.

- Тестовый контур: dashboard 0.18.1 → 0.19.0 adds separate primary/reserve hourly
  histories for website and application API requests, synthetic checks, latency,
  coverage and stale-data warnings. Empty hours remain unknown; idle reserves do
  not acquire fabricated uptime. Backend 1.2.0 and client versions are unchanged.
- Prepare private HTTP aggregates, certificate-verified origin probes and a
  protected read-only dashboard route. Request paths, headers, addresses and bodies
  are excluded from the observation log. No business schema migration.
- Тестовый контур: per-origin/edge collectors, private HTTPS and the accepted
  backend image are installed; application activation follows the candidate
  PostgreSQL owner and Valkey role. Only synthetic data and disabled external
  actions are used. The page explicitly distinguishes rehearsal evidence.
- Продакшен: dashboard 0.19.0 and regular private snapshot delivery are published.
  Encrypted offsite backups, synthetic restore, persistent incident events and
  SMTP notification are verified; independent private ingress serves candidate API/site.
  These earlier candidate checks preceded the production cutover above. See the
  [contract, validation and handoff](infra/ha/http-monitoring.md).

### HA authority candidate — version unchanged

- Продакшен: preserve existing fleet-key restrictions while allowing the approved
  HA source hosts; direct read-only inspection of all nine VPN nodes passes from
  both accepted-image containers. No VPN session or node configuration changes.

- Тестовый контур: run the complete API/fleet/analytics service set only on the
  synthetic writer; guard readiness requires every service and healthy API.
  Verify an independent existing-test PostgreSQL/Valkey path to the new hosts.
- Продакшен: stage the accepted application settings on both providers and the
  public edge configuration with existing routes, authentication and automatic
  TLS. Validate offline without importing data or activating production services.
  Backend 1.2.0 and dashboard 0.19.0 are unchanged for this continuing HA task.
- Тестовый контур: prepare a three-member private mTLS quorum and a Patroni-managed
  PostgreSQL pair on the approved new hosts. Synchronous streaming and a synthetic
  replicated write were observed; Valkey/application ownership follows Patroni.
- Earlier production preparation: historical fault-test
  requests were rejected with `blocked by policy`; the owner-reported removal
  was confirmed by successful isolated tests on 2026-11-29. Production readiness
  was not claimed by those earlier synthetic checks. The owner
  requested a final real-application test with the entire active primary stopped,
  after the implementation, isolated tests and verified cutover are complete.
  See [implemented boundary, evidence and remaining work](infra/ha/README.md).

### Backend deployment scope selection — version unchanged

- Тестовый контур и Продакшен: before each subsequent backend update, require
  the owner's choice between primary only, both production hosts, primary to
  standby transfer, test only, or promotion from test to primary. Version approval
  does not select deployment targets. Existing authorized HA work keeps its scope.
- Application mirroring must respect that choice independently of business-data
  replication; documenting the rule does not change existing live timers.
  See [deployment scope and verification](docs/production-standby.md#owner-selection-before-future-backend-updates).

### Independent database rehearsal — version unchanged

- Тестовый контур: prepare self-managed PostgreSQL/Valkey on two newly approved
  Timeweb/Netcup hosts, with encrypted replication, read-only replicas and isolated
  failure/restore checks. Existing production storage and routes remain active.
- No application/schema/version changes or production cutover. See the
  [placement, checks and migration handoff](docs/self-managed-data-rehearsal.md).

### netcup-de-002 PREMIUM enrollment — version unchanged

- Продакшен и Тестовый контур: подключён Netcup-узел в Нюрнберге
  `62.83.148.70`, Premium/Platinum, с выбранным владельцем лимитом 10 подключений.
- После согласованной переустановки на Ubuntu 24.04 настроены WireGuard,
  managed-протоколы и HTTPS-прокси с доверенным IP-сертификатом и автопродлением.
- Версии приложений, API и схема БД не изменены. Подробности, реальные проверки
  и идентичность сборок: [handoff](docs/netcup-de-002-enrollment.md).

### Website header and copy — 1.0.7

- Remove the general launch notice, use a comma between headline clauses in all six languages and preserve
  Android, Windows, Chrome, TV, iOS, macOS and Linux casing in platform labels.
- Add localized header sign-in to the existing email OTP/subscription portal;
  retain authenticated sessions and responsive navigation across six languages.
- Preserve the published 1.0.6 indexing and webmaster verification changes.
  Backend, clients and platform availability are unchanged. See
  [scope, validation and publication handoff](docs/website-header-copy.md).

### Public website indexing — website 1.0.6

- Продакшен: website 1.0.5 → 1.0.6, approved by the owner. Backend and clients
  unchanged; no API, billing, authentication or database changes.
- Allow indexing of 36 public localized homepage, Android and legal pages on
  prettylisavpn.com. Generate sitemap.xml and self-canonical URLs; retain noindex
  for account, payment, upcoming-platform and operational pages.
- Keep preview/test hosts excluded through robots.txt and HTTP headers. Preserve
  the public-file allowlist and existing private dashboard boundary.
- Include the owner-supplied Yandex Webmaster HTML verification file in website
  builds and allow its exact GET/HEAD path through Caddy; keep it out of the sitemap.
- Synchronize the approved website build and proxy routes with the test environment
  while preserving the test domain's indexing exclusion and isolated configuration.
- See [indexing and webmaster setup](docs/website-indexing.md) for publication,
  verification and the remaining account-owned Search Console/Webmaster steps.

### Per-device app version history — backend 1.2.0

- Продакшен, затем Тестовый контур. Backend 1.1.1 → 1.2.0; clients, website and
  managed engine unchanged. Migration 0060 adds `device_app_version_history`.
- Preserve observed versions per device/user/platform with UTC `valid_from_dt`,
  exclusive `valid_to_dt` (NULL for last known version), and `last_observed_dt`.
  Capture intra-day changes and downgrades; repeated versions extend observation
  freshness without new intervals. Device locks serialize concurrent writes;
  stale/equal-time observations and missing/invalid metadata cannot regress history.
- Existing daily analytics and authenticated API contracts remain compatible.
  No inferred historical backfill, browsing data, new public endpoint or client release.
- See [history semantics and release handoff](docs/device-version-history.md).

### Fresh checkout navigation — Android 1.0.4, backend 1.1.1, website 1.0.5

- Продакшен, затем Тестовый контур. Android 1.0.3/code78 → 1.0.4/code79,
  backend 1.1.0 → 1.1.1, website 1.0.4 → 1.0.5; engine/other clients unchanged.
- Buy/Renew and reminder Pay create a fresh checkout for each explicit purchase.
  Recover uncertain requests with their original UUID before replacing an unpaid
  receipt; never navigate to the recovered old link on a fresh purchase action.
- Status reads and browser refresh do not reopen provider links. Superseded
  operation URLs are withheld, including idempotent replay; late confirmed
  receipts still settle exactly once. No refund API or schema change.
- Remove Android's separate old-payment action and pending-operation explanation.
  Keep ordinary payment labels and region rules; cancellation changes deferred.
- See [implementation and release evidence](docs/fresh-checkout-111.md).

### Payment retry and subscription reminders — backend 1.1.0, Android 1.0.3, website 1.0.4

- Продакшен, затем Тестовый контур. Android 1.0.2/code77 → 1.0.3/code78;
  backend 1.0.4 → 1.1.0; website 1.0.3 → 1.0.4. Other clients/engine unchanged.
- Keep Buy/Renew available for an unpaid operation; explicit retry verifies the
  old receipt before creating a fresh transaction. Locally replaced transactions
  remain reconcilable; each confirmed payment adds its own calendar month once.
  Unknown create outcomes retain their original idempotency key. Migration 0058.
- Enable payment and show RUB only for Russian language OR initial Russia;
  otherwise show USD and disable purchase. Preserve the original direct country.
- Bright app-return buttons, automatic verified-result return, stale-journal
  recovery; no provider name on payment buttons. Remove “platega test”. Windows
  and Chrome website downloads become “Soon”; Android remains available.
- Three branded renewal emails from payments@prettylisavpn.com: 24 hours and
  6 hours before expiry, then 1 hour after. Migration 0059 preserves old DAY
  notices; period/stage deduplication and current-period checks suppress stale mail.
- Calendar-month settlement preserves hour/minute/second and remaining paid time.
  See [implementation, acceptance and rollout](docs/payment-retry-reminders-110.md).

### Scoped payment diagnostics — backend 1.0.4

- Продакшен and Тестовый контур: backend 1.0.3 → 1.0.4; website 1.0.3 and
  Android 1.0.2/code77 unchanged. Payment behavior and schema unchanged.
- Add server-only, expiring account-scoped Platega request/response diagnostics.
  Mask secrets, customer data and checkout capabilities before private storage;
  cap retention/volume and isolate diagnostic failures from payment processing.
- Include authenticated one-time callback results; no browser traffic capture.
  See [scope, activation and acceptance](docs/platega-payment-trace-104.md).

### Documented Platega redirects — backend / website 1.0.3

- Продакшен and Тестовый контур: backend/site 1.0.2 → 1.0.3; Android remains
  1.0.2/code77, other clients and engine unchanged.
- Use the documented `https://api.payplatform.cc` API origin. Forward only the
  exact HTTPS `redirect` from authenticated POST creation; accept provider-chosen
  checkout domains without rewriting paths, tokens or query ordering.
- Remove guessed checkout links from GET `payformSuccessUrl` and subscription IDs.
  Migration 0057 records POST provenance and hides legacy unproven links while
  retaining payment identities, request fences, callbacks and paid entitlements.
- Missing links never authorize another charge. Browser security warnings remain
  enforced. See [handoff and contract audit](docs/platega-documented-checkout-103.md).

### Platega checkout host recovery — backend / website 1.0.2

- Production and testing: backend/site 1.0.1 → 1.0.2. Android 1.0.2/code77,
  managed engine 0.9.2 and other clients remain unchanged.
- Accept the exact `platigate.net` checkout origin returned by the authenticated
  provider API. Recover its query-based form only for matching transaction and
  merchant IDs; reject lookalike hosts, unsafe origins and extra query parameters.
- Preserve existing payment IDs, pending recovery and server-owned settlement.
  The website can now follow this provider link without blocking on preparation.
- Verification and actual deployment/phone evidence are tracked in
  [the checkout host handoff](docs/platega-checkout-host-102.md).

### Direct Android checkout — Android 1.0.2 / backend 1.0.1 / website 1.0.1

- Production first, then synchronize testing after publication and PR merge, as
  explicitly requested. Other clients and managed engine 0.9.2 remain unchanged.
- Android 1.0.1/code76 → 1.0.2/code77: active Premium shows Renew, other plans Buy;
  an explicit purchase opens automatic hosted checkout. Verified return navigation
  opens Subscription and reloads server-owned access without trusting URL status.
- Backend/site 1.0.0 → 1.0.1: accept the current payment.platega.com checkout host,
  recover its transaction/merchant-bound form, and retain creation IDs when links
  are missing or unsafe. Unknown outcomes never authorize a second payment.
- Website prepares the same operation for at most 30 seconds, preserves recovery
  on refresh, and offers Android return (5-second automatic attempt on errors).
  Confirmation remains asynchronous and grants a calendar month only once.
- Exact build/deployment evidence and manual acceptance are tracked in
  [the checkout handoff](docs/android-direct-checkout-102.md).

### Production parity fixes — Android 1.0.1 / website 1.0.0 / backend 1.0.0

- Android 1.0.0/code75 → 1.0.1/code76: preserve the Gson routing protocol in R8
  releases. Obfuscated routing fields made managed methods (including routed
  WireGuard) fail before a working tunnel could be verified. Keep bounded fallback.
- Explicit same-phone replacement removes a duplicate registered Android slot,
  preserves the current session and remembers the old installation for future
  logins. Never infer physical identity from model/name. Backend migration 0056
  preserves retired rows/history and uses existing session revocation/VPN cleanup.
- Website 0.9.0 → 1.0.0 promotes the tested subscription portal to production;
  backend 0.56.0 → the already approved 1.0.0 brings renewal/cancellation contracts.
  Paid dates, immutable prices and existing provider operations are preserved.
- Local diagnostics add fixed HTTP method/operation labels and header timing;
  no URLs, parameters, bodies, credentials or browsing traffic. An explicitly
  invoked, same-certificate test harness exports the bounded journal for USB QA.
- Engine stays 0.9.2; other client versions unchanged. Actual CI, signed builds,
  device results and both runtime deployments are tracked in
  [the production parity handoff](docs/android-production-101.md).

### Production preparation — Android 1.0.0 / backend 1.0.0

- Owner-selected versions: Android 0.34.0/code74 → 1.0.0/code75; backend 0.56.0 →
  1.0.0; managed engine remains 0.9.2, other clients/site unchanged.
- Preserve the legacy Android DEMO principal through an authenticated immutable
  signing-identity alias (migration 0055), with no quota refund/reset. Competing or
  already-owned targets fail closed; retries reuse the same binding.
- Add a certificate-restricted hash-only bridge to the `.dev` transition build;
  release binds the new identity before persisting DEMO credentials. Existing email
  accounts, preferences and selected services are preserved.
- Exercise optimized release Gson/native bindings on an isolated emulator without
  publishing plaintext production APKs or exporting the permanent signing key.
- **Rollback constraint:** after alias activation all shared-data API hosts must
  remain alias-aware. Actual rollout, final APK identity and manual acceptance are
  tracked in [the 1.0.0 handoff](docs/android-production-100.md).

### Private production candidate preparation — Android 0.34.0 / code 74

- Android 0.33.1/code 73 → 0.34.0/code 74; other components unchanged.
- Release uses production API/website origins, requires a private PKCS12 identity,
  and rejects missing credentials and the repository's public debug certificate.
- Enable R8/resource shrinking with Gson model and gomobile JNI keep rules;
  preserve all four ABI outputs and six product languages. Signed arm64 release
  comparison: 22.911 → 16.741 MiB (26.93%); optimized release device acceptance pending.
- Bound initial tunnel verification to eight seconds across retries, with cancellable
  response reads instead of two blocking 25-second probes. Shorten provisioning,
  initial WireGuard handshake and VPN-network waits; retain egress validation and
  confirmed cleanup before advancing to the next method.
- **BREAKING:** release package `com.prettylisavpn.android` is a separate installation
  from legacy `.dev`. Existing DEMO identity migration and production billing parity
  remain blockers; no automatic data migration or public publication is claimed.
- PR #137 merged and Android 0.34.0/code74 published to the testing dashboard from
  `d8e082ed6d4db480c683730cb31f29c7c5ea2b51`, CI 45775311224/1. Production candidate
  signed and delivered locally for manual acceptance; production downloads/backend unchanged.
- [Private candidate handoff](docs/android-production-candidate.md) records signatures,
  sizes, complete CI, feature matrix and remaining DEMO/backend migration work.

### Android Private DNS и начальные исключения — Android 0.33.1 / engine 0.9.2

- Android больше не объявляет неподдерживаемый IPv6 в управляемом туннеле.
  Системная блокировка семейства сохраняется; браузер может перейти на IPv4,
  когда защищённый DNS возвращает AAAA. Настройки DNS телефона не меняются.
- Managed engine отклоняет IPv6 TCP до SYN-ACK вместо последующего закрытия
  уже принятого соединения; IPv4 и остальные пользователи пакетного стека сохранены.
- Новые настройки «Кроме выбранного»: ВКонтакте, Госуслуги, Дзен, Одноклассники,
  Почта Mail.ru, Яндекс, MAX, Ozon, Rutube, Wildberries. Существующие списки сохранены.
- Тестовый контур. Согласованные PATCH: Android 0.33.0/code72 → 0.33.1/code73,
  engine 0.9.1 → 0.9.2; backend/API/схема и версии остальных клиентов без изменений.
  [Диагностика и границы проверки](docs/android-selected-direct.md).

### Управление подпиской — backend 0.56.0 / сайт 0.9.0 / клиенты

- Текущая подписка, дата окончания, оставшиеся дни и продление собраны в верхней
  карточке. Для платного доступа убраны рекламная карточка Premium и «изменить подписку».
- Красная кнопка отмены ведёт к подтверждению в общем кабинете. Отмена сохраняет
  оплаченный срок, прекращает напоминания, включая очередь, и показывает «купить».
- Android 0.33.0 (72), Windows 0.34.0, Chrome 0.8.0, iOS 0.9.0, macOS 0.8.0.
  Тестовый контур; схема 0054 без изменений.
  [Совместимость и проверки](docs/subscription-controls.md).

### Android selective routing repair — Android 0.32.1 / managed engine 0.9.1

- Preserve the application's real IP when a sniffed TLS name is used only to
  select the automatic route; keep physical DNS for actual domain destinations.
- Restore the original UDP source endpoint after WireGuard/FakeDNS resolution,
  including the Amnezia adapter, so connected UDP/QUIC sockets can accept replies.
- Owner-approved PATCH versions: Android 0.32.0/code70 → 0.32.1/code71;
  managed engine 0.9.0 → 0.9.1. Backend/API/schema and other client versions unchanged.
- Test contour; existing service lists and accounts are preserved. Ozon's HTTP
  block is documented separately from transport failures. No deployment or phone
  retest is claimed. [Diagnosis and acceptance plan](docs/android-routing-diagnostics.md).

### Premium после подтверждённой покупки — backend 0.55.2

- Покупка и продление включают Premium также для аккаунта с ручным Platinum.
  Сохранённый остаток доступа не теряется; оплаченный месяц добавляется один раз.
- Ожидание, отмена платежа и отмена автопродления не меняют Platinum.
  Правило согласовано для разовой оплаты и существующих recurring операций.
- Тестовый контур; сайт, клиенты и схема 0054 без изменений.
  [Проверки и исправление ранее оплаченного аккаунта](docs/premium-after-purchase.md).

### Переход на оплату Platega — backend 0.55.1 / сайт 0.8.1

- Добавлен актуальный платёжный домен `payplatega.com`. Потерянная ссылка
  восстанавливается для той же транзакции без повторного создания платежа.
- До открытия Platega отображается подготовка оплаты; ожидание подтверждения —
  после возврата. Убраны подписи о разовой оплате и повторной покупке через месяц.
- Только тестовый контур; схема 0054 и версии native-клиентов не меняются.
  [Проверки и ограничения восстановления](docs/platega-checkout-redirect.md).

### Разовая оплата месяца Platega — backend 0.55.0 / сайт 0.8.0

- Русский язык приложения или исходная страна Россия автоматически выбирают
  СБП/Platega; для остальных случаев оплата пока недоступна. Контекст передают
  Windows 0.33.0, Android 0.32.0 (70), Chrome 0.7.0, iOS 0.8.0 и macOS 0.7.0.
- Проверенная разовая транзакция выдаёт месяц Premium. Продление сохраняет
  остаток; за 24 часа до конца worker отправляет письмо со ссылкой на новую
  оплату. Без оплаты эффективный тариф возвращается на Free.
- Добавлены migration 0054, защита от повторного создания платежа, scoped
  renewal link и durable email retries. Прежние recurring операции совместимы.
  Автосписание не включается; текущее включение — только в тестовом контуре.
- [Версии, проверки и операционный handoff](docs/platega-monthly-payments.md).
### Автоподбор маршрута — все реализованные клиенты

- Отдельная настройка в расширенных настройках, включённая по умолчанию:
  при сетевом отказе попробовать
  противоположный маршрут VPN/напрямую. Явно показано раскрытие обычного IP.
- Три основных режима сохранены; iOS, macOS и Chrome получают выбор сервисов
  и масок. DEMO сохраняет полный основной режим.
- Начальный обмен повторяется с ограничениями, без воспроизведения отправленных
  форм, платежей и уже начатых ответов. Проверки VPN остаются строгими.
- Android 0.31.0 / code 69, Windows 0.32.0, iOS 0.7.0, macOS 0.6.0,
  Chrome 0.6.0, engine 0.9.0. Backend/dashboard — version unchanged.
- Общий FAQ объясняет основные и резервные маршруты, выбор сервисов на Apple/Chrome
  и выключение автоподбора. Публичный сайт 0.7.3 → 0.7.4 (согласованный PATCH).
- [Критерии, ограничения платформ и handoff](docs/adaptive-routing.md).

### Общие сервисы и скачивание по контурам — backend 0.54.6 / dashboard 0.18.1

- Восстановлена SMTP-доставка обращений тестового контура; deploy требует пароль поддержки на обоих серверах.
- Общая БД и сервисы позволяют двум API использовать одинаковые аккаунты, настройки и worker-роль; прежний изолированный consumer несовместим с этим режимом.
- Dashboard отдельно показывает текущие продакшен- и тестовые установщики с исходниками и честными отметками неподписанных Apple-сборок.
- Android 0.30.9 и остальные клиенты без изменений. [Конфигурация и проверка](docs/shared-control-plane.md).

### Прямой DNS Android — Android 0.30.9 / managed engine 0.8.4

- Сайты с прямым маршрутом могут использовать DNS текущей Wi-Fi или мобильной сети,
  даже если внешние DNS-резолверы недоступны. DNS выбранных VPN-сайтов остаётся внутри туннеля.
- Интеграционный тест движка воспроизводит отказ конфигурации 0.30.8 и проверяет HTTP по прямому маршруту с DNS физической сети.
- [Сравнение версий и проверка](docs/split-routing.md#dns-физической-сети-на-android).

### Сессия и стабильность VPN на Android — Android 0.30.8 / managed engine 0.8.3

- Восстанавливать авторизацию после потерянного ответа на обновление токена.
- Показывать «Подключить», пока VPN выключен после входа. Первое нажатие дожидается очистки старой аренды.
- Проверять туннель сразу после выхода из Doze и сохранять его при временных ошибках API.
- Сохранять прямой доступ к сайтам вне списка в режиме разделения трафика при сбое основного DNS.
- [Авторизация](docs/android-auth-session.md#сессия-и-безопасность) · [Сон и восстановление](docs/android-sleep-stability.md#android-0308--восстановление-сессии-и-туннеля) · [Разделение трафика](docs/split-routing.md#резервирование-dns-для-прямого-маршрута)

### Android split-routing DNS — Android 0.30.7 / managed engine 0.8.2

- Use direct encrypted DNS for Android sites routed outside the tunnel, with VPN DNS
  as a fallback for those sites only. Selected VPN domains and verification origins
  continue using VPN DNS.
- [Routing and validation](docs/split-routing.md#dns-для-прямого-маршрута-на-android).

### Restore recurring website payments — website 0.7.3 / backend 0.54.5

- Test environment: restore direct same-tab monthly SBP checkout after the rollback,
  with inline unchecked recurring consent and no one-off payment fallback.
- Send hosted-form return URLs with the operation UUID. Recover the authoritative
  result after refresh/login: success for confirmed payment, failure for failed or
  cancelled operations, continued verification for unknown outcomes.
- Wait for unresolved receipts before treating a subscription failure as terminal.
  Keep the merchant callback, durable creation fences and manual Platinum intact.
- Isolate website browser acceptance from client packaging/publication. Client
  sources/versions and production are unchanged. [Handoff](docs/website-recurring-restore.md).

### Split routing in test builds — Android 0.30.6 / Windows 0.31.6 / managed engine 0.8.1

- Send the test API's tunnel verification through the VPN in both split modes,
  including when the API hostname is explicitly selected for exclusion.
- See [split-routing behavior and verification](docs/split-routing.md#проверка-подключения-в-тестовых-сборках).

### Test access to the real fleet — backend 0.54.4

- Restore latest backend 0.54.3 as the owner-selected base and fix test VPN access
  through restricted customer grants on the existing real nodes. Client versions
  retain the Android 0.30.2 rollback baseline; schema and API contracts are unchanged.
- Separate test address/port ranges and node ownership journals, consume actual owner
  monitoring with bounded freshness, and reject fleet administration from the test
  controller. Preserve account databases, production sessions and separate credentials.
- Deployment and actual acceptance: [shared fleet handoff](docs/shared-real-fleet.md).

### Test rollback — Android 0.30.2 project baseline

- Restored the owner-selected `b90d9685` product baseline: Android 0.30.2/code 61,
  Windows 0.31.2, backend 0.53.0, Chrome 0.5.1, iOS 0.6.1, macOS 0.5.1 and
  website 0.7.1. Later product changes are reverted with their corresponding tests.
- Retained current environment isolation, CI/publishers and deployment safeguards;
  only the test environment is authorized for deployment. Database schema 0053,
  business records and production remain unchanged. These rebuilt test artifacts
  retain their actual new provenance; original artifacts and release tags are preserved.
- Scope, compatibility and acceptance evidence: [rollback handoff](docs/rollback-android-0302.md).

### Restore production dashboard client downloads — version unchanged

- Restore the private dashboard's authenticated local installer catalog and remove
  its automatic test-server proxy. Keep development artifacts on the test server.

### Android offline disconnect — 0.30.5

- Open the app while VPN startup recovery runs. An unavailable VPN API no longer
  shows a connection error before the user connects.
- Show the VPN as disconnected after local shutdown and bound server cleanup.
  An unconfirmed server session must be cleared before a new tunnel starts.

### United Kingdom PREMIUM node — infrastructure, version unchanged

- Enroll `ishost-uk-001` (`38.180.140.18`, GB) in the owner-designated production
  fleet for Premium/Platinum, with WireGuard, managed transports and the
  browser-only HTTPS proxy. Keep FREE/DEMO excluded and start with a conservative
  ten-lease admission limit for this 1 GiB VPS.
- See [enrollment evidence](docs/ishost-uk-001-enrollment.md).

### Website-only production publication — version unchanged

- Allow one exact release SHA to exclude production installer publication while
  keeping every client quality/build check and the normal testing channel. This
  supports the owner's recurring-payment website release without updating apps.
- See the [publication selector](docs/test-environment.md#publication-and-rollback-checklist).

### Preserve VPN deployment configuration — version unchanged

- Persist server-owned configuration paths in release/canonical env files so a
  later backend recreation retains fleet and VPN settings without shell exports.
- Require previously present configuration files and verify running backend/worker
  settings after deployment; health/readiness alone cannot detect disabled VPN.
- Restore the existing backend image and confirm Windows/Android disconnect and
  reconnect, including server cleanup and verified new leases. Infrastructure only;
  no application, client or schema changes. See [recovery handoff](docs/vpn-deployment-config-recovery.md).

### Production standby preparation — version unchanged

- Stage verified copies of the primary's actual runtime images, configuration,
  active website, dashboard and client downloads on `130.0.234.51` every minute.
  Keep the standby application stopped and preserve the single PostgreSQL/Valkey.
- Add restricted transfer, integrity checks, snapshot retention, Ansible setup
  and CI. Require future deployments to verify both servers.
- Automatic traffic takeover is **not enabled**: independent protected access to
  the existing private Valkey is unresolved. See [evidence and remaining
  requirements](docs/production-standby.md).

### Windows server outage disconnection — 0.31.4

- Show «ОТКЛЮЧЕНО» as soon as native shutdown succeeds, independently of remote
  session removal. Explain server connectivity failures instead of leaving the
  Disconnect button or a generic cleanup failure after local shutdown.
- Stop on the first failed health check of an established connection; retain
  unconfirmed remote grants and require cleanup before reconnect/fallback.
  Failed local shutdown still requires retry and never claims disconnection.
- Keep Autopilot/country browsing available without a wait cursor during loading,
  active connections and outages. Show unavailable countries and a saved catalog
  with explicitly unknown availability; preserve selection and plan restrictions.
- See [behavior, compatibility and validation handoff](docs/windows-offline-disconnect.md).

### Direct recurring checkout — website 0.7.2 / backend 0.54.2

- Put monthly consent on the offer and open Platega in the same tab immediately
  after Pay; remove confirmation and unavailable-page detours. Preserve recovery
  and prevent redirect loops when returning from the provider.
- Settle explicit creation validation failures without endless PENDING, retain
  unknown-outcome fences, and preserve manual Platinum on confirmed purchases.
- Remove the unused one-off Platega payment-link transport. Only monthly recurring
  SBP checkout remains. Client versions and prices are unchanged.
- See [scope, merchant findings and validation](docs/website-direct-checkout.md).

### Platega website activation — backend 0.54.1

- Record server-only merchant configuration, successful read-only API checks and
  the first website billing acceptance operation. Keep purchases disabled while
  its provider outcome remains unknown; preserve the original creation fence,
  FREE access and manual Platinum. Website/client versions, prices and schema
  remain unchanged.
- Allow provider creation and verification to finish within a 20-second worker
  deadline, below the 30-second lease. Retain redacted HTTP error identifiers and
  timeout diagnostics without request bodies, credentials or payment URLs.
- See [activation evidence and continuation](docs/platega-live-acceptance.md).

### Isolated development and publication — backend 0.54.3 / client PATCH updates

- Prepare a separate test copy on `5.129.211.150` with its own PostgreSQL/Valkey,
  test website/API domains and independent credentials. Keep production node
  management, live payments and support retries inactive in the clone.
- Route `develop` deployments and its client API/portal/probe targets to testing;
  reserve `main` for owner-requested production publication after choosing versions.
  Preserve public installers while private dashboard downloads follow test builds.
- Backend 0.54.2 → 0.54.3; Windows 0.31.4 → 0.31.5; Android 0.30.3 → 0.30.4/code 63;
  Chrome 0.5.2 → 0.5.3; iOS 0.6.2 → 0.6.3; macOS 0.5.2 → 0.5.3. Schema remains
  0053; website 0.7.2 from #115 is retained. No automatic client updater or shared test VPN node.
- Validate artifact API origins against the destination; retain exact SHA/run/attempt,
  corresponding sources and unsigned Apple labels. Atomically publish static website
  files only after a compatible backend is ready. See
  [environment inventory and promotion rules](docs/test-environment.md).

### Premium location visibility — backend 0.54.0 / client PATCH updates

- Keep Premium-only countries visible to FREE and DEMO with blurred labels and
  a readable Premium explanation, while preventing selection. Preserve FREE
  country access, DEMO AUTO and existing registration transitions.
- Add an opt-in catalog field without changing legacy responses or VPN admission.
  Update Windows 0.31.3, Android 0.30.3/code 62, Chrome 0.5.2, iOS 0.6.2 and macOS
  0.5.2. See [contract and validation handoff](docs/premium-location-visibility.md).
- Gate client publication on the matching healthy backend so the API is deployed
  first; this CI release-order follow-up leaves product versions unchanged.

### Japan PREMIUM node — infrastructure, version unchanged

- Add `ishost-jp-001` (`38.180.7.144`, JP) for Premium/Platinum with the
  owner-requested twenty-lease admission limit. Upgrade its existing Ubuntu 22.04
  installation to Ubuntu 24.04 with owner authorization and repair the image's stale GRUB disk
  reference before reboot. See [enrollment evidence](docs/ishost-jp-001-enrollment.md).
- Verify WireGuard, managed transports, direct browser-proxy egress, tariff
  restrictions and test-access cleanup; enable scheduled checks and IP-certificate renewal.

### Germany PREMIUM node — infrastructure, version unchanged

- Enroll `digocean-de-001` (`201.79.12.109`, DE) for Premium/Platinum with
  WireGuard, managed transports and the browser-only HTTPS proxy. Preserve the
  separate German FREE exit and use a conservative five-lease admission limit
  for this 512 MiB VPS. See [enrollment evidence](docs/digocean-de-001-enrollment.md).

### Austria PREMIUM node — infrastructure, version unchanged

- Enroll `netcup-aut-001` (`89.58.16.22`, AT) for Premium/Platinum with
  WireGuard, managed transports and the browser-only HTTPS proxy. Free and DEMO
  remain excluded. Enable recurring health checks and automatic IP-certificate renewal.
- Verify protocol traffic, paid/free selection, direct workstation proxy egress
  and test-access cleanup. See [enrollment evidence](docs/netcup-aut-001-enrollment.md).

### Website-owned checkout — Windows 0.31.1 / Android 0.30.1

- Buy, renew and subscription management open the website for every provider mode.
  Remove native payment selection and confirmation; retain account summaries and
  recovery of previously pending operations without starting another payment.
- DEMO Buy opens the public account page without ending the guest VPN session.
  Registered accounts use the existing single-use web handoff. Apple and Chrome
  already use that flow and keep their versions. See [handoff](docs/client-purchase-website.md).

### Public website — 0.7.0

- Replace the payment-success preview with a dedicated payment-unavailable page
  after Pay, promising an email when payments become available. Use all six
  languages without demonstration wording; retain Back/Home navigation.
- Preserve authentication, selected currency and pending-operation recovery.
  Old preview links resolve to the new page. No payment or subscription is
  created by unavailable checkout. See [handoff](docs/website-payment-unavailable.md).

### Public website — 0.6.4

- Add matching plan emoji to the account's current-plan badge: Platinum 💎,
  Premium ⭐, Free 🕊️ and Demo ⏳.
- Show bundled language flags beside the current language and every menu option,
  reusing the existing Chrome SVG assets and license. Routes and billing are unchanged.
- See [handoff](docs/website-plan-emojis-language-flags.md).

### Report tariff multiselect — backend 0.53.0 / dashboard 0.18.0

- Replace the single tariff selector with checkboxes on all five report pages.
  Select multiple tariffs, all tariffs or an explicit empty set; preserve the
  selection in links, reloads and minute refresh.
- Aggregate the selected observations together before account deduplication and
  speed thresholds. Keep daily shares, legacy single-tariff requests and shared
  synthetic checks correct. No database migration or client changes. See
  [handoff](docs/report-tariff-multiselect.md).

### Public website — 0.6.3

- Rename the homepage CTA to download and spell out one account in all six
  languages. Remove navigation arrows while preserving downward arrows.
- Order platforms as Android, Windows, Chrome, TV, iOS, macOS and Linux. Keep
  existing download routes and availability; rename the Android TV display to TV.
- See [handoff](docs/website-download-copy.md).

### Public website — 0.6.2

- Remove app-store placeholder cards from all seven platform download pages in
  all six languages. Other content, direct downloads and styling are unchanged.
- See [handoff](docs/website-store-mentions.md).

### Weekly speed report performance — backend 0.52.1

- Read traffic history in bounded batches without per-observation ORM objects or
  async handoffs. Preserve tariff filtering, account aggregation, coverage and
  synthetic references. Live pre-release comparison produced identical results
  with substantially lower latency; dashboard remains 0.17.0. See
  [handoff](docs/analytics-tariff-filters.md#speed-history-follow-up).

### Daily duration distributions and tariff filters — backend 0.52.0 / dashboard 0.17.0

- Show session duration and time to first silence as daily stacked bars, with
  counts/shares, incomplete today and minute refresh. Late observations update
  the original connection day without rewriting saved daily snapshots.
- Add All / DEMO / Free / Premium / Platinum / Unknown filters to user analytics,
  app versions, method/service usage and actual user speed. Preserve filters in
  report navigation; synthetic checks remain shared across tariffs.
- Migration 0053 stores connection-time and app-activity-time tariffs. Legacy
  unknown paid tariffs are not inferred from current subscriptions. Client and
  engine versions are unchanged. See [handoff](docs/analytics-tariff-filters.md).

### Account message popups — backend 0.51.0 / Windows 0.31.0 / Android 0.30.0 / iOS 0.6.0 / macOS 0.5.0

- Added shared JSON v2 with operator-authored HTTPS links and three dismissal modes:
  REQUIRE_LINK unlocks closing after a browser launch and repeats next launch;
  NEXT_VISIT closes locally and repeats; ONCE closes after account-wide ACK until
  a new revision. Failed URL launch/ACK preserves the relevant popup restriction.
- Windows, Android, iOS and macOS show personal messages after new/saved login;
  empty lists leave normal use unchanged. PostgreSQL owns audiences and revisions.
- Keep v1 for old clients; v2 requires the client versions above. An unclosed
  REQUIRE_LINK rechecks for withdrawal/expiry; no server-side VPN ban is added.
- See [contract and publication examples](docs/account-messages.md) and
  [validation handoff](docs/account-messages-v2-handoff.md).

### Connection outcome distributions — backend 0.50.0 / dashboard 0.16.0

- Add All / Successful / Unsuccessful filters to daily connection-method and
  selected-service distributions, defaulting to Successful. Preserve daily
  counts/shares, incomplete today and minute refresh.
- Use durable completed attempts for unsuccessful outcomes; keep pending attempts
  separate from failures and preserve historical service coverage. Existing
  successful histories and client APIs remain compatible; no migration or engine
  update. See [handoff](docs/connection-outcome-distributions.md).

### Device-limit cabinet — backend 0.49.0 / Windows 0.30.0 / Android 0.29.0 / iOS 0.5.0 / macOS 0.4.0 / Chrome 0.5.0

- Allow OTP sign-in when all five device slots are occupied. New installations
  enter a restricted cabinet with a red notice, dimmed features and links to
  device management; logout and local credential cleanup remain available.
- Enforce restrictions on the backend. Pending installations do not consume a
  slot, and existing admitted devices keep working. After removing a device,
  activate the current installation without another OTP, under the account lock.
- Migration 0052 adds pending device status. Old clients retain the existing
  cap response unless they opt in; deploy backend before clients and consult
  [migration/rollback and validation handoff](docs/device-limit-access.md).
- Website 0.6.1 unchanged; Linux/Android TV scaffolds share the tested backend
  contract and still require their own future client UI.

### App version usage — backend 0.48.0 / dashboard 0.15.0 / Chrome 0.4.1

- Add a private app-version report by platform, with daily active users, counts or
  shares, current partial day, minute refresh and a current-day device breakdown.
- Persist the last reported version of each active device/day in migration 0051.
  Existing message requests supply Windows/Android/Apple versions; Chrome sends
  its manifest version on authenticated API requests. Unknown versions remain
  UNKNOWN and pre-collection history remains absent.
- Deduplicate accounts per platform/version/day; retain 180 days without request
  destinations or browsing history. See [handoff](docs/app-version-analytics.md).

### Stability pages and daily usage — backend 0.47.0 / dashboard 0.14.0

- Separate server, connection-method and service stability into three private
  pages with shared navigation and direct URLs.
- Replace instantaneous method/service histograms with daily stacked distributions:
  one session per day it was confirmed and open, counts or within-day shares,
  today's partial day and minute refresh. Expose missing historical coverage.
- Keep category colors distinct within each daily chart, including colliding
  method IDs; reserve gray for UNKNOWN.
- Reuse durable session records; preserve existing API fields, UNKNOWN privacy and
  product analytics. See [report handoff](docs/availability-pages.md).

### Current product day — backend 0.46.0 / dashboard 0.13.0

- Include today's partial data in every product analytics chart and summary card,
  marked «неполный день» and refreshed every minute. Duration distributions include
  today's confirmed observations; open sessions remain unobserved.
- Preserve completed-day snapshots and the existing device-day contract. Midnight
  gaps stay unknown, display switches survive updates, and failures retain the
  previous result with its timestamp. No schema, client or VPN-engine changes.
- See [current product analytics handoff](docs/current-product-analytics.md).

### Android — 0.28.2 / code 57

- Keep connection methods in alphabetical display order after random selection,
  manual checkbox changes and restoring all methods. Preserve saved attempt order.
- Animate the refresh icon and briefly highlight changed choices without moving
  rows. Remove both explanatory captions in all six languages.
- See [method-selection handoff](docs/random-method-selection.md). Other clients,
  backend contracts, successful-method priority and live connections are unchanged.

### Current device day — backend 0.45.0 / dashboard 0.12.0

- Show today's verified device connections and unique accounts as a separate
  stacked bar marked «неполный день», refreshed every minute. Chrome Extension
  remains separate from Windows, including when one account uses both.
- Keep completed-day snapshots and other product metrics unchanged. The private
  report adds live `device_today` aggregates; no schema changes or client updates.
  Test accounts, unverified requests and future timestamps remain excluded.
- See [daily device handoff](docs/daily-device-distribution.md) for midnight,
  compatibility and release evidence requirements.

### Chrome — 0.4.0 / public website — 0.6.1

- Show bundled country flags and localized full names in the destination picker
  and active connection. Keep availability owned by the backend; add keyboard
  navigation and a menu that fits inside the popup.
- Add Android-style Advanced Settings with the extension's supported HTTPS proxy
  method. Remove the redundant transport caption from Home and the separate
  privacy accordion from About. Show DEMO ⏳, FREE 🕊️, PREMIUM ⭐ and PLATINUM 💎
  consistently, preserving uppercase plan names.
- Website privacy clause 2.6 now covers Chrome permissions, WebRTC and restored
  settings in all six languages. Backend source/version is unchanged.
- See [handoff](docs/chrome-country-settings.md) for live US capability findings,
  the separately authorized legacy-alias reconciliation and delivery evidence.

### Chrome — 0.3.2

- Fix Devices crashing for DEMO and registered accounts: consume the backend's
  top-level list on entry and after revocation, and validate it before rendering.
- Keep the screen usable on malformed/unavailable responses. Skip list refresh
  after current-device sign-out. Correct the browser fixture and cover guest
  devices, error recovery and revocation.
- Recheck browser ownership and verified exit IP after Chrome proxy-error events
  instead of treating every failed transaction as a failed VPN connection. Keep
  real verification failures visible; coalesce events to avoid recursive probes.
- Clarify in all six languages that registration unlocks location selection;
  DEMO can still connect with autopilot. Backend and website unchanged.
  See [handoff](docs/chrome-devices-fix.md).

### Daily device distribution — backend 0.44.0 / dashboard 0.11.0

- Replace the period-wide device histogram with stacked daily platform bars.
  Default to unique accounts per platform/day; offer connections and count/share
  switches. Count repeat sessions separately only in connection mode.
- Rebuild stored report revision 2 once as revision 3 from existing verified
  leases. Preserve missing-history gaps, exclude test accounts, and keep account
  identifiers private. Schema remains 0050; engine and clients are unchanged.
- This owner-requested follow-up is included in PR #86 before its release.
  See [metric definitions and rollout](docs/daily-device-distribution.md).

### Connection-method reports — backend 0.43.0 / dashboard 0.10.0 / managed engine 0.8.0

- Add independent daily availability assessments for all connection methods,
  including real relay (+) routes and HTTPS proxy. Keep the method fixed while
  retrying random unused servers; reuse service recovery-time scoring and show
  its definition beside the seven-day graph.
- Add counts/shares of methods in confirmed open sessions. Keep absent evidence
  distinct from zero and preserve synthetic relay reservations across crashes.
- Add migration 0050; client versions and navigation remain unchanged. See
  [connection-method analytics](docs/connection-method-analytics.md).

### Client packaging — Windows 0.29.1 / Android 0.28.1 / Chrome 0.3.1 / iOS 0.4.1 / macOS 0.3.1

- Remove unused Android Compose preview tooling; preserve all protocols, locales,
  standalone CPU builds, development signing identity and installed app behavior.
- Replace Windows/Chrome Rubik TTF with lossless WOFF2, retaining every glyph and
  weight; use the identical native TTF source for the unchanged public website.
- Pack the Windows engine with Brotli, verifying the restored EXE's SHA-256
  before launch while preserving bounded extraction, ACLs and all protocols.
- Strip only local symbols from Apple Release binaries, retaining external engine
  entry points and Debug diagnostics. Check the actual packaged binaries.
- See [size audit, compatibility and build evidence](docs/client-size-audit.md).
  Backend/managed engine versions are unchanged; no schema or API changes.

### Chrome — 0.3.0 / Backend — 0.41.0 / Public website — 0.6.0

- Chrome uses lowercase UI copy, six languages with local flags, real DEMO entry
  and localized website/legal links. Remove the sign-in-tab link, persistence
  explanation and redundant proxy settings card; preserve proxy protection.
- Backend admits Chrome guest proxy leases with the existing 15-minute UTC daily
  quota. Share email identity, OTP limits and account-creation locks across
  confirmed Yandex, Gmail and Proton domains; keep the first stored address.
  Legacy duplicate accounts require explicit reconciliation, not destructive merge.
- Publish Chrome ZIP/version/size/hash through the website's existing client-download
  feed, with six translated unpacked-install guides. Other clients and schema
  remain unchanged. Chrome-disable diagnosis is explicitly deferred by the owner.
- See [implementation and release handoff](docs/chrome-ui-demo.md) and
  [provider evidence and compatibility](docs/email-identities.md).

### Windows — 0.29.0 / Android — 0.28.0 / iOS — 0.4.0 / macOS — 0.3.0

- Android uses code 55, following the independently released 0.27.4/code 54.
- Add a refresh icon to connection-method settings: each click selects a random
  nonempty subset and shuffles its base attempt order. Selected methods appear
  first in that order and persist across restarts. Manual changes preserve it.
- Existing successful-method priority, Android exploration/cooldown, reset on
  Home, connection recovery and cleanup remain in force. This settings action
  does not disconnect or start a VPN. Apple retains its disconnected-only editor.
- Backend, engines and Chrome proxy unchanged. See
  [handoff](docs/random-method-selection.md).

### Public website — 0.5.5

- Use `PrettyLisaVPN` as every page's browser-tab title and switch the original
  lock favicon between dark purple/light gray with the browser's color scheme.
- Replace the dated launch badge with a plain “launching soon” notice and use
  the owner-approved headline and benefits, including automatic or manual server selection.
- Present current native Windows and Android captures together in laptop/phone
  frames in both homepage sections; highlight one account and remove captions.
- Match plan emoji and benefits to Android, remove reference-price explanations
  and decorative subtitles, and apply lowercase interface copy across six languages.
- Keep existing prices, authentication, recurring consent and payment authority
  unchanged. See the [website copy and devices handoff](docs/website-copy-devices.md).

### Public website — 0.5.4

- The placeholder Pay button now navigates to the localized success page with
  the selected currency. The page is explicitly marked as a payment demonstration:
  no charge, payment operation or subscription change occurs.
- Reload preserves the preview; Back returns to the purchase card and the website
  link preserves the language. Real pending payments and verified provider results
  retain priority. Backend and clients unchanged. See
  [purchase-path handoff](docs/website-purchase-path.md#success-preview-follow-up--054).

### Public website — 0.5.3

- Restore the purchase path before and after email sign-in: PREMIUM benefits,
  a prominent monthly price and a visible Pay button. Preserve RUB/USD selection
  from the homepage through OTP; show the offer for FREE, DEMO and PLATINUM even
  when the provider is disabled or the catalog is unavailable.
- Unavailable payment opens an explicit informational placeholder without an
  operation, charge or access change. Fresh LIVE RUB/SBP checkout keeps the existing
  consent and server-side validation; reference prices never authorize payment.
- Preserve accepted contract prices and pending-operation recovery. Backend and
  clients unchanged; no migration or payment activation. See
  [purchase-path handoff](docs/website-purchase-path.md).

### Android — 0.27.3

- Keep the location row in the connected “selected” / “except selected” card
  visible when geolocation fails. Use the active session's allocated country and
  expected egress IP for selected traffic, or the last direct observation for
  excluded traffic, with an expected-location label until a fresh lookup succeeds.
- Keep successful observations during retries and clear VPN observations when
  changing sessions/modes. No routing, tunnel-health, backend or billing change.
  See [handoff](docs/android-secondary-location.md).

### Windows — 0.28.1 / Android — 0.27.2

- Windows device lists scroll with the mouse wheel through a single viewport.
  The current device can sign out after confirmation: stop its VPN, revoke its
  access, clear local credentials and return to Login. Cleanup/network failures
  preserve sign-in for retry.
- Both clients use a subtle refresh icon beside the current protocol. It opens
  an explanation and requires confirmation before resetting learned methods and
  reconnecting. Cancel leaves the connection unchanged; country/services remain.
- Backend 0.40.1, website 0.5.2 and engines unchanged. No migration or payment
  activation. See [handoff](docs/device-scroll-reset-confirm.md).

### Windows — 0.28.0 / Android — 0.27.1

- Service selection shows each service once: selected alphabetically, remaining
  top-10 popular services, then the alphabetical remainder. Toggling a service
  updates its group immediately; search and include/exclude selections remain independent.
- FREE and DEMO cards emphasize “after registration” / “without registration”.
  An exhausted FREE hour offers PREMIUM; Connect opens subscription instead of
  trying protocols against a confirmed exhausted balance. Stale balances and
  reserved time are not treated as exhaustion. Server admission stays authoritative.
- Small translucent “reset settings” next to the current protocol replaces the
  Android reset icon and adds the same action on Windows. It clears learned method
  preference, confirms old-session cleanup and retries allowed methods; explicit
  disconnect/account change cancels a pending reconnect.
- Windows 0.27.1 → 0.28.0 (new reset action); Android 0.27.0/code 50 →
  0.27.1/code 51 (existing controls and behavior correction). Backend 0.40.1,
  website 0.5.2 and engines unchanged; no migration or payment activation.
  Evidence and publication boundary: [client handoff](docs/client-selection-polish.md).

### Public website — 0.5.2

- Preserve the already published legal templates from PR #70 when publishing
  Windows guest-identity disclosure from #74. Keep generic plan/payment wording,
  the 10/7 document sections and all six languages. Website 0.5.1 was independently
  assigned to both tasks; the combined artifact is 0.5.2. No payment activation.
- Windows 0.27.0, backend 0.40.0 and managed engine 0.6.2 remain unchanged.
  See [publication reconciliation](docs/windows-android-parity.md#website-publication-reconciliation).

### Public website — 0.5.1

- Replace the brief terms/privacy summaries with the owner's supplied legal
  templates: retain 10/7 sections, numbering and core wording, adapting the
  service description to PrettyLisaVPN and preserving actual plan/payment/data
  disclosures in all six languages. Contact is help@prettylisavpn.com; seller
  identifiers are omitted at the owner's explicit request.
- Add accessible contents links and readable legal sections; align the refund
  page with statutory rights, without a blanket 24-hour or chargeback exclusion.
- Client/backend versions, APIs, schema and payment activation are unchanged.
  Legal review, provider acceptance and production publication are separate;
  see [legal revision handoff](docs/public-website-legal.md).

### Windows — 0.27.1 / Backend — 0.40.1

- Preserve Windows sign-in across transient network/API failures and refresh
  expired access tokens for all authenticated UI requests as well as VPN heartbeats.
- Persist refresh operation IDs in Windows Credential Manager; additive migration
  0048 permits recovery of the latest committed rotation after a lost response.
  Account/device revocation, expiry and legacy one-use behavior remain enforced.
- See [session recovery and validation](docs/windows-session-resilience.md).

### Windows — 0.27.0 / Backend — 0.40.0 / Managed engine — 0.6.2 / Website — 0.5.1

- Add reinstall-stable Windows DEMO with existing daily limits, legal links and
  change-email navigation; preserve Android guest identities and independent FREE time.
- Rework subscription cards, immutable renewal confirmation, icon refresh and active
  device scrolling. Keep prices visible during API outages without authorizing payment.
- Continue method fallback after setup-time heartbeat failures; validate tunnel health
  after connection. Add bounded, signed Kaspersky VPN-only handoff and full-tunnel DNS
  handling/cache cleanup. Update Windows identity disclosure on the website.
- See [Windows parity and verification handoff](docs/windows-android-parity.md).

### Android — 0.27.0 / Backend — 0.39.0

- Show authenticated account email and reply email in support messages.
- Add structured Android device/network/VPN diagnostics and a private, bounded
  local event journal. Attach a frozen snapshot only when sending support with
  diagnostics enabled; show a readable disclosure and exact preview.
- Preserve Windows support v1 and existing idempotent retries. Android logs omit
  credentials, keys, destinations and packet contents; email contains a JSON
  attachment instead of mixing technical data into the user's description.
- See [Android support diagnostics](docs/android-support-diagnostics.md).

### Fleet dashboard — 0.8.0

- Keep active-user speed windows focused on 24-hour monitoring (default) and
  seven-day analytics. Connect measured points across gaps without inventing data.
- Add independent download/upload Y scales: automatic, fit actual speeds, or
  manual upper limit. Clip the drawing while retaining full tooltip values.
- See [chart controls and verification](docs/active-user-speed.md#dashboard-080--управление-графиком).

### Android — 0.26.1

- Replace DEMO lock hints with a short availability label in all six languages.
- Emphasize PREMIUM's unlimited time/data and premium servers across all available
  locations. Keep FREE comparison concise; its five-device entitlement is unchanged.
- See [copy follow-up](docs/android-plan-polish.md#android-0261--plan-copy-follow-up).

### iOS — 0.3.0 / macOS — 0.2.2

- Reconcile the reference phone UI with current iOS 0.2.1: Home / Settings / About,
  shared lock artwork and Rubik, account/device details and native navigation.
- Preserve current billing portal, Simulator packaging, signing boundaries and
  current localized labels. Restore three shared subscription labels in all six
  languages (macOS 0.2.1 → 0.2.2 PATCH); all other versions are unchanged.
- See [iOS reference handoff](docs/ios-reference-ui.md); signed physical VPN
  acceptance remains separate from SDK builds and native Simulator screenshots.

### Android — 0.26.0 / Backend — 0.38.0

- Simplify sign-in, emphasize the secondary guest action and anchor document links
  to the bottom of short screens, while retaining scrolling with the keyboard.
- Route DEMO/FREE Upgrade to a shared plan comparison: featured PREMIUM purchase,
  FREE registration, quieter DEMO limits, uppercase names and new FREE/DEMO badges.
  Guest purchase returns to subscription after email registration; disabled or
  unconfirmed payment operations remain fenced. Public prices use the API with
  last-known/reference display fallback, never replacing an agreed contract.
- Open device management and method selection to DEMO. Guest device revocation
  retains identity/quota and removes active VPN access; AUTO/full traffic remain
  mandatory. Show a smaller reset icon only beside an active protocol label.
- No schema change beyond develop migration 0047; see [plan polish handoff](docs/android-plan-polish.md).

### Backend — 0.37.0 / Fleet dashboard — 0.7.0 / Managed engine — 0.6.1

- Add real active-account download/upload speeds across selected VPN exits:
  five-second connection counters, time-weighted means, per-account medians,
  distinct active accounts and explicit server/time coverage. No browsing data.
- Add hour/day/week charts with existing private dashboard authorization and
  measured synthetic reference, without filling gaps or averaging server means.
- Migration 0047 stores atomic counter baselines and eight-day interval history;
  resets/restarts, retries, missing samples and relay double counting are handled.
- See [calculation, limitations and rollout](docs/active-user-speed.md). Client
  versions and customer API contracts remain unchanged. Deployment is separate.

### Android — 0.25.0 / Backend — 0.36.0 / Public website — 0.5.0

- Add guest DEMO access on Android: 15 minutes per device per UTC day, automatic
  server selection and full traffic protection. Ordinary reinstalls with the same
  signer reuse the server quota; registration receives the separate FREE budget.
- Preview locked country/split/manual settings with registration actions. Add
  localized site documents to About and unobtrusive links below authentication.
- Add a quieter DEMO section below Premium and Free on the website, with updated
  terms/privacy explanations in all six languages. Prices are unchanged.
- Backend migration 0046 retains anonymous device principals and durable quota.
  BREAKING rollback constraint: binaries before 0.36.0 cannot read DEMO enum rows;
  use a compatible forward fix and retain identities/usage. Do not downgrade or
  rotate the identity key to roll back the UI. Existing registered-client API
  contracts remain compatible. DEMO admission defaults off until configured.
- See [DEMO implementation and rollout](docs/android-demo-access.md).

### Android — 0.24.0

- Periodically check the connected tunnel through its own network. Confirm repeated
  transport failure before bounded recovery, retaining cleanup and paid/free access
  fences. Show checking/waiting/reconnecting states in the app and notification.
- Keep the foreground service across method fallback and recovery. A lost physical
  network pauses recovery; manual disconnect, logout and lease expiry stop it.
- Preserve the successful method, occasionally explore one alternative on a new
  connection and temporarily deprioritize methods with delayed failures. Add a
  compact reset/reconnect control without changing enabled methods or routing.
- See [connection recovery handoff](docs/android-connection-recovery.md).

### Android — 0.23.1

- Hide the optional split-mode location block and divider when no observation is
  available; restore them after the existing refresh succeeds. An observed IP is
  still visible when city/country metadata is unavailable.
- Preserve VPN status, connection errors, tunnel-pinned lookup and routing rules.
  See [location handoff](docs/android-optional-location.md).

### Android — 0.23.0

- Separate subscription access, prominent monthly pricing, renewal details and
  bottom management controls. Keep compact RUB/USD selection beside new prices;
  retain the agreed amount/currency for an existing contract.
- Hide unavailable payment methods/actions and replace the bottom refresh button
  with accessible pull-down refresh. Preserve stale-data, consent and payment guards.
- Add a red confirmed cancellation action when authorized, retaining paid access.
  Explain manually assigned Platinum without a fictional payment contract.
- See [Android subscription handoff](docs/android-subscription-layout.md) for
  compatibility, native screenshots and final CI/publication evidence.

### Fleet retries — backend 0.35.1 / dashboard 0.6.3

- Randomize the actual probe source for rapid/failed retries and expired worker
  claims. Remember the previous attempt across worker restarts; wait for busy
  alternatives and preserve self-probe exclusion, locks and request idempotency.
- Store unknown monitoring results as gaps instead of zero-rating samples.
  Confirmed synthetic failures remain zero and keep their actual source.
- Use median download/upload speed for selected-server summaries and hourly
  charts, retaining last-per-server sampling, coverage and genuine zero values.
  Individual observations and the database schema are unchanged.

### Price display resilience — Windows 0.26.1 / Android 0.22.1 / Apple and Chrome 0.2.1

- Display owner-approved monthly reference prices (RUB 499 → 399, USD 7 → 5)
  when subscription data cannot be loaded. Clearly distinguish new-contract
  reference prices from the user's immutable existing contract amount.
- Never create offer IDs, payment commands, contract prices or entitlements from
  fallback values. Native payment guards and server confirmation remain mandatory.
- Public website 0.4.1 remembers validated public prices for seven days and uses
  approved reference prices on a cold/offline load. An unavailable account overview
  shows reference prices and retry, without actionable cached checkout controls.
- See [price resilience handoff](docs/price-resilience.md) for compatibility,
  operations and exact CI/build/publication evidence recorded in the task PR.

### Public website — 0.4.1

- Label the Premium acquisition action «купить» (localized in all six languages),
  opening the existing authenticated billing portal.
- Publish the owner-requested default-group acquisition offer in PostgreSQL:
  RUB 499 → 399 and USD 7 → 5 per month. Retain the previous offer interval and
  immutable contract prices; no backend schema change for pricing.
  Operational revision, source/build SHA and publication evidence are recorded in the PR.

### Fleet dashboard — 0.6.2

- Show each hour as a proportional gradient of selected servers' states, so one
  failed node no longer paints the entire fleet as failed. Tooltips and accessible
  labels report exact counts; unknown/pending states remain distinct.
- Align history by UTC timestamp and keep missing observations unknown. Servers
  not yet registered do not dilute outages. See [history handoff](docs/dashboard-group-metrics.md#proportional-availability-history--2026-11-06).

### Billing — backend 0.35.0 / Windows 0.26.0 / Android 0.22.0 / Chrome, iOS, macOS 0.2.0 / website 0.4.0

- Add monthly Platega SBP subscriptions, verified callbacks and ledger recovery,
  immutable agreed prices, cancellation with paid access retained, and safe
  method/next-payment summaries. Migrations 0044/0045; merchant credentials remain disabled.
- Add database-owned website prices and an OTP billing portal with one-time native
  handoff, secure cookies, explicit recurring consent, durable operation recovery,
  verified success/failure pages and account-scoped subscription management.
- Add Free upgrade links and payment management entry points to clients. Preserve
  legacy billing route compatibility; do not invent card masks or unsupported account replacement.
- Test the one-off Platega payment-link transport separately; it does not create a
  recurring authority or grant access. See [scope, limitations and verification](docs/platega-billing.md).
- Preserve the already-published website 0.3.1 moderation layout/copy and native
  Android capture. Correct the website baseline to 0.3.1 → 0.4.0 before publication;
  the initial 0.3.0 billing artifact was not published. Isolate the Chrome portal
  navigation test from the real website's initial worker-created tab request.

### iOS — 0.1.1

- Give the downloaded Simulator app an ad-hoc application identity and private
  Keychain group, fixing secure-storage failure after installation. Verify real
  Keychain read/write/update/delete inside the exact archive before publication.
- Keep physical-device signing requirements and macOS 0.1.0 unchanged.

### Fleet dashboard — 0.6.1

- Separate iOS Simulator and iPhone ZIP downloads so browser simulators receive
  an actual iphonesimulator app. Publish both variants atomically from the same
  successful Apple build and retain the existing device URL.
- Install and launch the packaged Simulator ZIP in Apple CI; the companion iOS
  0.1.1 fix above adds Keychain acceptance. Real VPN remains a physical-device task.
  See [Simulator download handoff](docs/dashboard-client-downloads.md#ios-simulator-download--2026-11-05).

### Chrome Extension — 0.1.2 / backend — 0.34.1

- Allow the existing HTTPS proxy to use the enrolled exit's public IPv4 address
  with a publicly trusted IP certificate when DNS cannot be configured.
- Advertise IP support explicitly; older extensions continue receiving DNS-only
  endpoints. Keep TLS verification, expected egress checks and browser-only scope.
- Automate short-lived certificate issuance and renewal on exit nodes. No native
  transport, quota or schema change. See [Chrome handoff](docs/chrome-extension.md).

### Chrome Extension — 0.1.1

- Retain sign-in across browser restarts in trusted local extension storage;
  clear stale proxy settings without persisting short-lived proxy credentials.
- Restore the requested email/code-entry screen after closing the popup to read
  email; also allow opening sign-in in a normal extension tab. Never store OTPs.
- Verify actual popup reopening and full browser/profile restart in installed MV3
  tests. Backend/client protocols unchanged. See [Chrome handoff](docs/chrome-extension.md).

### Fleet dashboard — 0.6.0

- Add Chrome Extension, iOS and macOS downloads at the private API dashboard,
  with fixed links, build versions, dates and platform installation instructions.
- Publish successful develop Chrome/Apple builds through the existing atomic
  catalog. Validate archive contents, SHA/run/attempt, checksums and matching
  Apple engine sources/licenses; preserve Android/Windows downloads.
- Apple downloads are explicitly unsigned device/app ZIPs, not App Store,
  TestFlight or verified live VPN releases. Client/backend versions unchanged.
  See [download publication handoff](docs/dashboard-client-downloads.md).

### Chrome Extension — 0.1.0 / backend — 0.34.0

- Add a browser-only Manifest V3 client with Windows-inspired UI, email OTP,
  countries, five-device management, read-only subscription and real support API.
- Add authenticated HTTPS forward-proxy leases on existing exit nodes, migration
  0043, shared Free quota, short grants, browser heartbeat expiry and cleanup.
  Native transport admission and device sleep behavior remain compatible.
- Keep control-plane API requests reachable directly; route the authenticated
  egress probe through the proxy using the public site's narrowly scoped alias.
  Connected requires actual Chrome ownership and verified expected egress.
- Use publicly trusted node-local certificates, credential-scoped proxy auth and
  session-only secret storage. Never log browsing destinations or page contents.
- See [Chrome handoff](docs/chrome-extension.md) for DNS, build identity, live
  verification and rollout requirements. This entry does not imply deployment.

### iOS — 0.1.0 / macOS — 0.1.0 / backend — 0.33.0 / managed engine — 0.6.0

- Add native Apple apps and real Packet Tunnel extensions using existing encrypted
  transports, Keychain exchange, server-verified egress, cleanup, expiry and recovery.
- Admit IOS/MACOS through existing backend VPN principal checks; preserve quotas,
  account/device/session fencing and Android/Windows behavior. No migration.
- Add Apple SDK builds, shared logic tests, explicit Debug Simulator simulation,
  six locales and native UI review. Real iPhone/macOS VPN acceptance is unconfirmed.
- Subscription overview is read-only; domain split/payment initiation not exposed.
  See [Apple handoff](docs/apple-vpn-handoff.md).

### Windows — 0.25.2 / Android — 0.21.2

- Move “choose services” below the selected-service label and icon strip in both
  split modes. Show original logos first, then existing letter badges and generic
  website icons; reserve an ellipsis only for icons that do not fit.
- Preserve all selections and routing rules. Backend and website unchanged.
- See [selected-service UI handoff](docs/selected-service-icons.md).

### Windows — 0.25.1 / Android — 0.21.1 / public website — 0.2.2

- Preserve uppercase `FAQ` and add a clear frame around the question selector.
- Put relevant navigation/support links inside answer sentences; remove detached
  generic links and the unnecessary subscription link from the Free explanation.
- Explain all/selected/except-selected traffic modes, practical examples, domain
  patterns, independent lists and reconnect behavior in all six client languages.
- Apply the same explanations, uppercase heading, framed accordion and meaningful
  inline download/support links to the website in all six languages.
- Backend unchanged. See [FAQ handoff](docs/faq-polish.md).

### Backend — 0.32.0 / public website — 0.2.1

- Accept GET/HEAD/POST on payment result pages without trusting browser claims.
- Add the public Cardlink Result URL with fail-closed token configuration,
  signature verification, independent provider API reconciliation and a durable,
  deduplicated receipt inbox for pre-bound orders (migration 0042).
- Keep checkout, subscription settlement and recurring charges disabled until the
  live provider integration is approved, implemented and tested. The owner's
  requested renewal target is now monthly automatic payments with explicit consent.
- Publish the owner's exact Cardlink domain-verification file at the website root.
- Clients unchanged. See [Cardlink handoff](docs/cardlink-callback.md).

### Public website — 0.2.0

- Replace the draft storefront with four compact sections: introduction, real
  app features/screenshots, seven platforms, and FAQ/troubleshooting/support.
- Add complete Russian, English, German, French, Spanish and Chinese pages,
  context-preserving language navigation and a single November 15 launch notice.
- Add platform download pages with disabled store options and public verified
  Android/Windows files, corresponding sources and licenses on the main domain.
- Reduce the footer to four concise documents; remove readiness, checkout
  summaries and extra account/pricing pages. Live payment activation stays separate.
- See [redesign handoff](docs/public-website-redesign.md) for evidence and remaining
  commercial/legal preparation. Backend/client versions are unchanged.

### Public website — 0.1.0 (preview)

- Add a responsive Android/Windows service website, Free/Premium pricing,
  installation instructions, existing-client account guidance, FAQ and support.
- Show Cardlink as planned and unavailable; keep checkout disabled and unknown
  commissions explicit. Other payment providers are deferred by the owner.
- Add six visibly unapproved legal drafts and a readiness checklist based on
  confirmed seller details and inspected data flows.
- See [preview handoff](docs/public-website-preview.md) for checks and launch blockers.
- Publish the same draft on the owner's existing HTTPS domain after explicit
  authorization. Persist static snapshots separately from backend releases;
  preserve disabled checkout, private monitoring and payment return routes.

### Backend — 0.31.0

- BREAKING: remove the unused 1Plat callback (now 404), merchant verification
  route, read-only mount and deployment variable after abandoning the provider.
- Preserve provider-independent payment return/support pages and general billing.
  No client or database changes. See [removal handoff](docs/payment-provider-removal.md).

### Windows — 0.25.0 / Android — 0.21.0

- Add a concise FAQ dropdown in About with Home, Subscription and Support links.
- Seed new split selections from the server catalog: YouTube + Telegram for
  selected services, Gosuslugi + MAX for exclusions; preserve saved choices.
- Show remaining paid days and clarify confirmed cancellation/method removal.
  Android formats subscription dates and hides internal billing status codes.
- Payment activation and recurring work remain postponed. Crypto remains a plan. See [handoff](docs/subscription-management-followup.md).

### Backend — 0.30.0

- Add the public `/support` contact page with a button opening the user's mail
  application for `help@prettylisavpn.com`. Payment return pages link to it.
- No automatic message sending, website form, new user-data storage or schema change.

### Backend — 0.29.0

- Add branded payment success/failure return pages on prettylisavpn.com.
- Browser returns never grant subscription access. Keep payments disabled and
  sensitive payment data out of logs; restrict the public host to payment paths.
- See [current addresses and deployment](docs/payment-return-urls.md).

### Windows — 0.24.1 / Android — 0.20.1

- Show only the connected protocol on Windows and apply lowercase interface
  typography consistently while preserving PrettyLisaVPN and user data.
- Add Android plan badges: Free 🆓, Premium ⭐ and Platinum 💎.
- Add a Free-only Home shortcut to the existing subscription screen on both
  clients; payment availability and entitlement rules are unchanged.
- See [scope, compatibility and validation](docs/client-home-polish.md).

### Windows — 0.24.0 / Android — 0.20.0 / Backend — 0.28.0 / dashboard — 0.5.0 / engines — 0.5.2

- Make protection mode read as part of the Home heading, use a turquoise service
  button, name selected services and show service colors throughout the picker.
- Keep mode selection on Home, sort saved selections first within each alphabetic
  group, and move custom-mask creation into an explicit form above the lists.
- Measure direct/home egress in exclude mode through the physical network;
  include retains VPN egress and all-traffic mode retains one location.
- Add private product analytics with daily two-month DAU/WAU/MAU and activity-time
  tariff cohorts, including unknown historical tariffs. Migration 0041, daily
  main-server worker, additional connection/registration/engagement metrics.
- See [scope, definitions, validation and rollout](docs/protection-product-analytics.md).

### Windows — 0.23.0

- Ship a compact NSIS installer with shortcuts, repair/update and uninstaller.
- Install a protected VPN service once; connections and fallback no longer invoke
  UAC or require a separate WireGuard installation. Keep the WebView unelevated.
- Use the managed WireGuard core for full and split traffic; preserve native-only
  keys, tunnel verification, cleanup and backend lease contracts.
- BREAKING: new Windows builds require installation. The stable dashboard Windows
  download now contains setup; see [migration and rollback](docs/windows-installer-service.md).

### Android — 0.19.0 / Windows — 0.22.0 / Backend — 0.27.0 / engines — 0.5.1

- Refresh Home manually, immediately recheck location after VPN transitions and
  show loading indicators; tolerate brief network interruptions for 15 seconds.
- Extend the database catalog to 50 curated popular services observed in NotVPN,
  retaining ten allowlist presets and existing routing identities (migration 0040).
- Show a mode/language-dependent top ten followed by the complete alphabetic list.
- Allow the expanded catalog and manual masks together within a shared bounded
  1024-domain policy; retain the 256-manual-mask and 256-network limits.
- Add Android ongoing VPN status with Open app / Disconnect VPN actions and the
  Android 13+ notification permission request. See [handoff](docs/home-refresh-catalog.md).

### Android — 0.18.1 / Windows — 0.21.1

- Move traffic mode selection into a compact dropdown beside the Home heading.
- Show a small translucent mode description, followed by the service picker and
  selected icons only in split modes. Preserve independent lists, cleanup before
  changes and one location in all-traffic mode. See [handoff](docs/traffic-mode-dropdown.md).

### Backend — 0.26.0 / Android — 0.18.0 / Windows — 0.21.0 / engines — 0.5.0

- Add catalog-owned public IPv4 networks for Telegram's native DC connections
  (migration 0039), preserving separate include/exclude lists and domain masks.
- Always route ifconfig.me through VPN, above user exclusions.
- Show a measured second VPN IP/location only in split modes. Full-traffic mode
  retains one location; disconnected tunnels never produce a direct-IP fallback.
- Use service colors for a compact single-row Home icon list, with an ellipsis
  for overflow; keep all selected routing rules and the existing picker style.
  Missing logos are omitted and also produce an ellipsis, even with spare room.
  See [handoff](docs/telegram-service-routing.md).

### Backend — 0.25.0 / Android — 0.17.0 / Windows — 0.20.0 / dashboard — 0.4.3

- Expand the database-owned catalog to two groups of ten services (migration 0038).
- Compact traffic modes, service switches, name-only presets and icon-only Home
  selections. Preserve independent include/exclude lists on the device.
- Hide Autopilot ratings and show country quality with three ascending bars.
- Exclude intermediate servers from current/historical device aggregates; show
  immediate chart tooltips with GMT+3 time and values. See [handoff](docs/traffic-polish.md).

### Windows — 0.19.1

- Build the downloadable client with release optimization, strip Go symbols and
  compress the embedded engine. The single EXE expands the engine only inside
  its existing private helper directory; all transports and license/source
  packages remain present. See [packaging handoff](docs/windows-package-size.md).

### Backend — 0.24.0 / Android — 0.16.0 / Windows — 0.19.0 / engines — 0.4.0

- Add independent include/exclude service lists, custom domain masks and a
  separate selection dialog on Home. Saving stops VPN; the next manual connection
  uses the new rules. Every implemented method, including WireGuard and relay
  variants, receives the same device-local routing policy.
- Migration 0037 seeds database-owned YouTube/Instagram presets. Authenticated
  catalog API returns masks and icon keys; browsing data never reaches the API.
  See [routing handoff](docs/split-routing.md).

### Backend — 0.23.0 / Android — 0.15.3 / Windows — 0.18.1

- Operators can grant a one-off account-wide Free allowance for the current UTC
  day with `reset_quota --seconds`; ordinary Free remains one hour. Migration
  0036 retains existing one-hour reset records and audit history.
- Android and Windows counters honor the explicit daily allowance reported by
  `/me`, including three hours; disconnected time still does not consume it.
  See [daily allowance handoff](docs/daily-allowance.md).

### Android — 0.15.2

- Keep the same managed tunnel for one bounded retry after a transient DNS/HTTPS
  startup failure, matching WireGuard's existing tolerance. Exit mismatch,
  cancellation and a stopped engine still fail closed.
- Retain only fixed diagnostic stages, exception types and HTTP status for
  acceptance evidence; never profiles, tokens or traffic destinations.

### Backend — 0.22.1

- Recheck configured zero-rated servers every three minutes on the main server,
  with distinct slots, existing operation locks and no replay of missed intervals.
- Use the dashboard rating, including stale/unverified results; return to hourly
  checks after recovery. Active connections do not suppress the normal probe.
  No schema change. See [monitoring retry handoff](fleet-fast-rechecks.md).

### Android — 0.15.1 / dashboard — 0.4.2

- Replace the 253 MB universal debug APK with standalone per-CPU APKs, strip Go
  debug symbols and compress native libraries. Each APK must stay below 40 MB.
- Dashboard distributes the ARM64 phone APK and labels its architecture; CI
  tests the matching x86_64 build and retains ARM32/x86 builds separately.
- Preserve all VPN engines, six locales, signing identity and one-APK installation.
  Backend and Windows versions are unchanged by this packaging task.
  See [APK size handoff](android-apk-size.md) for build and publication evidence.

### Managed transports

- Route Hysteria 1 UDP uplinks through outbound socket protection, so the Windows
  physical-interface binding prevents QUIC from looping back into its own TUN.
- Keep the Windows private engine pipe alive while waiting for delayed/fragmented
  replies; distinguish nonblocking no-data from a closed peer and reject partial
  timed-out frames. Regression tests reproduce the previous startup failure.
- Add dispatch-only real Android/Windows TUN acceptance per selected method,
  including sustained connection, independent tunneled HTTPS and cleanup proof.
- Use our own verified TLS target in the fleet rollout after isolating an
  SNI-dependent relay handshake failure; retain strict client identity checks.
- Backend 0.22.0 adds common session admission and durable managed grants, keeping
  account-wide Free quota and the WireGuard API compatible (migration 0035).
- Android 0.15.0 adds private in-APK engine control and Advanced settings.
  Windows 0.18.0 adds a private elevated engine host and the same method selection.
- Add direct/relay adapters for AmneziaWG, SSTP, SoftEther, SS2022, VMess, VLESS, REALITY, Hysteria 1/2 and
  Salamander; keep placeholders in UI-test fixtures only.
- MIT/MPL runtime 0.3.0 excludes sing-box and GPL/LGPL integrations.
- Add an MIT SSTP adapter with authenticated TLS/PPP and in-memory TCP/UDP;
  verify DNS/HTTPS with official SoftEther and real DE/US client tunnels.
- Add an MIT native SoftEther adapter with authenticated, isolated Ethernet
  segments and tunneled DNS/HTTPS interoperability against official SoftEther.
- Preserve Hysteria 1 response
  bytes and graceful EOF when the upstream server closes its connection.
- Dashboard 0.4.1 exposes matching source/license archives beside new managed
  client downloads; atomic publication rejects missing or mismatched sources.
  [Rollout, exact build evidence and validation limits](docs/managed-transports.md).

### Dashboard — 0.4.0

- Place individual speed/rating/active-connection charts inside each server card.
  Active connections use hourly bars; repeated probes in one hour are not summed.
- Show only aggregates for the selected group/server set in the shared chart and
  summary: mean download/upload speed, median rating, sum of active connections.
  Preserve real zeros, report missing-data coverage and respect both filters.
- Backend schema/API and client binaries are unchanged by this dashboard commit.
  See [dashboard metrics handoff](docs/dashboard-group-metrics.md).

### Deployment follow-up — product versions unchanged

- Publish verified client downloads through the deployment user's existing Docker
  access, without exposing dashboard credentials or requiring root SSH in CI.

### Backend — 0.21.1 / Android — 0.14.2 / Windows — 0.17.2

- Fix account-wide Free quota admission: reserve renewable grants of at most 180
  seconds, allowing multiple devices to share the hour instead of reserving it all
  for the first device. Preserve summed device time, UTC reset and confirmed cleanup.
- Revoke unverified setup automatically after 90 seconds, retry uncertain removal
  durably, and preserve confirmed sleeping-device connections. Migration 0034.
- Attempt remote revocation even when local tunnel shutdown fails; recover this
  device's abandoned grant on client startup and allow cleanup retry in the UI.
  Windows waits for asynchronous service deletion. Freeze stale balance estimates
  after 60 seconds without a fresh account response.
- See [quota/cleanup handoff](docs/free-quota-cleanup.md).

### Android — 0.14.1 / Windows — 0.17.1 (included in the following patch builds)

- Name the relay method **WireGuard+** in every language, preserving method IDs
  and fallback preferences. Remove the implementation-status banner and display
  the first-connection hint with 60% text opacity.

### Dashboard — 0.3.0 / Backend — 0.21.0 / Android and Windows unchanged

- Permanent Android APK and Windows EXE download links on the private dashboard.
  Successful develop CI builds publish verified binaries to the main server;
  atomic updates preserve both platforms and reject outdated or corrupt builds.
- Display all dashboard timestamps in GMT+3, including hour details and downloads.
  Backend storage, probes and the Free UTC-day allowance remain unchanged.
- Preserve rating at each completed probe (migration 0033) and expose individual
  historical download/upload speeds, rating and active connections on hour selection.
  Legacy speeds remain available; missing historical ratings stay unknown.
- Add a speed/rating/active-devices chart switch respecting server/group selection
  and missing data. Devices count observed active VPN connections per node;
  relay routes appear on both nodes, not as unique devices across the service.
- Set new-node capacity to 20 and speed-rating target to 30 Mbps; allow capacity
  changes through the existing admin PATCH while preserving omitted values.
- See [deployment and verification handoff](docs/dashboard-client-downloads.md).

### Android — 0.14.0 / Windows — 0.17.0 / Backend unchanged 0.20.0

- Remember the last Internet-verified VPN method on the device and try it first
  on subsequent connections, including after restarting the app. Preserve every
  remaining fallback and confirmed cleanup; cancellation/failure never changes it.
- Show a short first-connection timing hint while connecting in all six languages.
- Store only the method ID, with no keys, endpoints, account or browsing history.
  See [handoff](docs/connection-method-preference.md).

### Android — 0.13.0 / Windows — 0.16.0 / Backend — 0.20.0 / Dashboard — 0.2.0

- Direct WireGuard falls back through a permanent RU intermediary, with verified
  exit IP, both-hop cleanup and concise progress. Other methods remain timed
  placeholders; Android remains one APK.
- INTERMEDIATE/FREE/PREMIUM groups, admin rename/group API, intermediate exclusion
  from customer selection, dashboard group summaries and filters.
- Account-wide Free balance includes unused active reservations; both clients show
  remaining time and reset. Audited server-only one-time allowance reset.
- **BREAKING (backend rollback):** migrations 0031/0032 require draining both-hop
  leases before downgrade. See [design and rollback](docs/wireguard-relay-quota.md).

### Android — 0.12.2 / Backend — 0.19.0 / Windows unchanged 0.15.0

- Established WireGuard access no longer depends on Android delivering HTTP
  heartbeats during sleep. Server-owned grants still enforce account/device/auth
  revocation, subscription deadlines, Free quota and short node expiry.
- Android keeps the verified tunnel during temporary API outages and reconciles
  after waking; confirmed revocation/expiry still stops it. Legacy servers retain
  bounded heartbeat behavior through capability negotiation.
- Hourly full VPN checks now run alongside managed customer connections. Customer
  grants/revocations remain runnable during checks; the separate probe does not
  occupy a customer address or enter the weighted load score.
- Add regressions for silent clients, access revocation, concurrent monitoring,
  load-weighted ratings and a real Android five-minute deep-Doze acceptance test.
  Source changes alone do not prove deployment or device acceptance; see
  [sleep stability handoff](docs/android-sleep-stability.md).

### Android — 0.12.1 / Windows unchanged 0.15.0

- После включения WireGuard API, heartbeat и проверка доступности сервера используют
  VPN-сеть и свежие HTTP-пулы, без переиспользования соединений прежнего маршрута.
- Временный сбой heartbeat повторяется в ограниченном окне; отзыв доступа,
  окончание сессии и ошибки авторизации по-прежнему останавливают VPN.
- Реальная проверка расширена до двух минут и нескольких heartbeat; прежний
  короткий тест 0.12.0 не подтверждал длительную устойчивость подключения.

### Backend — 0.18.1 / клиенты unchanged

- Исправлена первичная установка WireGuard на Ubuntu 26.04: firewall запускается
  отдельными шагами systemd, без Python hooks внутри AppArmor-профиля wg-quick.
  Ограничения AppArmor сохраняются; rollback удаляет только собственный drop-in.
- Добавление `timeweb-rus-001` (RU, все тарифы) проходит через существующие admin API,
  inventory и серверный планировщик; фактическая проверка и deploy — в handoff.

### Backend — 0.18.0 / Windows — 0.15.0 / Android — 0.12.0

- Restore real WireGuard through a new authenticated customer lease API and the
  main-server worker. Preserve Free daily quota, paid access, device revocation,
  confirmed cleanup and short node deadlines; add migration 0030.
- Android uses one APK with WireGuard, system VPN consent and foreground lifetime.
  Windows manages the official installed WireGuard client through UAC and detects
  conflicts with another VPN without disabling it.
- Confirm tunnel-bound DNS/HTTPS and expected server egress before Connected;
  preserve automatic fallback/progress for the remaining placeholder methods.
- See [client handoff](docs/client-wireguard.md) and PR #32 for exact build,
  deployment and real-connection acceptance evidence.

### Fleet dashboard — 0.1.0

- Serve the separate monitoring dashboard on the main server at `/dashboard/`,
  protected by an operator login/password over HTTPS. ChatGPT sign-in is not used.
- Protect both assets and metric responses; keep the read-only monitoring token
  out of the browser. Preserve credentials and the site across backend deploys.
- Backend remains 0.17.0; Windows 0.14.1 and Android 0.11.1 are unchanged in this
  dashboard change. Client WireGuard integration is the next step in this task.

### Backend — 0.17.0 / Ubuntu fleet helper — 0.1.0

- Add an explicit administrator API and durable Ubuntu WireGuard provisioning
  operations, executed by a separate worker with a pinned SSH inventory.
- Add staggered hourly cross-node VPN checks, passive observations, seven-day
  history and plan-aware country ratings. Full success requires handshake, DNS,
  HTTPS, expected egress IP and confirmed temporary-peer cleanup.
- Run scheduling and acceptance reporting on the main server independently of
  Codex/ChatGPT; node-local timers expire temporary access even if the worker stops.
- Migration 0029 adds independent fleet tables; legacy records remain untouched.
  Windows 0.14.1 and Android 0.11.1 remain placeholders; no client tunnels enabled.
- Private Sites monitoring and real DE/US acceptance are tracked separately from
  automated tests: [fleet lifecycle handoff](docs/fleet-lifecycle.md).

### Android — 0.11.1 / Windows — 0.14.1

- Fix current location when the primary geolocation provider cannot resolve or
  returns an error: native Windows and Android fall back to IPinfo over HTTPS.
  Android public location refresh no longer waits for account/country API calls.
- Windows displays the validated backend SemVer core from GET /version, like
  Android (for example, `0.16.0`); unavailable/invalid versions stay unavailable.
- Backend remains 0.16.0, schema unchanged. The 14 VPN placeholders remain in place.
  Build evidence and limitations: [location fix handoff](docs/client-location-fix.md).

### Android — 0.11.0 / Windows — 0.14.0 / Backend — 0.16.0

- BREAKING: remove the real VPN connection implementation, managed Xray engine,
  WireGuard runtime/keys, node agent, server profiles, obfuscators and provisioning.
  Old session/credential endpoints no longer exist. Upgrade clients together;
  do not use older clients to connect to the retired DE/US data plane.
- Keep a sequential executor with 14 independent adapter slots. Every shipped
  adapter waits 3 seconds and fails. Show current/previous method, support Cancel,
  stop after verified success when a future real adapter replaces its placeholder.
- Android remains one APK; no VPN/foreground consent or native engine dependency.
  Windows no longer requests administrator rights or a VPN DLL.
- Preserve authentication, account/devices, billing, support, locale and UI routes.
  Historical database mappings/quota accounting and migrations through 0028 stay;
  there is no schema/data deletion. Country metadata reports no live availability.
- Migration/rollback and exact build evidence: [reset handoff](docs/vpn-placeholder-reset.md).


### Android — 0.10.0 (code18), backend — 0.15.0, node agent — 0.3.0, engines — 0.2.0

- One Android APK with a private engine process; the separate companion is no
  longer required. One native VPN service handles WireGuard and managed methods.
- Preserve WireGuard candidates, then try the complete authenticated 20-profile
  server catalog, with bounded verification, confirmed stop and method comments.
- Add backward-compatible managed-plan issuance, isolated per-session listener
  blocks and pinned-CA TLS. Every access is revoked together on stop or expiry.
- Bounded VPN-bound DNS/HTTPS verification prevents a stalled system DNS lookup
  from blocking fallback. Tests exercise real encrypted TCP/UDP on every managed
  variant; live DE/US acceptance is separate and limited to three new attempts.
- Schema remains 0028; Windows remains 0.13.0. Scope and rollout evidence:
  [single APK plan](docs/android-single-apk-plan.md).

### Backend — 0.14.0 / node agent — 0.2.0, development acceptance in progress

- Authenticated, opt-in VLESS/REALITY leases for owned DE/US sessions; migration
  0028 persists issuance/revocation intent and node removal acknowledgement.
- Isolated Xray processes enforce bounded authorization and close established
  connections on revoke. Existing WireGuard cleanup cannot bypass managed cleanup.
- Android 0.9.0/code17 now controls the separately installed, identically signed
  companion through Binder v3, including real consent and tunnel-bound DNS/HTTPS.
  Update both preview APKs together; the earlier Binder v2 pair is incompatible.
  Windows remains 0.13.0; its new-engine wiring is still pending.
- This source change does not claim a deployed or verified real connection.
  Bounded trial and rollout: [docs/managed-vpn-acceptance.md](docs/managed-vpn-acceptance.md).

### Windows — 0.13.0 / Android — 0.9.0 (code17), transport task in progress

- Ordered candidates are tried until independent Internet verification succeeds;
  failed attempts must stop before the next starts. Cancellation stops the loop.
- Android monitors the selected candidate and shows its verified method.
- Windows and Android show brief localized attempt comments, including switching
  after a failed method. Android keeps the comment visible during verification;
  completion clears it. Development engine diagnostics expose only closed stage
  codes, never destinations, DNS names, profiles or exception messages.
- Windows fallback consumes the original server allowance during startup and
  verification. Expired attempts cannot connect or try another candidate;
  canceled attempts retain backend ownership when local cleanup fails.
- This is not yet delivery of the additional article protocols or managed engines.
  Scope, current limits and owner decisions:
  [docs/vpn-methods-from-article.md](docs/vpn-methods-from-article.md).

### Managed engine component — 0.1.0, in development

- Separate process and Android companion sources, pinned Xray MPL-2.0 core, typed
  private profiles and closed status/error responses. No raw engine config,
  traffic logs, direct DNS fallback or unverified Connected result. The unpublished
  sing-box prototype was replaced following the owner's license decision.
- Constructors accept 21 method/transport combinations with the pinned Xray
  core. Windows/Android dependency license checks exclude GPL/AGPL/LGPL; the
  REALITY limiter uses a separately tested MIT implementation.
- Android wiring and development server authorization are implemented in this
  task; Windows wiring, full article coverage and real device acceptance remain
  tracked in [docs/managed-vpn-acceptance.md](docs/managed-vpn-acceptance.md).

### Backend — 0.13.0 / Windows — 0.12.1 / Android — 0.8.1 (code16)

- Opt-in DELETE confirmation distinguishes persisted termination intent from
  acknowledged server peer removal. Legacy clients keep the same response.
- Windows and Android retain cleanup retries until the requested session has
  explicit confirmation; missing or malformed acknowledgements fail closed.
- Deploy backend before these clients. This does not enable OpenVPN fallback;
  external-client acceptance and compatibility are tracked in
  [docs/vpn-cleanup-confirmation.md](docs/vpn-cleanup-confirmation.md).

### Backend — 0.12.0 / клиенты unchanged

- Миграция 0027 и PostgreSQL-реестр OpenVPN credentials: неизменяемая привязка
  запроса, точный сохранённый сертификат для повторной доставки, устойчивый intent
  отзыва и отдельное подтверждение удаления на узле.
- Конкурирующие повторы не перезаписывают результат; поздняя выдача после отзыва
  запрещена. Полный CRL snapshot сохраняет уже подтверждённые отзывы.
- Реестр пока не подключён к публичному API, signer worker и node-agent.
  WireGuard sessions работают по прежнему пути. Handoff:
  [docs/openvpn-credential-ledger.md](docs/openvpn-credential-ledger.md).

### Backend — 0.11.0 / клиенты unchanged

- Первый этап OpenVPN TCP fallback: изолированный модуль подписания клиентского
  CSR и полного списка отзыва (CRL), с заменяемым интерфейсом выпуска сертификатов.
- Приватный ключ клиента остаётся на устройстве; идентификатор и clientAuth-права
  задаёт подписант. Проверяются подпись CSR, ключ CA и срок авторизации; срок
  сертификата ограничен одним часом. Публичная выдача сессий остаётся WireGuard-only.
- Это основа подписания, не работающий fallback в приложениях. Хранение выдач,
  доставка/применение CRL, отключение отозванных соединений и native-движки клиентов
  ещё не подключены. Handoff: [docs/openvpn-credentials.md](docs/openvpn-credentials.md).

### Android — 0.8.0 / Windows и backend unchanged

- Реальный VpnService/WireGuard adapter: системное разрешение, ephemeral key pair,
  foreground notification, connect/disconnect и существующие backend VPN sessions.
- Connected требует VPN-bound DNS/HTTPS, handshake, route identity и RX/TX growth;
  неподдерживаемые профили, ошибки и revoke останавливают tunnel и удаляют session.
- Durable account-scoped cleanup, восстановление после restart и защита от
  повторного POST при неизвестном исходе; backend/платежи не меняются.
- Android 0.7.2/code14 → 0.8.0/code15 (MINOR). Ограничения профилей, проверки и
  ручная приёмка: [docs/android-vpn-runtime.md](docs/android-vpn-runtime.md).

### Android — 0.7.2 / Windows и backend unchanged

- Повторная отправка OTP доступна через 60 секунд вместо 30; monotonic deadline
  сохраняется при повороте, смене языка и возврате к email.
- Метка текущего устройства использует Heliotrope/Christalle вместо кнопочного Viking.
- Уведомления убраны из настроек и отдельного экрана. Как в Windows, показываются
  автоматически по одному popup после входа; «позже» не отправляет ACK. Подтверждение
  и переход используют revision-aware ACK; при ошибке popup остаётся для повтора.
  Нет локального архива; отсрочка только в памяти текущего входа, expiry соблюдается.
- Android 0.7.1/code13 → 0.7.2/code14 (PATCH); handoff:
  [docs/android-otp-popup-polish.md](docs/android-otp-popup-polish.md).

### Android — 0.7.1 / Windows и backend unchanged

- Один выбор локации: автопилот, три лучших и все доступные страны; флаги и
  серверный рейтинг 0–100, включая ранее потерянный рейтинг автопилота.
- Текущие регион/IP компактно внутри блока подключения; кнопка остаётся UI preview.
- Отозванные устройства скрыты, текущая установка первая с яркой крупной отметкой.
- «Сообщения аккаунта» уточнены как уведомления сервиса; добавлено пояснение.
- Исправлены начала предложений во всех шести каталогах, расширена проверка текста.
- Общая полоса потери связи над версиями: Android default-network callback и
  ограниченный публичный GET /version; автоматическое восстановление, только foreground.
- Android 0.7.0/code12 → 0.7.1/code13 (PATCH). Handoff:
  [docs/android-location-connectivity-polish.md](docs/android-location-connectivity-polish.md).

### Android — 0.7.0 / Windows и backend unchanged

- Главная приведена к Windows: сводка аккаунта, автопилот/страна с фактическими
  странами API, текущие регион/IP, режимы защиты трафика. Кнопка подключения
  активна как UI preview и не запускает VPN; цепочка служебных кнопок убрана.
- Настройки получили значки Windows, подписи и красный выход; сообщения доступны
  в настройках, поддержка — из About. Устройства обновляются жестом на краю списка,
  даты показываются локально в читаемом виде, текущая установка помечена.
- Постоянная публичная debug-подпись и scoped installation fallback предотвращают
  новые устройства при дальнейших обновлениях/переустановке с тем же ключом.
  Уже существующий installation UUID сохраняется. Старые серверные записи не
  скрываются и не отзываются по совпадению имени. При переходе со старого debug
  APK требуется однократная переустановка из-за прежних случайных CI-ключей.
- Поддержка показывает имена/подготовку файлов, удаление по крестику и реальный
  прогресс записи multipart. Одна отправка, без «готово»; Back/draft guard сохранён.
  Opt-in Android диагностика с preview добавляется к тексту обращения: серверный
  structured diagnostics остаётся WINDOWS-only, Android не выдаётся за Windows.
- Android 0.6.5/code11 → 0.7.0/code12 (MINOR). Handoff:
  [docs/android-home-support-polish.md](docs/android-home-support-polish.md).

### Android — 0.6.5 / Windows и backend unchanged

- Фон значка APK изменён с Viking на Purple Heart `#5f22d9`; замок использует
  Mercury `#e4e4e4` для контраста. Исправленная симметрия и размеры сохранены.
- Android 0.6.4/code10 → 0.6.5/code11 (PATCH); handoff:
  [docs/android-otp-icon-polish.md](docs/android-otp-icon-polish.md); CI/artifacts — PR #25.

### Android — 0.6.4 / Windows и backend unchanged

- Область OTP-ссылок с отступами уменьшена с 80dp до 56dp при стандартном шрифте;
  48dp touch targets, перенос и 30-секундный resend сохранены. Rubik Medium,
  Christalle и подчёркивание согласуют ссылки с оформлением приложения.
- По замечанию владельца исправлена симметрия Android замка-сердца: дужка,
  сердечко и скважина имеют общую ось; launcher центрирован. Шапка и полный
  Android логотип используют исправленную геометрию, надпись не меняется.
- Android 0.6.3/code9 → 0.6.4/code10 (PATCH); handoff:
  [docs/android-otp-icon-polish.md](docs/android-otp-icon-polish.md), CI/artifacts — PR #25.

### Android — 0.6.3 / Windows и backend unchanged

- OTP resend/change email оформлены как подчёркнутые фиолетовые ссылки в компактном
  FlowRow над sign in, с переносом при крупном шрифте. Размер текста и 48dp touch
  targets сохранены; 30-секундный монотонный resend deadline не меняется.
- Общий About для live/fixture повторяет Windows 0.12.0: версии frontend/backend,
  FAQ-карточка, помощь с кнопкой обращения и исходное английское посвящение внизу.
  Две desktop-карточки адаптированы в вертикальные мобильные; build SHA и сообщения
  убраны из About. Fixture-инструменты доступны из Settings, build — в Scenarios.
- Android 0.6.2/code8 → 0.6.3/code9 (PATCH). Контракт и приёмка:
  [docs/android-about-otp-ui.md](docs/android-about-otp-ui.md); SHA/CI/artifacts — PR #25.

### Android — 0.6.2 / Windows и backend unchanged

- Версии frontend/backend перенесены из шапки в общую тонкую нижнюю полоску
  Christalle; она есть на auth/OTP и экранах аккаунта, под навигацией.
- Нижние safe drawing/IME отступы учитываются общим контейнером без повторного
  отступа внутри навигации. При клавиатуре полоска остаётся над ней.
- Флаг и центрированные English/native names сближены в selector и меню;
  приглушённый native name, порядок языков и сохранение выбора не меняются.
- Android 0.6.1/code7 → 0.6.2/code8 (PATCH). Handoff:
  [docs/android-language-ui.md](docs/android-language-ui.md); CI/SHA/artifacts — PR #25.

### Android — 0.6.1 / Windows и backend unchanged

- В общей шапке показана только проверенная числовая часть фактической backend
  SemVer: `0.10.0-dev.<run>+g<sha>` → `0.10.0`. Серверный runtime не меняется.
- Увеличены знак и PrettyLisaVPN; языки центрированы в отдельных колонках,
  native name приглушено. Узкие экраны и крупный шрифт используют две строки.
- Исправлены native-термины электронной почты и начальные строчные буквы во всех
  шести каталогах. Введённый текст, бренды, протоколы и данные API не преобразуются.
- Android 0.6.0/code6 → 0.6.1/code7 (PATCH); handoff и приёмка:
  [docs/android-language-ui.md](docs/android-language-ui.md), актуальные SHA/CI — в PR #25.

### Android — 0.6.0 / Windows и backend unchanged

- Добавлен выбор Chinese/English/French/German/Russian/Spanish с флагами и обоими
  названиями языка в правом верхнем углу общей шапки. Ручной выбор сохраняется;
  без него English, для подтверждённой RU-локации до VPN — Russian.
- Общая шапка на auth/OTP и остальных экранах: исходный знак, PrettyLisaVPN,
  frontend BuildConfig.VERSION_NAME и фактическая backend-версия GET /version
  либо локализованное «недоступна». Прежний development banner удалён.
- OTP resend/change email оформлены вторичными текстовыми ссылками над sign in;
  30-секундный монотонный cooldown сохранён без сброса при смене языка.
- Android 0.5.0/code5 → 0.6.0/code6. Контракты и приёмка:
  [docs/android-language-ui.md](docs/android-language-ui.md); SHA/run/artifacts — в task PR.

### Android — 0.5.0 / Windows и backend unchanged

- Подключены profile/devices/messages/subscription/support API и мобильная навигация.
- Добавлены ACK id+revision, обновление данных после мутаций, ciphertext journal для
  immutable support/payment retries, восстановление receipt и защита смены аккаунта.
- Поддержка отправляет diagnostics:null и выбранные через SAF ограниченные изображения.
- DISABLED/SANDBOX запрещают платёжные действия в UI/data layer; LIVE требует capabilities
  и повторной проверки price revision. Реальный provider не подключался.
- Android 0.4.0/code4 → 0.5.0/code5; ручной OTP-вход 0.4.0 подтверждён владельцем.
  Контракты, ограничения и CI evidence: docs/android-account-api.md и task PR.


### Android — 0.4.0 / Windows и backend unchanged

- Подключены существующие OTP/refresh/me/logout API с ANDROID installation identity.
- Refresh credentials шифруются Android Keystore AES-GCM и сохраняются атомарно без backup;
  bearer/OTP остаются в памяти. Добавлены restore, single-flight rotation, expiry/revoke,
  честный offline logout и защита от повторного refresh после неоднозначного сбоя.
- Обычный launcher использует auth-only live shell; offline fixture UI изолирован в
  instrumentation. VPN/платежи и остальные live-интеграции недоступны.
- Android 0.3.0/code3 → 0.4.0/code4. JVM/HTTP, Keystore и native UI проверки описаны в
  docs/android-auth-session.md; фактические SHA/run/artifacts — в task PR.


### Android — 0.3.0 / Windows и backend unchanged

- Перенесены auth/OTP, Home/countries/details/location, settings/devices/subscription,
  четыре payment routes, account messages и support receipt на debug-only ScreenSource.
- Добавлены confirmation/Back, loading/error/retry/empty/stale и fault scenarios.
  Сохранены Rubik/палитра/logo/mobile insets и прежняя design acceptance.
- Постоянный TEST DATA / NO VPN TUNNEL; имитация не создаёт туннель, не отправляет
  OTP/support, не списывает деньги. Release не содержит FixtureSource.
- Android 0.2.0/code2 → 0.3.0/code3. English base; шесть языков остаются отдельной
  задачей 0.4.0. CI и ограничения: docs/android-fixture-screens.md; evidence — task PR.

### Android — 0.2.0 / Windows 0.12.0 и backend 0.10.0 unchanged

- Перенесены брендовые поверхности, исходные logo contours, Rubik variable weights,
  карточки, кнопки enabled/disabled/loading, focus/error text fields и телефонная навигация.
- Home/Settings/About адаптированы под вертикальную прокрутку, крупный шрифт и insets.
  Добавлена локальная форма поддержки с email validation/recreation, без реальной отправки.
- CI проверяет текущий APK на API 26/35/36: 320/360/412dp, landscape, fontScale до 2.0,
  настоящую IME, system bars, native PNG/source identity. См. docs/android-design.md.
- Версия 0.2.0/code 2; API/VPN/payments и шесть языков ещё не подключены.
  Точные SHA/run/attempt, статусы и PNG — в task PR; следующая локализация отдельно.

### Android — план под Windows 0.12.0, version unchanged

- Эталон переноса обновлён до develop 78f5999 после Windows PR #21; история
  Windows 0.12.0 и начального Android 0.1.0 сохранена без изменения runtime.
- Добавлены требования шести языков, мобильного размещения выбора, English/RU
  auto-origin, хранения и проверки locale/гео/VPN races; локализация ещё не реализована.
- Обновлены архитектура, этапы, ближайший промпт и handoff PR #20.
- Android 0.1.0/code 1, Windows 0.12.0 и backend 0.10.0/schema 0026 unchanged.

### Android — 0.1.0 (первая версия) / Windows и Backend unchanged

- Создан отдельный Kotlin/Jetpack Compose проект: Gradle wrapper, pinned toolchain,
  debug APK, minSdk 26 / targetSdk 36, собственные versionName 0.1.0 / versionCode 1.
- Добавлены главная, настройки и «о приложении», Back/сохранение вкладки,
  брендовая палитра, Rubik с OFL и исходные контуры логотипа Windows.
- GitHub Actions собирает текущий checkout с source SHA и APK SHA-256; тот же APK
  проверяется на API 26/35/36, с instrumented navigation tests и native screenshots.
- API, VPN runtime и платежи ещё недоступны; никаких реальных подключений,
  списаний и новых backend изменений. Результаты и артефакты — в task PR.

### Android — архитектура и план переноса, version unchanged

- Зафиксирован аудит Windows 0.11.1 на develop 69ab8d1: карта экранов/API,
  дизайн-токены, Kotlin/Compose слои и замена Windows native-зависимостей.
- Разделены протокольный каталог и реальные runtime capabilities; первый
  VPN-этап — WireGuard IPv4 full tunnel, остальные профили gated/disabled.
- Документированы support diagnostics WINDOWS-only с безопасным null для Android,
  legacy NATIVE policy, first-candidate/no-fallback и service ownership GoBackend.
- Добавлены этапы переноса, критерии приёмки и ссылка из apps/android/README.md.
- Только документация: Android APK/проект ещё не создан; backend 0.10.0,
  Windows 0.11.1, schema 0026 не меняются. Новая сборка/deploy не выполнялись.

### Windows — 0.12.0 / Backend — 0.10.0 unchanged

- Добавлены English, Russian, Chinese, Spanish, German и French для всего UI,
  ошибок, диалогов и accessibility labels, с сохранением технических английских имён.
- Выбор флага и English/native названий внизу sidebar, клавиатура и сохранение выбора.
- По умолчанию English; подтверждённая исходная локация RU до VPN выбирает Russian.
  Ручной выбор имеет приоритет, ответы после смены VPN-состояния игнорируются.
- Даты/цены/страны учитывают язык; формы, auth и VPN сохраняют состояние.
- Native UI review снимает текущую сборку на шести языках. Результаты — в task PR;
  реальные провайдеры и backend не меняются. См. docs/windows-localization.md.

### Документация — актуальный статус на 2026-10-19

- Исправлены устаревшие описания backend-каркаса, отсутствующей аутентификации,
  неподключённого Home flow и якобы отсутствующего development deployment.
- Добавлена единая сводка реализованных модулей, фактической приёмки, source/build
  SHA, runtime/deploy и backlog. Исторические handoff-записи явно отделены от неё.
- OTP остаётся на паузе; inbox поддержки и полный Windows VPN data plane не
  объявляются проверенными. Реальный платёжный провайдер остаётся отдельной задачей #18.
- Version unchanged: Windows 0.11.1, backend 0.10.0, schema 0026; только документация.

### Windows — 0.11.1 / Backend — 0.10.0 unchanged

- Fixed: Home refreshes `/me` on entry so changed device counts and plans do not
  remain hidden behind the restored profile cache. Long runtime versions stay
  inside the sidebar with ellipsis and the complete tooltip.
  Public location uses a fixed native HTTPS request because the generic plugin's
  automatic Origin header is rejected by the free provider. TLS and general HTTP
  protections remain enabled.
- Added native Windows acceptance against actual development HTTPS, disposable
  identities, refresh rotation/logout, optional email OTP with manual encrypted handoff,
  and isolated sandbox lifecycle/race/restart checks. No live payment provider.
  Owner-assisted OTP is paused by request and explicitly reported as unverified.
- Evidence and limits: docs/windows-development-acceptance.md and task PR #17.

### Backend — 0.10.0 / Windows — 0.11.0

- Added: server-declared capabilities for MIR, BANK_CARD, ALIPAY_WECHAT and CRYPTO,
  including available currencies, recurring currencies and explicit provider mode.
- Backend enforces the matrix at admission and freezes accepted recurring terms;
  capability changes invalidate stale revisions.
- Windows displays unsupported routes disabled, describes recurring/one-time terms,
  and permits mutation/browser checkout only for explicit LIVE capabilities.
- Disabled, sandbox and legacy responses remain read-only. No real provider,
  charge or binding configured. Database schema unchanged (0026).

### Backend — 0.9.0 (Windows unchanged: 0.10.0)

- Added: persistent simulated mandate lifecycle (migration 0026), including recovery
  from saved 0.8.0 receipts. Sandbox renewals retain the active authority; method
  replacement revokes the old authority and cancellation stops recurring payments.
- Hardened: contradictory method-change/revocation confirmations and failed receipts
  containing mandate mutations stay PENDING for reconciliation.
- Tested: exact calendar-month extension once, preserved paid dates/contracts,
  cancellation/mandate state, failures/timeouts, rollback, notification replay and races.
- Real charges/bindings remain disabled; the sandbox is opt-in in development/test.

### Backend — 0.8.0 (Windows unchanged: 0.10.0)

- Added: opt-in development/test payment adapter with PostgreSQL receipts and
  deduplicated notifications (migration 0025). Default billing remains disabled.
- Added: server-only CLI for delayed success, decline and payment cancellation;
  conflicting events cannot replace terminal receipts or settle a payment twice.
- Added: tests for subscription/renewal/cancellation, notification races, lost
  responses, settlement rollback and recovery with fresh database pools.
- No payment SDK, external payment service, credentials, public simulation controls
  or real charges. Enable only on an isolated development database; see
  docs/billing-sandbox.md and the task PR for actual validation status.

### Backend — 0.7.0 (Windows unchanged: 0.10.0)

- Added: private billing POST/status endpoints, account-scoped persistent idempotency,
  immutable quotes, price-revision admission and one pending operation per account.
- Added: replaceable sandbox provider port and leased/fenced durable reconciliation,
  including recovery from accepted-but-lost responses and local transaction failures.
- Added: append-only confirmed contracts and verified mandate/cancellation application;
  renewal preserves fixed prices and extends the paid period exactly once (migration 0024).
- Safety: no live adapter, credentials or real charges enabled; default new requests
  return BILLING_DISABLED. Test provider runs only under explicit test injection.
- Compatibility, uncertainty/manual reconciliation and actual validation/deploy evidence:
  docs/subscriptions-ui.md and task PR.


### Backend — 0.6.0 / Windows — 0.10.0

- Added: authenticated read-only billing overview, stable cross-device revisions
  and UTC/group-scoped monthly RUB/USD offers with independently discounted prices.
- Added: client groups, scheduled PostgreSQL catalogue with private CAS publication
  and immutable confirmed subscription price snapshots (migration 0023).
- Windows now displays server data and disables payments while the provider is
  unavailable; manual Platinum stays outside sales, historical unknown prices stay null.
- Temporary owner-authorized Premium prices: 199 RUB / 2.99 USD, regular 299 / 3.99.
- Compatibility: additive schema/API/capability. Payment operations and provider
  are not implemented. Exact current-source CI/native/development evidence: task PR.


### Backend 0.5.0 — права подписки

- Отмена автопродления сохраняет Premium до оплаченного срока; единая политика /me/VPN/messages.
- /me дополняется сведениями о подписке и правах; существующие поля совместимы.
- Открытые платные VPN-сессии учитывают истечение и продление; durable peer cleanup.
- Миграции 0021/0022: отмена автопродления отдельно от срока; ручной Platinum с правами Premium.
- Free: без рекламы, час/сутки UTC на аккаунт, durable резервации и возврат остатка после peer cleanup.
- Правила суточного лимита и ограничения удаления offline peer: docs/subscription-entitlements.md.

### Backend — 0.4.0 / Windows — 0.9.0

- Added: private support POST/status API, transactional requests, sanitized images,
  account-scoped idempotency and PostgreSQL delivery outbox (migration 0020).
- Added: app-helper@prettylisavpn.com → help@prettylisavpn.com mail with a separate
  Timeweb credential, fixed envelope, validated Reply-To and durable retries.
- Added: Windows SupportSender, stable retry UUID/snapshot, receipt/status UI and
  current-source native capture of recovery after a lost acceptance response.
- Privacy: strict diagnostic whitelist, ownership-checked session IDs, image
  metadata removal, quotas and 30-day content retention with deduplication tombstones.
- Compatibility: additive API/schema. SMTP acceptance differs from inbox delivery;
  exact checks, builds, deployment and remaining limitations are in the task PR.


### Backend — 0.3.0

- Added: authenticated JSON v1 account messages, immutable localized revisions,
  schedules, priorities and audiences by account/plan/platform/SemVer range.
- Added: durable account-wide, idempotent acknowledgement; an ACK on Windows
  removes that revision from subsequent Android/other-device requests.
- Added: trusted server-only publish/withdraw CLI with explicit redisplay policy;
  no public admin endpoint, arbitrary URL, HTML or executable content fields.
- Compatibility: migration 0019 is additive; Windows stays 0.8.0. Other platforms
  receive messages after implementing the common contract in their own clients.
- Validation and actual deployment status: task PR; docs/account-messages.md.

### Documentation — карта Windows 0.8.0

- Added: сводная схема экранов/popup, таблица маршрутов, auth/возвраты/ошибки,
  подготовленный платёжный flow и фактическая доступность интеграций.
- Changed: ссылка в README и правило актуализации карты в AGENTS; карта учитывает
  backend 0.2.0 и реализованный last_login_at после merge PR #8.
- Version unchanged: Windows 0.8.0, backend 0.2.0; только документация.

### Backend — 0.2.0

- Added: nullable UTC `last_login_at` on device responses, persisted only after
  successful OTP login in the same transaction as the new auth session.
- Fixed: device revocation atomically invalidates auth sessions and terminates
  PENDING/ACTIVE VPN sessions, with durable peer cleanup across node outages.
- Fixed: provision/revoke races, concurrent cleanup and premature reuse of an
  unremoved peer public key or client address. Cleanup acknowledgement is durable.
- Compatibility: additive migration 0018 leaves legacy timestamps null; refresh,
  listing, renaming and VPN connect do not change last login. Windows remains 0.8.0.
- Validation: current CI/source/build SHA and screenshot provenance are recorded
  in the task PR and docs/devices-ui.md; development rollout is separate.

### Backend infrastructure — version unchanged (0.1.0)

- Changed: runtime-версия CI из pyproject: `<base>-dev.<run>+g<полный SHA>`;
  отдельные теги/каталоги SHA/run/attempt и сохранённые runtime metadata/image ID.
- Fixed: rollback использует сохранённый env/образ без pull, rebuild и миграций;
  точное JSON-сравнение `/version` допускает пробелы, отвергает неверную версию.
- Validation: offline contract tests и реальные ограничения Cloud, исторический
  CI/deploy и необходимые доступы описаны в docs/backend-cloud-handoff.md.
- Compatibility: версия пакета, схема БД и HTTP API не изменены;
  реализация CI не означает, что новый runtime уже развёрнут на стенде.

### Windows — 0.8.0

- Added: сообщения аккаунту после входа/восстановления сессии: JSON-заголовок,
  абзацы, списки, категории новостей/обновлений/акций и внутренние переходы.
- Added: серверное подтверждение ID + revision; показ не означает прочтение,
  «позже» не записывает прочтение, ошибки подтверждения допускают повтор.
- Added: очередь, срок действия, отмена при смене аккаунта, ожидание других
  modal-окон и безопасный текстовый fallback для будущих блоков/действий.
- Compatibility: отдельный MessagesClient и предлагаемый кроссплатформенный
  API v1; backend 0.1.0 не изменён. При отсутствии API нет popup и блокировки входа.
  Серверное хранение/аудитория/общие подтверждения — docs/account-messages.md.
- Validation: итоговые HEAD/build SHA, все CI runs и native screenshots в PR.

### Windows — 0.7.0

- Changed: «о приложении» без eyebrow и окружения, с frontend/backend версиями.
- Added: пустой раздел FAQ и popup «помощь и поддержка»: тема, описание,
  email для ответа, до трёх скриншотов и отключаемые технические данные.
- Added: безопасная проекция версий/состояния сессий, предпросмотр состава,
  проверка формата/размера скриншотов и интерфейс будущего отправителя.
- Added: подпись «inspired by love of my life, Lisa» внизу экрана.
- Compatibility: backend 0.1.0 не изменён; отправка пока недоступна, реального
  адресата и backend endpoint нет. Контракт и этап подключения — docs/support-ui.md.
- Validation: финальные SHA, все CI runs и native screenshots фиксируются в PR.

### Windows — 0.6.1

- Changed: экран устройств без надписи «аккаунт», пояснения разделены строкой.
- Changed: вместо платформы — стабильный ID и дата добавления; совпадающие
  сокращения ID разворачиваются полностью. ID виден и перед отзывом доступа.
- Added: отображение последнего входа из необязательного last_login_at;
  отсутствующее значение — «нет данных», updated_at не подменяет дату входа.
- Compatibility: текущий backend 0.1.0 совместим и не изменён; last_login_at
  пока только клиентское расширение контракта, см. docs/devices-ui.md.
- Validation: итоговые SHA, CI runs и native screenshot фиксируются в PR.

### Windows — 0.6.0

- Added: выбор способа оплаты перед оформлением/продлением: «мир», банковские
  карты (Visa/Mastercard/UnionPay/AmEx), Alipay/WeChat Pay и криптовалюта, с иконками.
- Changed: выбранная валюта определяет порядок/предвыбор: RUB → «мир», USD →
  банковская карта. Регион задаёт начальную валюту; ручной выбор имеет приоритет.
- Added: отдельная кнопка «перейти к оплате». До её нажатия нет backend-операции
  и открытия браузера; цена/валюта/предложение фиксируются при открытии окна.
- Compatibility: в предлагаемый billing-контракт добавлен payment_route;
  backend 0.1.0 и реальные провайдеры по-прежнему отложены владельцем.
- Validation: финальные SHA, все CI runs и native screenshots фиксируются в PR.

### Windows — 0.5.0

- Fixed: симметричная восьмизубая шестерёнка настроек с общим центром.
- Added: экран подписки с данными backend: уровень, срок, текущая стоимость,
  месячные цены в RUB/USD и необязательные зачёркнутые цены акции.
- Added: выбор основной валюты по последней стране до VPN (RU → RUB, иначе USD)
  и ручное переключение отдельно для аккаунта; IP/город не сохраняются.
- Added: оформление, продление, изменение способа оплаты и подтверждение отмены
  через отдельный клиентский адаптер; внешнее подтверждение не считается оплатой.
- Compatibility: backend source 0.1.0 не менялся; API и платёжный провайдер
  реализуются позже по решению владельца. Без API показывается недоступность,
  без выдуманных цен. Данные в UI review только синтетические.
- Validation: финальные SHA, все CI runs и native screenshots фиксируются в PR.

### Windows — 0.4.4

- Changed: подпись подписки — «управление подпиской и платежами»; выход —
  «завершить сессию на этом устройстве».
- Compatibility: backend 0.1.0, платежи и поведение приложения без изменений.
- Validation: финальные SHA, все CI runs и native screenshot фиксируются в PR.

### Windows — 0.4.3

- Changed: убрана надпись «приложение» над настройками, подписка расположена перед
  устройствами. Подпись подписки — «управление подпиской и картой» (четыре слова).
- Compatibility: экран подписки пока пуст; backend 0.1.0 и платежи без изменений.
- Validation: финальные SHA, все CI runs и native screenshot фиксируются в PR.

### Windows — 0.4.2

- Added: пункт «подписка» в настройках с иконкой карты; открывает пустой экран
  с заголовком и возвратом в настройки. Управление оплатой пока не реализовано.
- Compatibility: backend 0.1.0, платежи и VPN-поведение без изменений.
- Validation: финальные SHA, все CI runs и native screenshots фиксируются в PR.

### Windows — 0.4.1

- Changed: из правого блока Home убраны подписи «подключение» и
  «выбор сайтов появится позже»; карточки режимов и их поведение сохранены.
- Compatibility: backend 0.1.0 и VPN-маршрутизация без изменений.
- Validation: финальные SHA, CI и native screenshot фиксируются в PR.

### Windows — 0.4.0

- Changed: Home подписан home, email — аккаунт; статичный статус аккаунта удалён.
- Added: блок «что защищаем» — весь трафик, только выбранные сайты, кроме выбранных
  сайтов. Два выборочных режима отключены с «скоро»; реальная маршрутизация отложена.
- Added: после CONNECTED показаны публичные параметры действующего соединения
  небольшим приглушённым текстом и в раскрываемых подробностях, без ключей клиента.
- Compatibility: backend 0.1.0 и VPN-маршрутизация не менялись; adapter metadata
  optional, отсутствие сведений не блокирует подключение/отключение.
- Validation: финальные SHA, runs и native screenshots будут записаны в PR после
  завершения всех проверок, без дополнительного docs push.

### Windows — 0.3.0

- Changed: домашний экран — dropdown с автопилотом, топ-3 по рейтингу и всеми
  доступными странами по алфавиту; круглыми флагами и сохранением выбора аккаунта.
- Changed: кнопка и статус подключения находятся слева; правая панель оставлена пустой.
- Added: ⭐ для premium и 💎 для platinum; клиент готов принимать platinum,
  backend-тарифы и платежи в этой задаче не менялись.
- Added: текущие город, страна и внешний IP через заменяемый HTTPS-провайдер,
  обновление раз в минуту и после смены сети/VPN; старые ответы не перезаписывают новые.
- Compatibility: backend 0.1.0 и VPN-контракты сохранены; прежний статичный статус
  аккаунта пока сохранён. Подробности и ограничения — docs/home-screen.md.
- Validation: финальные SHA, все CI runs и native screenshots фиксируются в PR
  после окончания проверок, без дополнительного docs push.

### Windows — 0.2.1

- Fixed: PrettyLisaVPN сохраняет точное написание в заголовках и сообщениях об ошибках.
- Changed: заголовок входа — «вход по email», подсказка над «продолжить» без точки.
- Compatibility: API, backend 0.1.0 и VPN-поведение не менялись.
- Validation: финальные SHA, workflow и native screenshots фиксируются в описании PR
  после завершения всех проверок; отдельный docs commit для результатов не создаётся.

### Windows — 0.2.0

Переход на 0.2.0 применён к package.json, Cargo.toml, tauri.conf.json
и собственной записи Cargo.lock. Выпуск ещё не опубликован; новую сборку
подтверждает отдельный Windows run в журнале продолжения.

- Added: кастомные оконные кнопки, общий заголовок с исходным замком, навигация
  иконками, настройки с устройствами и выходом из аккаунта.
- Changed: прозрачный фон замка с контрастным светлым знаком, строчные подписи,
  приглушённые версии, отключённая навигация во время входа/OTP.
- Changed: упрощён экран входа: «отправим одноразовый код» и ненавязчивый placeholder
  example@email.com, не влияющий на введённое значение.
- Changed: фиксированное окно 960 × 640 со скруглением, отдельная прокрутка списков,
  две колонки на Home, локально включённый Rubik.
- Added: версии frontend/backend внизу sidebar; backend читается из GET /version,
  ошибка получения не блокирует интерфейс.
- Compatibility: backend API/VPN-логика не менялись; /devices перенаправляется
  в /settings/devices. Проверка версии реального backend остаётся в handoff.
- Validation: 206 тестов, native Windows build 0.2.0 и UI capture прошли для
  PR head `b0f559dda4f7aa14d1e55dddbc0822e46fbce4c1`, фактический build SHA
  `cabd1b49f1766c64bc1a54fae754e9ce805c537c`:
  [Windows run](https://github.com/romankenig/PrettyLisaVPN/actions/runs/38941095884).
  Это UI review с synthetic fixtures, не подтверждение production VPN.

### CI — без повышения версии приложения

- Fixed: Windows window capture больше не запускает сценарий нового интерфейса
  на старом exe из фиксированного run; сборка и capture используют общий workflow
  текущего commit.
- Fixed: ограниченный native PowerShell timeout увеличен с 20 до 60 секунд;
  повторный запуск workflow может перезаписать одноимённый артефакт.
- Added: обязательная проверка всех Actions events и финальных jobs последнего
  remote HEAD, включая проверки после docs commit.

### Документация — без повышения версии приложения

- Added: независимый SemVer, правила build identity, changelog и дальнейших задач,
  закреплённые в docs/versioning.md и AGENTS.md.
- Recorded: текущий legacy runtime-формат backend dev-SHA и отдельная задача
  перехода его CI/deploy/rollback. Развёртывание в этой задаче не менялось.

## Shared FAQ development release — 2026-11-18 UTC

### Shared FAQ — website 0.7.1, Windows 0.31.2, Android 0.30.2, Chrome 0.5.1, iOS 0.6.1, macOS 0.5.1

- Synchronize nine questions and answers across the website and existing apps in
  all six languages from one checked catalogue. Keep the start question without
  the Android/Windows qualifier; format PREMIUM benefits with emoji and preserve
  uppercase. Split long answers into paragraphs and troubleshooting into steps.
- Add simple instructions for choosing services that use VPN, saving and
  reconnecting, with accurate platform limits and existing support/document links.
  See [handoff](docs/shared-faq.md). Backend and VPN engines are unchanged.

Released through develop `2ac1e72b31ef66e8caba10cc4391bd759e11fe5c`
([PR #106](https://github.com/romankenig/PrettyLisaVPN/pull/106)).
Website 0.7.1 is live; Windows 0.31.2, Android 0.30.2/code 61, Chrome 0.5.1,
iOS 0.6.1 and macOS 0.5.1 are published through the verified development publisher.
All six release workflows and five publisher jobs passed. Published FAQ contents
match the shared catalogue in all six languages. Exact CI artifacts, binary hashes,
source/run/attempt, live checks and Apple unsigned limitations are recorded in the
[release handoff](docs/shared-faq.md#development-release--2026-11-18-utc).
No stable release tags, backend deployment or VPN-node changes are part of this release.

## Development reports — 2026-11-15 UTC

### Reports — backend 0.42.0 / dashboard 0.9.0 / managed engine 0.7.0

- Default seven-day speed analytics now aggregate seven completed GMT+3 days
  from original counters. Add per-service daily availability, random public
  samples and VPN routes, minute retries and recovery-time scores, plus selected
  service counts/shares in open sessions and private UNKNOWN rule evidence.
- Product analytics include DEMO, tariff shares over time, device platforms,
  average connected-session duration and histograms to disconnect/first silence.
  Missing or incomplete observations remain explicitly unobserved.
- Windows 0.28.2 and Android 0.27.4 transmit configured selection metadata.
  Migration 0049; backend and node helpers must precede client rollout. No client
  screen changes. See [report definitions and handoff](docs/report-analytics.md).


Released through develop `6177e2e53da41413f60385686d9f1f8e425b0492`; backend
Actions run `43690059961`, attempt 1. Dashboard artifact `14119015678` and
matching node engine artifact `14118201842`; exact build identities, checks and
client publication evidence: [PR #82](https://github.com/romankenig/PrettyLisaVPN/pull/82).
This is a development release, without stable release tags.

## Исходная база при принятии правил — 2026-10-16

Windows и backend объявляют 0.1.0 в исходных манифестах. Предыдущая история
релизов здесь не реконструируется и стабильный выпуск задним числом не объявляется.
