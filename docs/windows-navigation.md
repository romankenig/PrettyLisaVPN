## Chrome — проверка Connect

После установки совместимого Connect повторная проверка на экране «Остался один шаг»
продолжает вход. [Совместимость с версией из магазина](chrome-connect-120.md).
Маршруты Windows и API не менялись.

## Повторный переход к оплате

Тестовый контур. В разделе подписки выбор пакета и покупка идут до данных плана
и отмены. Возврат в приложение обновляет состояние без автоматического платежа.
Нажатие на оплату выбранного пакета запрашивает новый переход в веб-кабинет.
[Правила повторного выбора](subscriptions-ui.md#повторный-выбор-пакета).

# Windows 1.3.3 — синхронизация настроек

Тестовый контур. Маршруты прежние. Синхронизация настроек зарегистрированной сессии
начинается через 3 секунды после входа или восстановления и повторяется через 20 секунд
после ответа, включая «Настройки» и «О приложении». Переходы между экранами не
сбрасывают таймер. Выход или лимит устройств останавливает синхронизацию, DEMO её
не запускает. Удалённые изменения применяются при отключённом VPN.
[Редактор Android](android-tv.md#удалённая-настройка-сервисов).

# Android TV 0.3.0 — боковое меню

«Главная», «Настройки» и «О приложении» используют те же иконки, что на телефоне.
В «Настройках» открываются «Подписка», «Устройства» и дополнительные настройки.
Пока открыт вложенный экран, подсвечен родительский раздел. Для поддержки это
«О приложении». Интеграция с API не менялась. [Проверка](android-tv.md#навигация-030).

# Windows 1.3.2 — выбор срока Premium

В подписке при наличии закрытых пакетов выбор строки меняет выделение и итог на единственной кнопке. Нажатие кнопки передаёт исходный ID через одноразовый переход в личный кабинет. Сайт проверяет действующий пакет и открывает оплату без повторного выбора. При несовпадении суммы оплата блокируется. Просмотр USD без маршрута не открывает браузер. Отмена подписки остаётся отдельным действием.

# Android 1.3.3 — сканирование

Тестовый контур. В «Устройствах» значок QR и подпись в правом верхнем углу открывают один и тот же сканер. Подтверждение входа на ТВ и возврат без подтверждения сохранены. Windows без изменений.

# Устройства — Windows 1.3.1

Тестовый контур. Настройки → Устройства → активная карточка → редактор → назад к списку. Отзыв доступа открывает отдельный диалог. При лимите устройств доступен отзыв, редактор закрыт. Реализованы загрузка и сохранение с контролем ревизии через backend 1.9.0. «Обновить» заново загружает состояние устройства и сбрасывает несохранённый выбор. [Режимы и применение](android-tv.md).

# Целевые кнопки сообщений — Windows 1.1.1

Реализованные переходы `OPEN_SUBSCRIPTION`, `OPEN_SETTINGS`, `OPEN_ABOUT` и внешние
HTTPS-ссылки сохраняют свои назначения. Их активация отправляет отдельное событие
backend 1.6.2; внешняя ссылка — после принятия браузером. Закрытие/крестик/Escape
событие цели не отправляют. Сбой учёта не блокирует переход; прежний ACK закрытия
остаётся независимым. Dashboard 0.22.1 использует новый счётчик для «Подтверждено»
и графика. Это реализованная интеграция в исходниках; фактическая выкладка и native
capture фиксируются в PR. См. [handoff](message-target-actions.md).

# Рассылки — dashboard 0.20.0 / backend 1.6.0

В общей приватной навигации добавлены `/dashboard/messages` и вариант с trailing
slash. Реализованы создание/редактирование черновика, выбор аудитории, предпросмотр,
тестовая отправка, подтверждение публикации/отзыва, просмотр статистики и копирование.
UI подключён к новым backend API; фактическая выкладка проверяется отдельно.
Навигация Windows и других клиентов не меняется. См. [handoff](message-campaigns.md).

# Windows 0.37.0: журнал диагностики

## Chrome 1.3.0: сообщения аккаунту

Продакшен; Windows и backend — version unchanged. После входа или открытия popup
с сохранённой сессией активный зарегистрированный аккаунт получает GET /messages v2.
DEMO и pending-device кабинет не запрашивают сообщения. ONCE закрывается после ACK;
NEXT_VISIT возвращается при новом открытии popup; REQUIRE_LINK разрешает закрытие
после успешного открытия HTTPS в фоновой вкладке, без ACK. Закрытие самого окна Chrome
не подтверждает сообщение и не останавливает VPN. Внутренние кнопки ONCE ведут
в подписку/настройки/о приложении после ACK. Это интеграция существующего backend,
не ожидающий реализации контракт. [Проверки и ограничения](chrome-account-messages.md).

## Chrome 1.2.0 / Windows 1.1.0 / macOS 0.9.0: установка Connect

Тестовый контур и Продакшен; macOS только тестовые сборки до нотарификации.
Первичная установка Chrome → отдельная вкладка → проверка компонента приложения.
Если компонент доступен, сразу вход; иначе экран установки → скачивание пакета
для ОС → пользователь открывает установщик → автоматическая проверка → вход.
OTP/DEMO недоступны до готовности компонента и постоянного ID. Закрытие popup
не удаляет настройки; повторное открытие возобновляет проверку. Старая регистрация
не должна перекрывать новый компонент приложения: предусмотрен второй host alias.
Windows UI-маршруты не изменены, компонент добавлен в установщик. Новый backend
контракт не требуется. Публикация и CI: [handoff](chrome-connect-120.md).

Тестовый контур; backend 1.5.0. О приложении → Поддержка → «что будет приложено»
показывает Windows diagnostics v4 с журналом до 100 событий и последним сбоем.
Существующий checkbox включает/исключает технические данные из обращения.
Снимок фиксируется при первой отправке и повторяется без изменений при неизвестном
результате. Журнал очищается при выходе/смене аккаунта и закрытии приложения.
Новых маршрутов, auth guards и внешних переходов нет; приём v4 реализован в backend,
его тестовое развёртывание должно предшествовать публикации Windows.
См. [контракт и проверка](windows-0370.md).

# Windows 0.36.1: настройки, подписка и поддержка

Тестовый контур. Настройки → Расширенные настройки: сокращены пояснения,
поведение тумблера и способов прежнее. Настройки → Подписка: компактная ширина,
существующий переход оплаты в браузер сохранён. О приложении → Поддержка:
технические данные используют совместимые коды v1; отказ после обрыва соединения
исправлен в сериализаторе. Новых маршрутов и auth guards нет. Журнал событий
предложен в [handoff](windows-0361.md), но пока не реализован и требует отдельного
backend-контракта. Текущая форма использует существующий рабочий endpoint.

# Windows 0.36.0: локализация, фоновые страны и рекомендации

Тестовый контур. Главная → подключение/отключение и статусы локализованы во всех
языках. Обновление стран проходит без дополнительной надписи и сохраняет доступ
к загруженным вариантам. «Кроме выбранного» → «Выбрать сервисы» → «Рекомендуемые
сервисы» меняет только черновик; «Отмена» отбрасывает его, «Сохранить» использует
существующее отключение перед применением правил. Telegram сохраняет прежний
фиксированный внешний переход. Новых маршрутов/auth guards/backend API нет;
ожидающей серверной интеграции нет. См. [Windows 0.36.0](windows-0360.md).

# Windows 0.35.0: устройства, настройки и Telegram

Тестовый контур. Главная показывает N из 5 (DEMO: из 1). Настройки → Устройства
повторяет GET при кратком обрыве сети. Настройки → Расширенные настройки: тумблер
автоподбора, карточки методов и общий скролл; сохранение маршрута ждёт отключения.
О приложении → карточка Telegram между FAQ/поддержкой и документами → фиксированный
канал во внешнем браузере. Ошибка открытия допускает повтор. Главная → ошибка
очистки → «Завершить отключение» → после подтверждения можно подключиться снова.
Это реализованные переходы с существующим backend; новой ожидающей интеграции нет.
Устройства → подтверждение отзыва → до трёх попыток того же DELETE при временном
сбое → закрытие подтверждения и обновление списка. При постоянной ошибке диалог
остаётся для повтора; смена аккаунта или уход с экрана прекращает повторы.
См. [проверки и ручную приёмку](windows-0350.md).

# Chrome 0.11.1: отзывчивость действий

Тестовый контур. Открытие popup не перезапускает проверку соединения. Действия
на экранах аккаунта/поддержки прерывают только фоновое обновление аккаунта;
настройки методов сохраняются локально до сетевого обновления.
Поддержка → Отправить → при потерянном ответе автоматическая проверка того же
request_id → «обращение принято» при подтверждённой квитанции. При неизвестном
результате сохраняется прежний экран безопасного повтора и вложения. Это реальная
интеграция с существующими POST/GET backend, не заглушка.
См. [проверки Chrome 0.11.1](chrome-0111.md).

# Chrome 0.11.0: выбор сайтов и установка

Тестовый контур. Главная → Что защищаем → Всё / Выбранное / Кроме выбранного → Выбрать
сервисы → каталог и маски сайтов → Сохранить либо Закрыть без сохранения.
Для DEMO доступен только режим Всё. Правила реально применяются в Chrome PAC;
каталог использует существующий backend API, отложенной интеграции нет.
Выбор способов доступен только в Настройки → Расширенные настройки: тумблер автоподбора и чекбоксы
доступных методов. Ручной ввод ID нативного компонента из UI удалён: общий
установщик подготавливает его до загрузки расширения. Подтверждение Chrome
«Загрузить распакованное расширение» остаётся частью установки.
Подробности и ограничения: [Chrome 0.11.0](chrome-0110.md).

# Chrome 0.10.0: способы подключения и состояния действий

Продолжение той же задачи: AUTO после ошибки проверки сети делает до трёх
попыток через разные разрешённые узлы. Во время подтверждённого удаления прежней
сессии остаётся состояние подключения с возможностью отмены, а старый прокси
сохраняет блокировку прямого трафика. Явно выбранные страна и способ с `+` не
подменяются. Новый нативный профиль начинает с VLESS Reality без посредника;
сохранённый выбор остаётся прежним. Backend 1.4.0 уже обновлён на обоих
production-серверах по разрешению владельца; новая логика AUTO сначала проходит
тестовую приёмку, итог фиксируется в [handoff](chrome-native-0100.md).

Тестовый контур. Главная → название способа подключения либо Настройки →
Расширенные настройки → выбор способа. Для нативных протоколов нужен отдельный
Windows-компонент из папки `native` архива расширения; экран показывает ID для
установщика, статус доступности и кнопку обновления. Смена способа сначала
подтверждает отключение прежней сессии. Backend 1.4.0 реализован в этой задаче;
реальная интеграция и выкладка фиксируются в [handoff](chrome-native-0100.md).
На главной название способа и ссылка входа для гостя находятся на отдельных
строках, чтобы оставаться различимыми самостоятельными действиями.

Общий индикатор виден во время действий на всех экранах. Ошибка VPN относится
к главной; поддержка показывает собственный результат отправки. В устройствах
отозванные записи исчезают после подтверждения. Страны показывают число рейтинга
и три полоски, как в Android. Windows-приложение и его маршруты не меняются.

# Android 1.0.2: прямая оплата и возврат

Продакшен, затем синхронизация тестового контура. Экран подписки → «Купить» либо
«Продлить» для действующего PREMIUM → одноразовый web handoff с явным Android
purchase intent → создание одной операции → Platega в той же вкладке. Обычный
кабинет и отмена подписки сохраняют прежние переходы; Windows не меняется.
После серверного результата сайт показывает успех/ошибку и ссылку возврата.
При ошибке попытка открыть Android выполняется через 5 секунд; кнопка остаётся,
если браузер блокирует автоматическое открытие. Приложение принимает только
точный billing/return без параметров, открывает подписку и читает backend заново.
Production и debug используют разные схемы/пакеты. URL не подтверждает оплату.
Таймаут ссылки 30 секунд, ожидания подтверждения 90 секунд не меняет PENDING
и не удаляет ключ повтора операции. Backend-контракт уже реализован;
фактическая выкладка и ручная приёмка отмечаются в
[handoff](android-direct-checkout-102.md).

# Android 1.0.0: сохранение DEMO при смене подписи

Тестовый контур и Продакшен. Экран входа → DEMO: release при наличии прежней `.dev`
считывает только scoped hash через проверяющий сертификат локальный provider,
получает DEMO-сессию у своего API и вызывает `/auth/demo/migrate-identity` до сохранения
сессии. При старой `.dev` без provider показано требование обновить прежнюю установку;
при конфликте привязки показана ошибка, новый бюджет не создаётся как fallback.
Сессия email-аккаунта, настройки и списки прежнего приложения не переносятся и не
изменяются. После удаления прежней `.dev` повторная установка release использует
серверный alias. Если прежняя `.dev` уже удалена до миграции, её нужно восстановить
тем же signer перед первым DEMO; чужой scoped ID автоматически восстановить нельзя.
Backend-контракт реализован, активация на обоих реальных API и ручная приёмка ожидаются.
Windows-навигация без изменений. См. [план 1.0.0](android-production-100.md).

# Управление подпиской — все существующие клиенты

Тестовый контур. [Версии и контракт](subscription-controls.md): Windows 0.34.0,
Android 0.33.0 (72), Chrome 0.8.0, iOS 0.9.0, macOS 0.8.0, сайт 0.9.0/backend 0.56.0.
Экран подписки начинается с текущего тарифа, срока и остатка дней; продление здесь же.
Старый переход «изменить подписку» удалён. Красная отмена открывает существующий
проверенный web handoff с фиксированным fragment `action=cancel`, затем подтверждение
в кабинете. Сам внешний переход не изменяет подписку. После подтверждения и возврата
клиент обновляет overview: «купить» вместо «продлить», оплаченная дата сохранена.
Backend-интеграция реализована существующим CANCEL, не заглушкой/ожидающим API.

# Исправление web-перехода — сайт 0.8.1 / backend 0.55.1

Тестовый контур. Версии и native-переходы клиентов не меняются: все открывают
общий кабинет. Купить/продлить → подготовка ссылки → форма Platega в той же
вкладке → возврат → проверка статуса. Ожидание подтверждения показывается после
посещения провайдера, а не вместо формы при задержке ссылки. Повторное открытие
и возврат не создают новую транзакцию и не запускают цикл переходов.
Убраны пояснения о разовой оплате/следующем месяце; цена и срок сохранены.
Переходы реализованы вместе с восстановлением ссылки на backend;
[handoff и границы проверки](platega-checkout-redirect.md).

# Оплата месяца — Windows 0.33.0 / Android 0.32.0

Подписка → купить/продлить → POST `/billing/portal` с языком и первой сохранённой
страной до VPN → одноразовый handoff → локализованный web-кабинет. Русский язык
или страна RU дают одну кнопку оплаты через Platega/СБП/RUB без выбора провайдера;
остальные случаи недоступны. DEMO → публичный кабинет с fragment-подсказками
контекста → web OTP; гостевая сессия приложения остаётся активной.

Письмо за сутки → scoped страница продления → новая платёжная ссылка → проверка
серверного статуса. Ссылка не открывает кабинет аккаунта. Возврат в приложение
сохраняет существующее обновление /me и обзора. UI и backend реализованы и
проверяются на mock provider; live-активация и реальные письма ожидают отдельного
deploy. [Полный handoff](platega-monthly-payments.md).

# Сессия и состояние VPN после входа — Android 0.30.8

При восстановлении авторизации Android использует сохранённую операцию обновления
токена и повторяет её после временного сбоя. На главном экране после входа кнопка
показывает «Подключить», пока VPN выключен. Нажатие ждёт завершения проверки
старой аренды, затем запускает подключение. См. [восстановление Android](android-sleep-stability.md#android-0308--восстановление-сессии-и-туннеля).

# Test baseline rollback — 2026-11-19

The test client returns to Windows 0.31.2 alongside Android 0.30.2. The navigation
below is restored from `b90d9685`; later Premium-country and outage UI changes are
reverted. API and purchase handoffs still use the selected test environment's
origins. See [rollback scope and verification](rollback-android-0302.md).

# Website checkout — Windows 0.31.1 / Android 0.30.1

Subscription → Buy / Renew / Manage → POST /billing/portal → system browser →
website account page with a single-use handoff. This navigation is independent
of provider mode; payment selection, confirmation and availability belong to the
website. Previously pending operations remain readable without reissuing a charge.
Return to Windows refreshes the overview. Failed handoff/browser opening stays
on the subscription screen with a retryable error.

DEMO → Buy → public website account page → web email authentication; the guest
session and tunnel remain active. The separate FREE registration button retains
native cleanup and OTP navigation. No guest principal is sent to the portal API.
iOS, macOS and Chrome already use the web portal. Linux/TV have no shipping
account UI. Backend handoff is implemented; provider activation and future email
delivery remain separate operational work. See [handoff](client-purchase-website.md).

# Private reports — dashboard 0.18.0 / backend 0.53.0

Each report page → tariff checkboxes → one combined selection. All tariffs is
the default and supports partial selection; clearing all displays an explicit
empty selection. Navigation, reload and minute refresh retain the selected set.
Backend union filtering is implemented for product, versions, method/service
usage and actual speed. Native client navigation is unchanged. See
[multiselect handoff](report-tariff-multiselect.md).

## Previous single-tariff report controls — dashboard 0.17.0 / backend 0.52.0

Each of the five report pages → tariff selector → filtered user statistics.
Report links retain `?plan=...`; All removes it. Existing private authentication
remains in place. Synthetic checks and technical counters remain shared and are
labelled accordingly. Product analytics → daily duration / first-silence stacked
bars → independent counts/shares and day tooltips, including incomplete today.
Minute refresh retains tariff selection. These controls use implemented backend
queries; deployment evidence is recorded in the task PR. No client navigation
changes. See [handoff](analytics-tariff-filters.md).

# Account popup v2 — Windows 0.31.0 / Android 0.30.0 / iOS 0.6.0 / macOS 0.5.0

After OTP login or saved-session restoration, authenticated account → GET /messages
schema v2 → no popup for an empty response; an operator-selected close policy otherwise.
REQUIRE_LINK → no close/Escape/Back → successful HTTPS browser launch → close becomes
available locally for this visit; next launch requires the link again. NEXT_VISIT →
close locally without ACK → repeat next launch. ONCE → every close path saves an
account-wide ACK → hide only after success; a new revision appears again. Failed
browser launch never unlocks REQUIRE_LINK. Failed ACK keeps ONCE open for retry.
A link itself never closes or acknowledges a popup. Legacy v1 retains later/ACK.
A known, unclosed REQUIRE_LINK is rechecked in foreground; withdrawal, expiry or
updated app version leaving the target range removes it.
API failures do not invalidate login; a known required popup stays on transport failure.
Apple now presents automatically rather than requiring entry into its message list.
Pending-device cabinet → free/activate a slot → ordinary account → message popup;
the restricted cabinet continues to suppress messages and other private features.
DEMO remains outside registered-account messages. This is implemented UI plus API;
deployment/distribution evidence is separate, see [handoff](account-messages-v2-handoff.md).

# Device-limit cabinet — all implemented clients

OTP with five occupied slots → signed-in restricted cabinet, not the login error
screen. A red notice and account/settings links lead to Devices. All other
product functions are disabled/dimmed; background VPN, billing, messages and
support requests are suppressed. Devices → revoke another installation →
activate current installation → refresh profile → ordinary account screens,
without another OTP. Refresh Devices also handles a slot freed elsewhere.
Logout → sign-in; revoke current pending device → clear credentials → sign-in;
explicit local cleanup → sign-in even offline. Home/settings navigation may
remain usable to reach Devices, while private destinations are guarded.

Implemented for Windows 0.30.0, Android 0.29.0, iOS 0.5.0, macOS 0.4.0 and Chrome
0.5.0, with backend 0.49.0 integration. This is implemented API integration,
not evidence of production deployment. Linux/Android TV have no shipping account
UI yet. The independent website payment portal is unchanged. See
[contract, tests and rollout](device-limit-access.md).

# Dashboard 0.16.0 — connection outcome filters

The existing method and service report pages add All / Successful / Unsuccessful
controls to their daily distributions, defaulting to Successful. The count/share
control remains independent; both selections survive minute refresh. This is
implemented backend 0.50.0 integration, with no native or popup navigation changes.
See [handoff](connection-outcome-distributions.md).

# Dashboard 0.15.0 — application versions

Shared report navigation adds `/dashboard/app-versions` and its trailing-slash
variant under existing private authentication. The implemented backend 0.48.0
integration shows daily active users by app version/platform and today's devices,
with counts/shares and minute refresh. Chrome 0.4.1 adds API metadata only; no
popup or native navigation changes. See [handoff](app-version-analytics.md).

# Dashboard 0.14.0 — separate stability reports

Private report navigation now links Servers (`/dashboard/`), Connection methods
(`/dashboard/connection-methods`), Services (`/dashboard/services`) and Product
analytics (`/dashboard/product-analytics`). All direct URLs and trailing-slash
variants are implemented under existing Caddy authentication. The new daily
distributions use backend 0.47.0; no client navigation or pending backend integration
is introduced. See [report handoff](availability-pages.md).
The completion review gives daily category segments distinct colors and reserves
gray for UNKNOWN; the implemented page links and API integration remain the same.

# Website 0.5.4 — placeholder success page

Placeholder Pay → localized `/account/success/?preview=1&currency=RUB|USD`.
This is a real page navigation, with a checkmark and success heading, but a visible
demonstration label states that nothing was charged and the subscription did not
change. Reload keeps the preview. Back returns to the localized account page;
Home returns to the localized website. An expired login still requires OTP, and
pending provider operations/journal recovery take precedence over the preview.
The success URL without the explicit preview flag does not assert success. Live
RUB/SBP checkout and verified provider results are unchanged. No native navigation
or backend integration changes. See
[handoff](website-purchase-path.md#success-preview-follow-up--054).

# Website 0.5.3 — visible purchase path

Homepage Pay → localized account page preserves the selected RUB/USD currency.
The account page displays PREMIUM, its monthly price and benefits beside email
sign-in. After OTP, FREE/DEMO/PLATINUM users see the purchase card before current
access details. Pay either opens the existing consent step for an eligible fresh
LIVE RUB/SBP offer, or an informational payment-unavailable screen with Back.
The placeholder creates no operation and never routes to payment success.
Unavailable overview/catalog still provides a reference-priced purchase card;
reference/cached data cannot authorize checkout. Existing PREMIUM contract and
pending-operation recovery remain authoritative. All six languages are covered.

No native Windows navigation changes. The website destination used by clients is
updated; real payments still await merchant setup and live acceptance. See
[purchase-path handoff](website-purchase-path.md).

# Android 0.27.0 — support diagnostics

About → Support keeps the existing registered-account guard and form. The
diagnostic checkbox is enabled by default and can be disabled. Its disclosure
explains local retention and explicit sending; the preview is a bounded scrollable
JSON view. Send freezes the exact diagnostic snapshot with the existing encrypted
request journal. Retry/status actions reuse it without collecting new history.
Backend 0.39.0 must be deployed before Android 0.27.0 distribution. No route or
Windows navigation changes. See [support diagnostics](android-support-diagnostics.md).

# Android 0.26.1 — plan wording

All shared DEMO lock hints now say “недоступно в DEMO” (localized in six languages),
including country menus, muted feature cards and registration-required API errors.
PREMIUM highlights unlimited time/data and premium servers; FREE has a shorter
comparison. Existing registration, purchase and navigation actions are unchanged;
no backend integration is pending for this copy update. See
[copy follow-up](android-plan-polish.md#android-0261--plan-copy-follow-up).

# iOS reference navigation — iOS 0.3.0

iOS uses Home / Settings / About bottom tabs. Settings opens Subscription,
Devices and Advanced; About opens Support; Home opens unread Messages. Nested
screens return to their parent using Back. Country selection and connect/disconnect
use existing APIs and the VPN coordinator. The All protection card explains
the existing routing policy; include/exclude modes remain unavailable on iOS.
Language is available in the header. Current OTP guards, logout/revoke confirmations,
subscription overview, external billing portal and foreground refresh are retained.
macOS and Windows navigation are unchanged. These UI routes are implemented;
physical signed tunnel acceptance is still separate. See
[screens, verification and compatibility](ios-reference-ui.md).

# Android 0.26.0 — plan comparison and guest settings

DEMO/FREE Home → Upgrade → Subscription comparison. PREMIUM Buy from DEMO →
confirmed tunnel cleanup/logout → email OTP → Subscription; FREE registration
instead returns to Home. Disabled payment → availability dialog, without opening
a provider or creating an operation. Active payment uses the existing revision,
quote and confirmation guards. Current-plan badges distinguish the comparison.
DEMO Settings → Devices and Advanced now opens the real screens; only country/
split/support still require registration. Device API integration needs backend
0.38.0. Login documents sit at the bottom of the scrollable area. These paths are
implemented; new publication awaits approval. See [handoff](android-plan-polish.md).

# Android 0.25.0 — guest access and documents (historical)

Android login → Try DEMO → Home uses the new guest API. About and login document
links open fixed localized HTTPS pages without credentials. Muted country/split/
device/manual-method controls → confirmed tunnel cleanup and guest logout → email
OTP → registered FREE with its independent budget. Guest Settings → Subscription
shows the FREE registration offer without requesting billing. These UI/API paths
are implemented; actual deployment and guest admission activation remain pending.
Website shows Premium > Free > DEMO and links DEMO to Android download. Windows
navigation is unchanged. See [DEMO handoff](android-demo-access.md).

# Price resilience — Windows 0.26.1 / Android 0.22.1 / Apple and Chrome 0.2.1

Subscription load failure → localized read-only monthly reference price card
(499 → 399 RUB / 7 → 5 USD). It is explicitly for a new subscription, never the
existing account contract. Existing retry/authentication behavior is retained.
No payment command, entitlement or active offer is synthesized. Android/Apple
keep already-loaded account data on refresh failure; server mutation guards remain.
Website 0.4.1 displays approved prices before JavaScript/API loading, prefers its
validated seven-day public price cache, then replaces it with fresh API values.
Account overview failure removes actionable offers and presents reference prices
plus refresh. Cached prices are not passed to payment commands. See
[price resilience](price-resilience.md).

# Website acquisition — 0.4.1

Dashboard 0.6.3 labels the existing aggregate speed summary and graph «Медиана
скорости». Group/server filters and point-to-hour-detail navigation are unchanged.

Homepage Premium «купить» (localized) → `/account/` → email OTP or existing web
session → subscription overview and explicit recurring consent when enabled.
The label does not bypass authentication, charge money or enable the provider.
Existing subscription-management entry points retain their management wording.

# Billing portal — Windows 0.26.0 / Android 0.22.0 / Apple and Chrome 0.2.0

Website 0.7.0 updates the browser destination only: authenticated account → Pay
with unavailable live checkout → localized `/account/unavailable/` → Back to
the account (same currency) or Home. The page says payments are temporarily
unavailable and an email will follow when available; there is no success preview
or demonstration label. The old `success/?preview=1` URL resolves to this screen.
Authentication and existing pending operations take precedence. The provider flow
below still requires explicitly enabled LIVE capabilities; merchant activation
and the future notification delivery remain operational follow-up. Native client
versions and handoff transitions are unchanged. See the
[website handoff](website-payment-unavailable.md).

Free Home → «улучшить» → Settings/Subscription. Subscription keeps the account
price, paid period, payment method and next-charge summary, and adds «управлять
подпиской и оплатой» → authenticated POST `/billing/portal` → external browser
`https://prettylisavpn.com/account/#handoff=…`. The fragment is a one-use 60-second
capability, never a refresh/access token; exact URL validation precedes opening.
Chrome opens a separate tab; closing the popup does not discard the payment.

The browser exchanges the fragment for a billing-only secure cookie, then displays
the account email, current subscription and database offers. New subscription →
explicit monthly SBP consent → provider tab + retained waiting page → server-verified
success/failure → subscription management or return to the client. The native client
refreshes billing on Windows focus after opening the portal, Android subscription
resume and Apple scene activation; Home entry refreshes the account. No custom payment URI
scheme or automatic native app launch is claimed. Browser return URLs never settle money.

Cancellation first explains paid access retention and the unsupported bank-account
replacement API; the user may retain the subscription or cancel and later re-subscribe.
This is a real backend integration behind disabled merchant configuration, not a local
payment-success mock. Full contract, provider limitations, versions and acceptance:
[Platega billing](platega-billing.md).

# Chrome Extension navigation — 0.1.0

Windows is the visual reference and remains unchanged. Chrome popup uses sidebar
Home / Settings / About after email OTP. Home selects AUTO/country and starts or
disconnects a browser-only HTTPS lease; Connected requires a verified proxy probe.
Settings opens Devices (confirmation before revoke), read-only Subscription, or
confirmed Logout. About opens FAQ/privacy and the real support request form.
Subscription links externally to `https://prettylisavpn.com/#pricing`; no payment
initiation is implemented. Closing the popup keeps the lease; closing the browser
ends the in-memory sign-in and server heartbeat/TTL removes remaining access.
Browser restart/auth revocation returns to OTP. RU/EN language choice persists.

Implemented adapters call the existing private APIs and the new `https_proxy`
contract. They require backend 0.34.0, migration 0043 and node provisioning; current
production activation is recorded separately in [Chrome handoff](chrome-extension.md).
Fixture UI captures must not be described as a live proxy connection.

# Apple navigation — iOS 0.1.0 / macOS 0.1.0

Windows routes and version remain unchanged. Apple adds native OTP → authenticated
home, subscription, devices, account messages, support, settings and about routes.
Logout/revocation confirm local VPN teardown; message actions allow only the three
existing internal destinations. API is real by default; Debug Simulator simulation
is explicit. Payment initiation/deep links and split routing are not exposed.
See [Apple implementation and pending live acceptance](apple-vpn-handoff.md).

# Selected services — Windows 0.25.2 / Android 0.21.2

Home's split modes show the selected-service label, the compact icon strip, then
the existing choose-services button. Original logos precede fallback badges and
generic domain icons; overflow alone uses an ellipsis. The existing picker route,
separate lists, disconnect-on-save behavior and routing rules are unchanged.
See [versions and checks](selected-service-icons.md).

# FAQ — Windows 0.25.1 / Android 0.21.1

The About question selector retains its selected answer and gains a visible frame.
`FAQ` is an explicit uppercase exception to the lowercase presentation style.
Links are part of answer sentences: connection/split guidance opens Home,
subscription-management/cancellation guidance opens the existing Subscription
screen, and the support sentence opens the existing support form. The Free answer
has no unrelated subscription link. No new route, auth guard, external browser
navigation, payment operation or VPN action is introduced. Rich-text link targets
are fixed by the selected question; translations cannot provide arbitrary URLs.
See [verification and versions](faq-polish.md).

# Cardlink returns — backend 0.32.0 / website 0.2.1; clients unchanged

Browser `/payment/success` and `/payment/failure` now accept provider POST returns
as well as GET/HEAD. They never trust form/query payment claims or grant access.
The public Result URL is server-to-server only; client payment creation and
recurring management remain pending backend/provider integration. The domain
verification TXT file is not a client route. See [handoff](cardlink-callback.md).

# Website 0.2.0 — clients unchanged

The public homepage now links to `/download/<platform>/`, four `/legal/<document>/`
pages and the FAQ/support section. Six language prefixes preserve page context.
Android/Windows pages link to fixed same-origin APK/installer and source files;
they do not execute an installer or launch a client automatically. Stores and
future-platform downloads are disabled. The support button opens a fixed mailto.
`/support` and `/setup` redirect to homepage sections; the old `/account/`, pricing
and checkout summary pages are removed. Existing client routes/auth guards and
backend payment return URLs stay unchanged. Checkout POST remains denied. Cardlink
and order integration still await implementation. See [handoff](public-website-redesign.md).

# FAQ and initial selections — Windows 0.25.0 / Android 0.21.0

About → FAQ question dropdown → answer and Home, Subscription or Support action.
Windows uses `/`, `/settings/subscription` and the existing SupportDialog;
Android uses `HOME`, `SUBSCRIPTION`, `SUPPORT`. These are implemented internal
transitions under the existing auth guard. No new external checkout or payment
activation; provider integration is still pending. Home initializes only fresh
split selections from the existing API and preserves both saved lists. See
[handoff](subscription-management-followup.md) for behavior and validation.

# Home upgrade shortcut — Windows 0.24.1 / Android 0.20.1

Free Home → «улучшить план» → existing subscription screen
(`/settings/subscription` on Windows, `SUBSCRIPTION` on Android). Normal Home/back
navigation returns to the account. Premium/Platinum have no upgrade shortcut.
This is an implemented internal UI transition; payment execution remains subject
to the existing backend LIVE/provider capability guards. No automatic purchase,
external navigation or VPN disconnect occurs. See [handoff](client-home-polish.md).

# Protection picker — Windows 0.24.0 / Android 0.20.0

Home → adjacent large mode dropdown selects all / selected / except selected.
Only all-mode keeps its description. Split modes show a turquoise Choose services
button, selected-services label and compact service-colored icons. The modal
inherits the Home mode and has no mode tabs. Add own service opens a mask form
above custom entries and the top/all catalog groups; Cancel discards the draft.
Saved selected presets sort alphabetically before unselected presets in each
group; toggling a draft does not move the row. Save/mode changes still disconnect
before persistence, with separate lists and manual next connection. Exclude mode
measures direct egress; include measures VPN egress. All mode has one location.
Native direct-location command is implemented; current-build acceptance is
recorded in the task PR. See [handoff](protection-product-analytics.md).

# Traffic mode dropdown — Windows 0.21.1 / Android 0.18.1

Home → dropdown beside “what to protect” selects all / selected / except selected.
The small description appears below the header. Only the split modes expose
Choose services → existing modal, selected icons and the right VPN location.
All-traffic mode has one left location and no service-selection controls.
Cleanup, independent saved lists and next-manual-connect behavior remain
implemented; no pending backend integration is introduced by this UI change.
See [handoff](traffic-mode-dropdown.md) for version and validation scope.

# Traffic routing — Windows 0.19.0 / Android 0.16.0

Home → Choose services opens an internal modal, with independent include/exclude
lists, catalog checkboxes/icons and custom masks. Cancel/Escape/Back discards the
draft. Save disconnects VPN and waits for cleanup before persisting; no automatic
reconnection. Mode changes use the same stop-before-save rule. The next Connect
uses saved rules. Authentication, external links and account navigation remain.
The catalog endpoint and engine routing are implemented; deployed/native
acceptance evidence belongs to the task PR. See [handoff](split-routing.md).

# Daily allowance — Windows 0.18.1 / Android 0.15.3

Home retains its existing navigation. The Free balance now accepts an explicit
account/day limit from `/me`, including 180:00 for a three-hour allowance. Idle
time does not count down; the server remains authoritative. Missing or invalid
data still displays an em dash. No new screen, popup or external transition.
See [operator allowance](daily-allowance.md) for backend/deployment evidence.

# Advanced settings — Windows 0.18.0 / Android 0.15.0

Settings → Advanced settings opens a method checklist; Back returns to Settings.
All methods are selected by default; a nonempty device-local subset is persisted.
The bounded checklist scrolls inside its card; Back, title and the All checkbox
remain visible. Native review covers both the first and last method rows.
The accessible checkbox group has an inset heading so WebView2 does not clip
the label against the rounded card border.
Connection snapshots this selection and starts with the last successful enabled
method. Android has the private in-APK engine adapter. Windows uses a separate
elevated private engine host and retains the normal unelevated UI. Production
registries contain real adapters only; UI review fixtures remain test-only.
SSTP and SSTP+ use the same private engine lifecycle and appear after Amnezia;
the complete catalog now has 22 choices, including direct WireGuard.
Real backend acceptance is pending. See [rollout](managed-transports.md).

## Relay and daily balance — Windows 0.16.0 / Android 0.13.0

Home Connect attempts direct WireGuard, then WireGuard through permanent RU,
then the remaining placeholders. Both implemented adapters use the existing
permission/UAC, verification, cancellation and confirmed-cleanup flows. Progress
names the current method and previous failure; the connected method remains visible.
Free Home displays the account-wide daily remainder, including unused active
reservations, and next UTC reset. Unknown balance displays a dash; paid plans
hide the counter. Profile refreshes on Home entry/state changes and every 30s.
No new routes or external transitions. Other protocols remain placeholders.
See [backend integration and rollback](wireguard-relay-quota.md).

# WireGuard connection — Windows 0.15.0 / Android 0.12.0

Home Connect now attempts real WireGuard before the remaining placeholders.
Windows may show a UAC prompt for the official WireGuard tunnel service; if the
official client is missing or another VPN is active, Home displays a short reason.
Android shows the system VPN permission prompt and requires no second APK.
The existing progress text remains visible during provisioning and verification.
Connected and protocol details require a successful tunnel-bound Internet check.
Cancel/Disconnect completes local and server cleanup; Settings Logout now stops
the VPN before revoking authentication. Existing routes, auth guards, subscription,
support and payment navigation are unchanged. Native screenshot/build/live evidence
belongs in PR #32; implementation alone does not establish acceptance. See
[client handoff](client-wireguard.md).


## Current location and backend label — Windows 0.14.1 / Android 0.11.1

Home current location uses the actual public egress with a bounded HTTPS fallback
if the primary provider fails. Android refresh is independent of account metadata.
Windows Backend label displays only the validated SemVer core from GET /version,
matching Android; invalid/unavailable responses display unavailable. UI routes,
auth guards and the 14 VPN placeholders remain unchanged. See
[location/version handoff](client-location-fix.md) for evidence and limitations.

## VPN reset — Windows 0.14.0

Home Connect now starts the shipped 14-method placeholder executor. Each method
waits 3 seconds and fails; the status names the current and previous method.
The button changes to Cancel during the sequence and immediately cancels the timer.
All failures leave Home disconnected with an explicit placeholder message.
Country metadata still loads from `/vpn/countries`; unavailable countries may be
selected for placeholder tests. No session/credential API call or system VPN prompt
occurs. Account change/logout cancels the executor. Other routes and external
payment/support/auth flows retain their existing contracts.

Future adapters plug into the same executor and must return verified success;
only then will the existing connection details appear. That integration is pending.
See [handoff](vpn-placeholder-reset.md).

# Windows: экраны, окна и переходы

Android 0.10.0: Home → внутренняя ConsentActivity → системное VPN-разрешение →
Home с перебором WireGuard и managed-плана. Внешнего перехода ко второму APK
больше нет. Комментарий попытки остаётся видимым и во время проверки; после
успеха показывается выигравший протокол/транспорт. Серверный контракт реализован,
фактическая выкладка и приёмка отмечаются в [плане](android-single-apk-plan.md).
Windows в этой задаче unchanged 0.13.0; подключение новых движков ещё ожидается.

Windows 0.13.0 / Android 0.9.0: Home показывает короткий комментарий текущей
попытки («Пробую WireGuard…», «WireGuard не подключился, пробую OpenVPN…»).
Переход к следующему способу публикуется только после подтверждённой остановки
предыдущего. При проверке интернета комментарий сменяется статусом проверки;
после успеха отображается фактический способ. Отмена/ошибка очищает комментарий.
Это отображение реально выданных кандидатов, а не обещание наличия нового движка.
Подробности профиля и тексты технических исключений в комментарий не попадают.

Android 0.5.0: Home/Settings/About → devices/messages/subscription/support, nested Back,
revoke/logout confirmation, ACK → internal navigation только после receipt; поддержка
имеет discard draft/status/retry исходного UUID. Auth guard очищает account stack.
Платёжные действия при DISABLED/SANDBOX недоступны. Windows не менялся.
См. [Android account API](android-account-api.md).

Android 0.4.0: обычный запуск использует OTP → проверка кода → /me account shell;
Back из OTP возвращает email, успешный вход/restore убирает auth UI. Revoke/expiry
переводят в sign-in; offline restore предлагает retry/явное удаление local credentials.
Logout confirmation закрывается только после серверного результата. Fixture-переходы
изолированы в instrumentation. Windows не менялся. См. [Android auth/session](android-auth-session.md).

> Android 0.3.0/code3: [экраны на изолированных fixtures](android-fixture-screens.md).
> Windows0.12.0/backend0.10.0/schema0026 unchanged. Debug-only, no real VPN/API;
> English base, шесть языков отдельно. Историческое описание 0.2.0 ниже сохранено.
> Source/build SHA, все CI runs и native evidence — в task PR.


Карта Windows **0.11.1** с контрактами backend **0.10.0**.
Маршруты Windows сохранены с merge PR #5; устройства реализованы в backend 0.2.0,
общие сообщения аккаунту — в backend 0.3.0; поддержка — в backend 0.4.0. Фактический rollout зафиксирован в PR.
Это карта фактического UI и подготовленных условных сценариев, не подтверждение
работы реальных платежей, почтовой отправки или синхронизации сообщений.
Документация не меняет версии приложения.

Home обновляет `/me` при каждом открытии и смене access token. До ответа виден
сохранённый профиль; свежий ответ обновляет тариф и счётчик устройств. Ошибка
запроса показывает штатное сообщение с повтором. См. отдельную приёмку
[Windows с development](windows-development-acceptance.md): loopback UI review
и прямой HTTPS-прогон подтверждают разные интеграции.

Длинная runtime-версия backend ограничена шириной боковой панели и сокращается
многоточием; полное значение доступно в tooltip и About. Native acceptance
проверяет границы блока версии с реальной development-строкой.
Публичная локация по умолчанию загружается отдельной native-командой к ipwho.is:
бесплатный сервис отклоняет автоматический Origin общего HTTP-плагина. Явные
test/preview endpoints продолжают использовать прежний transport; fallback/retry
при недоступности сервиса сохраняется.

## Возможности оплаты — Windows 0.11.0

Экран подписки читает `provider_mode` и четыре `payment_routes` из overview.
Платёжные действия доступны только при LIVE, явном operations_available, account
action и подходящей валюте. Текущий backend не подключает реального провайдера и
не выдаёт LIVE. DISABLED/SANDBOX и старый ответ backend оставляют UI read-only.
Просмотр цен/срока и чтение pending-операции сохраняются; внешний переход без LIVE
не выполняется. Положительные LIVE-сценарии native review — только loopback fixtures.

Dialog показывает четыре маршрута с прежними иконками. Неподдерживаемая валюта
отключает строку; доступны подписи автопродления/разовой оплаты. Без подходящего
варианта подтверждение выключено. Валюта продления ограничена договором. Смена
revision скрывает устаревший dialog; отправка повторно проверяет актуальную
матрицу. Backend независимо проверяет эти условия до provider IO.

API-тесты sandbox проверяют валюты и mandate state; SANDBOX не разрешает
коммерческие действия Windows. Проверенные source SHA/run/attempt, скриншоты и
native executable фиксируются в task PR.

## Сводная схема

Прямоугольники — экраны/логические состояния. Скруглённые узлы — popup поверх
текущего экрана; это HTML dialog/alertdialog в одном native окне Tauri, не новые
окна операционной системы. Браузер платёжного сервиса — отдельное приложение.
«Основная навигация» — логический узел для трёх иконок, не отдельный экран.
Сплошные стрелки — реализованные локальные переходы. Пунктир — сценарий требует
ещё не подключённого backend API, sender или платёжного провайдера.

```mermaid
flowchart TD
    START["запуск и восстановление сессии"]
    LOGIN["вход по email"]
    OTP["введите код"]
    NAV["основная навигация"]
    HOME["home / главная"]
    SETTINGS["настройки"]
    ABOUT["о приложении · FAQ"]
    SUB["подписка"]
    DEVICES["устройства"]
    PAY(["как оплатить"])
    CANCEL(["отменить подписку?"])
    REVOKE(["отозвать доступ?"])
    HELP(["помощь и поддержка"])
    ACCEPTED["обращение принято"]
    MESSAGE(["сообщение аккаунту"])
    BROWSER["внешний платёжный сервис"]

    START -->|"нужен вход"| LOGIN
    LOGIN -->|"код запрошен"| OTP
    OTP -->|"код подтверждён → home"| NAV
    START -->|"сессия восстановлена"| NAV
    NAV <--> HOME
    NAV <--> SETTINGS
    NAV <--> ABOUT
    SETTINGS <-->|"подписка / назад"| SUB
    SETTINGS <-->|"устройства / назад"| DEVICES
    SETTINGS -->|"выйти: сессия очищена"| LOGIN
    DEVICES -->|"другое активное устройство"| REVOKE
    REVOKE -->|"отмена / отзыв и обновление"| DEVICES
    ABOUT -->|"написать в поддержку"| HELP
    HELP -->|"отмена / X / Escape"| ABOUT
    HELP -.->|"будущая отправка"| ACCEPTED
    ACCEPTED -->|"готово"| ABOUT
    SUB -.->|"оформить / продлить"| PAY
    PAY -->|"назад / Escape"| SUB
    PAY -.->|"подтвердить + redirect от API"| BROWSER
    SUB -.->|"привязать / изменить способ"| BROWSER
    BROWSER -.->|"вернуться + проверить статус API"| SUB
    SUB -.->|"отменить подписку"| CANCEL
    CANCEL -->|"оставить / Escape"| SUB
    CANCEL -.->|"да, отменить → проверить API"| SUB
    NAV -->|"активные сообщения после входа"| MESSAGE
    MESSAGE -->|"позже / X / Escape: текущий экран или очередь"| NAV
    MESSAGE -->|"понятно: после ACK, текущий экран или очередь"| NAV
    MESSAGE -->|"подтверждение + открыть подписку"| SUB
    MESSAGE -->|"подтверждение + открыть настройки"| SETTINGS
    MESSAGE -->|"подтверждение + открыть о приложении"| ABOUT
```

«Понятно» требует ACK от backend; «позже»/X/Escape его не отправляют. Возврат
из сообщения означает тот же подлежащий экран, а не обязательный переход home.
Если есть следующее сообщение, открывается оно. Для оплаты схема выше сокращена:
между подтверждением, браузером и результатом есть состояние операции на экране
подписки, подробно ниже. Возврат из браузера не подтверждает оплату.

## Экраны и маршруты

HashRouter хранит маршруты после `#`. Здесь приведены пути React Router без `#`.

| Экран | Маршрут | Как попасть и выйти |
| --- | --- | --- |
| Проверка сохранённой сессии | До отображения маршрута | При запуске; затем текущий допустимый маршрут или вход. Ошибка восстановления → «повторить». |
| Вход по email | `/login` | Нет активной сессии или успешный выход. Запрос кода → OTP. |
| Введите код | `/auth/verify-otp` | После успешного запроса OTP с email в route state. Успешный вход → `/`. Ошибка/повтор кода остаются здесь. |
| Home / главная | `/` | После нового входа, по иконке дома или глобальному fallback. VPN, список стран и параметры — состояния этого экрана. |
| Настройки | `/settings` | Иконка шестерёнки или «← настройки» из вложенного экрана. Здесь подписка, устройства и выход. |
| Подписка | `/settings/subscription` | Пункт настроек или действие сообщения. Назад → настройки; боковые иконки доступны. |
| Устройства | `/settings/devices` | Пункт настроек. Назад → настройки; отзыв другого устройства открывает подтверждение. |
| О приложении | `/about` | Иконка информации или действие сообщения. Версии, пустой FAQ и вход в поддержку находятся на одном экране. |

Боковые иконки переключают Home/Settings/About из любого основного экрана,
включая вложенные настройки. На email/OTP они отображаются неактивными.
Заголовок PrettyLisaVPN в верхней панели не является кнопкой перехода.

Совместимость маршрутов и ограничения текущего UI:

- Старый `/devices` перенаправляет в `/settings/devices`.
- Неизвестный глобальный маршрут ведёт в `/`, затем действует проверка сессии.
  Неизвестный вложенный `/settings/*` попадает в Settings: отдельного fallback
  внутри вложенных Routes сейчас нет, поэтому такой путь может дать пустую область.
- Прямой OTP без email в route state при отсутствии авторизации ведёт на вход.
  Отдельной кнопки «изменить email» на OTP сейчас нет.
- При восстановленной авторизации допустимый текущий маршрут сохраняется.
  Если он `/login` или `/auth/verify-otp`, gate переводит в `/`. После нового OTP
  всегда открывается `/`, сохранённого return-to маршрута нет.
- «Вход выполнен» есть как внутреннее состояние OtpForm, но в основном приложении
  SessionRestorationGate перенаправляет авторизованного пользователя home.
  Это не самостоятельный экран навигации.
- FAQ, список стран, параметры подключения и состояние «обращение принято»
  не имеют отдельных маршрутов.

## Запуск, ошибки и выход

```mermaid
flowchart LR
    START["запуск"] --> RESTORE["восстанавливаем сессию"]
    RESTORE -->|"нет действующей сессии"| LOGIN["вход по email"]
    RESTORE -->|"активная сессия"| ROUTE["текущий экран / home"]
    RESTORE -->|"временно недоступно / ошибка хранилища"| RETRY["ошибка запуска: повторить"]
    RETRY --> RESTORE
    LOGIN -->|"запрос OTP успешен"| OTP["введите код"]
    LOGIN -->|"ошибка email / сети"| LOGIN
    OTP -->|"ошибка кода / лимит устройств / сети"| OTP
    OTP -->|"повторить код после cooldown"| OTP
    OTP -->|"сессия установлена"| HOME["home"]
    ROUTE -->|"настройки: выйти и очистить сессию"| LOGIN
```

При временной ошибке восстановления сессия сохраняется, доступны повторные
попытки. Ошибка конфигурации при создании приложения показывает отдельное
«не удалось запустить PrettyLisaVPN» до основного UI: исправить конфигурацию
и перезапустить. Это не ошибка OTP и не переход в настройки.

«Выйти» вызывает API logout и очищает сессию/защищённые credentials. При отказе
авторизации также пытается очистить её; обычная сетевая ошибка остаётся на
настройках с сообщением. Успешная очистка приводит ко входу через gate.
Сброс сессии из Home/Devices/Subscription также возвращает на вход. Ошибка
необязательного messages API сама по себе пользователя не разлогинивает.

Кнопка Windows «Свернуть» не является выходом из аккаунта. «Закрыть» закрывает
native окно; в её обработчике нет API logout или очистки сохранённой авторизации.
При следующем запуске снова выполняется восстановление. Ошибка оконной команды
показывается баннером, без отдельного маршрута.

## Popup-окна

| Окно | Откуда / условие | Закрытие и результат |
| --- | --- | --- |
| Сообщение аккаунту | После нового входа или восстановления, поверх текущего основного экрана; только если API вернул сообщения | «Понятно» ждёт ACK; основная кнопка затем открывает Subscription/Settings/About. «Позже», X, Escape не ACK. Далее следующее сообщение или тот же экран. Ошибка ACK оставляет окно и повтор. |
| Как оплатить | Subscription → оформить/продлить, если backend разрешил действие и прислал предложение | Radio ничего не отправляет. Назад/Escape → тот же экран без операции. «Перейти к оплате» закрывает popup, создаёт операцию и при redirect открывает браузер. |
| Отменить подписку? | Subscription → отменить, если действие доступно | «Оставить подписку»/Escape → тот же экран. «Да, отменить» закрывает popup и запускает backend-операцию; права/срок меняются только после ответа backend. |
| Отозвать доступ? | Devices → другое ACTIVE-устройство | «Отмена» → список. «Да, отозвать» → API, затем обновление списка и уведомление; ошибка оставляет подтверждение. У текущего устройства этой кнопки нет. |
| Помощь и поддержка | About → написать в поддержку | X/Escape/отмена → About, черновик и вложения удаляются. При подключённом sender успешный receipt показывает «обращение принято» в том же popup; «готово» закрывает его. HTTP sender подключён: backend подтверждает приём; «проверить статус» обновляет состояние письма. |

Для отзыва устройства используется `div role=alertdialog`, а не HTML dialog:
в коде есть только «отмена», отдельного X или обработчика Escape нет. Не переносить
автоматически поведение Escape других окон на этот сценарий.

Сообщения аккаунту ждут закрытия другого modal-окна. Смена аккаунта/сессии
удаляет их очередь и отменяет запросы; истечение срока убирает сообщение без ACK.
Закрытие поддержки во время отправки отменяет ожидание клиента, но не
доказывает отмену уже принятого сервером обращения.

## Подписка и внешний браузер

```mermaid
flowchart TD
    SUB["подписка: данные / недоступность"]
    CHOICE(["как оплатить"])
    CANCEL(["отменить подписку?"])
    OP["операция: ожидание на экране подписки"]
    BROWSER["системный браузер: подтверждение провайдера"]
    RESULT["обновление данных подписки"]

    SUB -.->|"оформить / продлить"| CHOICE
    CHOICE -->|"назад / Escape"| SUB
    CHOICE -.->|"перейти к оплате"| OP
    SUB -.->|"привязать / изменить способ"| OP
    SUB -.->|"отменить"| CANCEL
    CANCEL -->|"оставить / Escape"| SUB
    CANCEL -.->|"да, отменить"| OP
    OP -.->|"backend дал redirect"| BROWSER
    BROWSER -->|"пользователь возвращается"| OP
    OP -->|"ещё pending: проверять статус"| OP
    OP -.->|"терминальный результат backend"| RESULT
    RESULT --> SUB
    CHOICE -.->|"ошибка создания операции"| SUB
    OP -->|"ошибка проверки: pending сохраняется"| OP
```

GET /billing/overview подключён к PostgreSQL-каталогу с группами и периодами.
При payment_operations_available=false/actions=[] экран показывает серверные цены
и данные договора, отключает оплату/продление и скрывает изменение способа/отмену.
Ручной Platinum не продаётся. Старая локальная операция очищается без polling.
Показанный payment flow остаётся подготовкой для будущего провайдера; POST/GET
операций реализованы в backend 0.7.0, но без adapter новые запросы получают
503 BILLING_DISABLED. Сохранённый pending восстанавливается через overview/GET
независимо от устройства; настоящие списания выключены. Детали: [subscriptions-ui.md](subscriptions-ui.md).
Без данных backend Subscription показывает недоступность без выдуманных цен.
Free/Expired предлагают оформление, Active/Canceled с оплаченным сроком — продление;
кнопки дополнительно зависят от серверного actions. При отменённом автопродлении
оплаченный доступ должен сохраняться до paid_until — это обязательство будущего backend.

В «как оплатить» четыре выбора: МИР, банковская карта, Alipay/WeChat Pay, криптовалюта.
RUB предвыбирает МИР, USD — банковскую карту. Привязка/изменение существующего
способа оплаты идут напрямую через операцию, без этого селектора.

Операция не обязана содержать redirect. Если он есть, приложение открывает только
разрешённый HTTPS URL через системный браузер; штатная allowlist пока пустая.
При pending можно повторно открыть тот же redirect. Возврат вручную/focus/«обновить»
проверяет статус операции: ни возврат, ни URL браузера сами по себе не успех.
Опрашивание pending ограничено по времени и возобновляется при focus/обновлении.
Deep link автоматического возврата сейчас не внедрён.

## Что остаётся внутри экранов

| Область | Локальные состояния, не новые окна/маршруты |
| --- | --- |
| Home | Загрузка/ошибка профиля и повтор, список стран, статусы подключения, раскрытие публичных параметров, обновление текущей локации. |
| VPN на Home | Connecting → Tunnel established → Verifying internet → Connected; также Reconciling/Disconnecting/Degraded/Failed/Unavailable. Подробная машина состояний — отдельный документ. |
| Режим трафика | Весь трафик работает в текущем flow; два выборочных режима пока отключены и не ведут на другие экраны. |
| Devices | Загрузка, ошибка/повтор, пустой список, активные/отозванные карточки. «Последний вход» берётся из `last_login_at` backend 0.2.0; до первого успешного OTP-входа старое устройство показывает «нет данных». |
| Subscription | Загрузка/недоступность, Free/Active/Canceled/Expired, выбор валюты/предложения, pending/notice/error. |
| About | Две версии, пустой FAQ и подпись Lisa. Версия backend недоступна → текст «недоступна», навигация остаётся доступной. |
| Поддержка | Поля, выбор/удаление файлов, checkbox и раскрытие диагностики. Отправка сейчас отключена; «принято» существует как будущий результат sender. |

## Источники и актуализация

Проверены фактические маршруты/guard/обработчики в исходниках 0.9.0:

- [App](../apps/windows/src/ui/App.tsx), [SessionRestorationGate](../apps/windows/src/ui/SessionRestorationGate.tsx), [WindowFrame](../apps/windows/src/ui/WindowFrame.tsx).
- [Login](../apps/windows/src/ui/Login.tsx), [OtpVerification](../apps/windows/src/ui/OtpVerification.tsx), [Home](../apps/windows/src/ui/Home.tsx).
- [Settings](../apps/windows/src/ui/Settings.tsx), [Devices](../apps/windows/src/ui/Devices.tsx), [Subscription](../apps/windows/src/ui/Subscription.tsx), [PaymentChoice](../apps/windows/src/ui/PaymentChoice.tsx).
- [About](../apps/windows/src/ui/About.tsx), [SupportDialog](../apps/windows/src/ui/SupportDialog.tsx), [AccountMessages](../apps/windows/src/ui/AccountMessages.tsx).

Связанные спецификации: [Home](home-screen.md), [проверка VPN](connection-verification.md),
[подписки](subscriptions-ui.md), [устройства](devices-ui.md), [поддержка](support-ui.md),
[сообщения аккаунту](account-messages.md).

При добавлении/изменении маршрута, popup, возврата, auth guard или внешнего
перехода обновлять эту карту вместе с изменением UI. Проверять прямой вход
по маршруту, отсутствие авторизации, назад/отмену, ошибку API, смену аккаунта
и действительное наличие backend. Новые экраны Android/iOS описывать отдельными
картами: этот документ не выдаёт Windows flow за готовую реализацию других платформ.

Проверенная продуктовая сборка перед merge: HEAD
`be4cfc28e7372c7736028273d96146713392e838`, PR build
`27db70bc0a151a26c361bb5c4b672f0867db6905`,
[Windows UI review 39022996113](https://github.com/romankenig/PrettyLisaVPN/actions/runs/39022996113),
attempt 1, success, 299 тестов и native screenshots. Данный docs-only commit
не является новой сборкой приложения и не подтверждает реальный VPN/платёж/почту.


После merge PR #8 backend 0.2.0 развёрнут на development; `last_login_at` и
отзыв auth/VPN-сессий реализованы, см. [контракт устройств](devices-ui.md).
Маршруты, popup и версия Windows этой backend-задачей не изменены.
[Device backend review 39086058944](https://github.com/romankenig/PrettyLisaVPN/actions/runs/39086058944)
завершился success: 299 Windows tests и native capture с записанными ответами
backend из изолированной CI PostgreSQL. Авторизация UI и node agent там
симулируются; это не live-проверка VPN-трафика или платежей.
Фактические deploy/version/readiness и миграция 0018 зафиксированы в
[PR #8](https://github.com/romankenig/PrettyLisaVPN/pull/8).


Backend 0.3.0 реализует общий JSON v1 messages API и account-wide ACK,
см. [сообщения аккаунту](account-messages.md). Стрелки сообщений теперь опираются
на реализованный backend-контракт; публикация служебной CLI определяет наличие
контента. После ACK на Windows следующий запрос другого устройства того же
аккаунта не возвращает эту редакцию. Android/iOS и другие приложения получают
этот flow после подключения контракта в своих клиентах; их UI здесь не описан.

Поддержка Windows 0.9.0: стабильный UUID при повторе открытой формы, GET статуса
перед повторным POST; закрытие не отменяет серверный приём. SMTP — только на
backend 0.4.0. Гарантии и ограничения: [support-ui.md](support-ui.md).

## Язык интерфейса — Windows 0.12.0

Внизу sidebar, включая login/OTP, добавлен раскрывающийся выбор шести языков.
Смена языка не меняет маршрут, не очищает формы, не выполняет logout и не создаёт
VPN/billing operations. Ручная настройка сохраняется; язык интерфейса и версия ОС
независимы. Клавиатура, выбор флага/English/native names и безопасная автонастройка
до VPN описаны в [windows-localization.md](windows-localization.md).


## Сопоставление с Android 0.2.0

Windows 0.12.0 остаётся без изменений; его палитра, логотип, Rubik и состояния
компонентов перенесены в мобильную UI-основу Android. Три вкладки, вертикальные
карточки и отдельный экран локальной формы заменяют sidebar/desktop popup.
Это не добавляет Windows routes/API и не подтверждает Android auth/VPN интеграцию.
См. [Android design](android-design.md) и [архитектуру](android-architecture.md).


Android 0.6.0 переносит выбор шести языков в правый верхний угол общей мобильной
шапки; auth/OTP и экраны аккаунта используют одну шапку с логотипом и версиями.
Смена языка не создаёт новый маршрут и не повторяет HTTP-операции. Resend/change
email — текстовые действия над подтверждением OTP. Windows-маршруты и backend
не меняются; детали: [android-language-ui.md](android-language-ui.md).

Android 0.6.1 уточняет общую шапку: увеличенный бренд, выровненный двуязычный
selector, компактная фактическая backend SemVer и строчные локализованные подписи.
При крупном шрифте selector справа сверху занимает отдельную строку. Маршруты,
API и Windows unchanged; приёмка: [android-language-ui.md](android-language-ui.md).

Android 0.6.2 переносит версии в общий footer под мобильной навигацией/экранами.
Полоска остаётся над клавиатурой и учитывает системные отступы; флаг сближен с
названиями языка. Маршруты, Windows и backend unchanged; детали и приёмка:
[android-language-ui.md](android-language-ui.md).

Android 0.6.3 приводит About к Windows 0.12.0: версии, пустой FAQ, помощь/обращение
в поддержку, посвящение. На телефоне карточки вертикальные, поддержка открывается
существующим экраном SUPPORT с прежним Back/draft guard. Fixture-only messages и
Scenarios перенесены из About в Settings; обычный live Home сохраняет Messages.
OTP resend/change email сгруппированы в FlowRow перед sign in, с переносом при
нехватке ширины. Windows/backend не меняются; см. [android-about-otp-ui.md](android-about-otp-ui.md).

Android 0.6.4 уменьшает только отступы OTP-ссылок (80dp → 56dp вместе с touch row)
и исправляет симметрию Android знака. Ссылки используют Rubik Medium/Christalle;
переходы, cooldown, Back guard, Windows и backend unchanged. См.
[android-otp-icon-polish.md](android-otp-icon-polish.md).

Android 0.7.0 сверяет главную/настройки с текущим Windows: сводка аккаунта,
автопилот/страна, текущая сеть и режимы защиты. Служебные кнопки убраны с Home:
Messages перенесены в Settings, Support по-прежнему из About. Connect — только
UI preview без backend VPN mutation. Устройства используют edge-pull refresh;
Settings содержит иконки и красный logout. Support сохраняет Back/draft guard,
показывает подготовку/имена/крестик вложений и одну отправку без Done; диагностический
техблок opt-in. Windows routes/backend unchanged; см.
[android-home-support-polish.md](android-home-support-polish.md).


### Android 0.7.1: локации, устройства и связь

Home использует один dropdown автопилот → топ-3 → все доступные страны с флагами
и фактическим quality из GET /vpn/countries. Текущие регион/IP находятся внутри
карточки подключения. Connect остаётся активным UI preview без VPN/session POST.
Devices показывает только ACTIVE, текущее устройство первым с яркой отметкой;
отзыв текущего устройства по-прежнему завершает сессию. Settings → уведомления
сервиса сохраняет серверные ACK revision/navigation guards и отличается от поддержки.
Общая полоса потери связи доступна на всех live-маршрутах, включая auth, над footer.
При возвращении default network с INTERNET capability проверяется public GET /version;
OS VALIDATED не требуется (проверка Android может быть заблокирована при доступном API);
при остановке Activity callback/опрос освобождаются. Windows/backend не изменены.
См. [Android handoff](android-location-connectivity-polish.md).


### Android 0.7.2: OTP и служебные popup

Settings больше не содержит уведомлений; маршрут MESSAGES удалён из live UI.
После авторизации Android получает GET /messages и показывает очередь по одному
popup, подобно Windows AccountMessages. Данные очереди/отсрочки только в памяти
текущего входа, истории/архива нет. «Позже»/Back закрывает без ACK; подтверждение
или целевое действие отправляет ACK UUID/revision, переход — после успеха.
Ошибка оставляет popup с retry; expiry скрывает сообщение и блокирует запоздалый
переход; существующие подтверждения logout/revoke/payment/discard имеют приоритет.
После перезапуска неподтверждённое сообщение может прийти снова, как в Windows.
Пауза resend OTP — 60 секунд; текущая установка отмечена Heliotrope/Christalle.
Backend/Windows не изменены; UI connect остаётся preview. См.
[handoff](android-otp-popup-polish.md).


### Android 0.8.0: настоящий VPN lifecycle

Home connect теперь запускает системный VPN consent, затем отдельное notification
permission и production WireGuard VpnService. Отказ не создаёт backend session.
Кнопка становится disconnect в connecting/verifying/connected; после сбоя доступны
ошибка и повтор cleanup. Connected только после VPN-bound проверки, не по UP.
Logout сначала прекращает VPN и очищает backend session; неподтверждённый cleanup
сохраняет credentials для повтора. При current-device revoke local stop обязателен,
затем подтверждённый RPC передаёт durable termination серверу и завершает вход. Back/tab/rotation не
повторяют POST и не владеют lifetime туннеля; stop есть в постоянном уведомлении.
Отдельные fixture-маршруты по-прежнему явно симулированы, release их не содержит.
Windows navigation/backend unchanged; [handoff](android-vpn-runtime.md).


### Android 0.14.0 / Windows 0.17.0: порядок подключения

Home при CONNECTING показывает «Первое подключение может занять пару минут.»
в дополнение к текущему способу/переключению; после завершения или отмены подсказка
исчезает. После подтверждённого Internet-успеха локально сохраняется ID способа,
который становится первым при следующей попытке, в том числе после перезапуска.
Остальные адаптеры сохраняют порядок, каждый вызывается не более одного раза;
неуспех/отмена не меняют выбор. Это реализованное поведение обоих клиентов,
backend API/схема и маршруты навигации не меняются. См.
[handoff](connection-method-preference.md).

### Android 0.14.2 / Windows 0.17.2: cleanup and connection labels

Home displays WireGuard+ for the unchanged wireguard_relay method. The banner
listing implemented methods is removed; the first-connection hint uses 60% opacity.
Failed cleanup exposes disconnect/retry, including when the local tunnel is down;
fallback cannot start while cleanup remains uncertain. Authenticated startup
recovers abandoned access for this device once, without interrupting a current
in-process connection. Free balance stops extrapolating after 60 seconds without
fresh account data. Backend integration is implemented, not a placeholder; see
[quota handoff](free-quota-cleanup.md). Navigation routes and auth remain unchanged.

### Android 0.15.0 / Windows 0.18.0: native SoftEther selection

Advanced settings includes SoftEther and SoftEther+ alongside SSTP/SSTP+ and the
other managed methods. The persisted nonempty selection, last successful method,
progress messages and confirmed cleanup gate are unchanged. These rows now use
real native adapters; backend opt-in deployment and packaged VPN acceptance remain
pending. No new route, popup or external transition. See managed-transports.md.


### Android 0.17.0 / Windows 0.20.0: service selection polish

Home keeps the three traffic modes as compact segmented controls; the adjacent
Choose services action opens the same editor. Selected sites appear as icons with
accessible names. Editor switches, search and category headings replace checkbox
rows with domain details. Include/exclude tabs still edit independent saved lists;
changing the tab does not change the active Home mode. Saving disconnects and
applies on the next manual connection. Database catalog integration is real;
category is optional for compatibility. Autopilot has no visible score; country
rows include three rating bars. No new route, auth guard or external transition.
See [handoff](traffic-polish.md) and the task PR for actual native screenshots.

### Windows 0.21.0: split VPN location

In include/exclude mode only, the right traffic card shows VPN IP/location from
ifconfig.me, with country/city for that measured IP. The left observation keeps
its existing provider. Full-traffic mode has only the left location. Disconnected
and pending states never query the VPN-location provider; teardown clears stale
values. Saving a Telegram preset also persists its database-owned IPv4 networks;
manual masks remain domain-only. No new navigation route or external browser
transition is introduced. See [handoff](telegram-service-routing.md) for actual
validation/rollout evidence; these controls are wired to native providers.
The Home selection uses service-colored 20 px icons, 4 px gaps and one row.
Overflow appears as an ellipsis with hidden names in its accessible description
and tooltip; resizing never changes the saved selection. Picker styling remains
unchanged. No new route or automatic reconnection is introduced.
Entries without a packaged logo use the same ellipsis even with available space;
no generic globe or letter-badge fallback appears in the Home row.

### Windows 0.22.0 / Android 0.19.0: Home refresh and service recommendations

The Windows Home heading has an accessible refresh button for account, countries
and location; Android Home uses a downward pull. Neither action navigates or
reconnects. Loading indicators replace stale location values during transitions.
Home read errors tolerate 15 seconds of continuous network failure; auth failures
remain immediate. The service editor promotes ten database-ranked entries by
mode/language, then shows the entire alphabetic list. Both sections share each
service's selection, while include/exclude lists remain independent. These are
implemented backend/native integrations, not pending mock screens. No new route,
auth guard or external browser transition. Android's notification opens the same
MainActivity or requests cleanup through the existing VPN controller.
See [handoff](home-refresh-catalog.md) for release verification status.

### Windows 0.23.0: installation and VPN permissions

Setup adds system shortcuts and an uninstaller. Home Connect/Disconnect and
automatic fallback use the installed PrettyLisaVPN service; no external WireGuard
window or per-connection Windows elevation is opened. Missing service errors tell
the user to rerun setup. Administrator consent belongs to setup/update/uninstall;
the client remains unelevated. These are implemented native integrations, with
remote validation tracked in [handoff](windows-installer-service.md). App routes,
auth guards, browser transitions and account storage are unchanged.


### Chrome 0.1.1: persistent login and webmail round trip

The Chrome popup restores its code-entry screen and requested email after it closes.
The user can open webmail in another tab and return, or use the new button to open
the same sign-in page in a normal extension tab. The implemented worker owns OTP
request state; no external mailbox URL is inferred and no OTP is stored. Existing
real backend OTP verification is unchanged. Authentication survives browser restart;
old proxy overrides are cleared and a new connection requires explicit Connect.
Windows navigation is unchanged. See [Chrome handoff](chrome-extension.md) for
verification and the separate proxy node/DNS rollout dependency.

### Dashboard 0.6.1: separate iOS download destinations

The authenticated API dashboard now offers separate iOS buttons for Simulator
(`/dashboard/downloads/ios-simulator.zip`) and physical iPhone
(`/dashboard/downloads/ios-unsigned.zip`). Simulator instructions describe uploading
the downloaded ARM64 ZIP to a compatible browser service; there is no automatic
upload, external account creation or inferred service URL. Device signing and
Simulator limitations stay visible. These implemented download transitions do not
change Windows navigation. Publication and exact-archive Keychain/launch acceptance
are tracked in [the download handoff](dashboard-client-downloads.md).

### Dashboard 0.6.2: proportional availability history

The overall/group hour strip shows proportional server-state colors with exact
counts on hover or keyboard focus. Clicking an hour still opens the existing
measurement details, and filters keep their current routes. This is implemented
dashboard presentation using the existing API; Windows navigation is unchanged.
See [history handoff](dashboard-group-metrics.md#proportional-availability-history--2026-11-06).

### Android 0.23.0: subscription presentation and refresh

The live Android subscription screen uses access/price/payment cards and top-only
pull-to-refresh with an accessibility action. The old bottom refresh button and
unavailable provider controls are removed. Bottom “change subscription” retains
the existing single-use authenticated portal transition; browser resume refreshes
billing. Authorized native method replacement and red cancellation still require
confirmation and an authoritative server result, preserving paid access. Manually
assigned Platinum receives no invented cancellation capability. These are actual
UI transitions on the existing backend integration; live merchant activation is
still pending. Windows routes and its version are unchanged. See
[Android subscription handoff](android-subscription-layout.md).

### Android 0.23.1: optional split-mode location

The lower Home traffic card renders its location section only for a connected
split mode with observed metadata. Failed/not-yet-completed lookups leave no
placeholder or divider; an IP-only observation remains useful without an unknown
region label. Existing minute/manual refresh restores the section automatically.
VPN state/errors, routes and external lookups are unchanged; this is implemented
Android presentation, with no pending backend integration. See
[location handoff](android-optional-location.md).

### Android 0.24.0: connection recovery and method reset

Home adds a 48dp reset icon next to Connect/Disconnect. It clears learned method
preference/recent failures, closes the old local/remote session, then starts a new
selection for the displayed country; configured allowed methods are retained.
Manual cancellation wins over a pending reset. Checking, waiting-for-network and
reconnecting replace a misleading connected label in both Home and its ongoing
notification. Existing cancel/disconnect remains available. Background recovery
uses the same verified adapters and cleanup barriers; it never reopens a session
after explicit disconnect, account change or access expiry. No new backend API or
Windows transition is pending. See [recovery handoff](android-connection-recovery.md).

## Windows 0.27.0 — DEMO, documents and plan comparison

Implemented UI: Login → DEMO → Home; OTP → change email → Login (email retained,
code cleared); Home Upgrade → Settings / Subscription; guest Buy → confirmed VPN
cleanup/logout → Login → OTP → Subscription. Guest Register/locked country or split
choice → Login → Home. Return routes are allowlisted, never external URLs. Devices
and Advanced Settings are available in DEMO; only ACTIVE devices are listed.

Legal buttons on Login/OTP/About open fixed localized terms/privacy/refunds/payments
pages through native allowlisting. Subscription shows PREMIUM/FREE/DEMO, API-backed
prices with a display-only fallback, icon refresh, current plan and bottom management.
Actual renewal confirmation preserves contract price/currency. Existing provider
capability and idempotency gates remain; a portal return reloads authoritative data.

Backend integration is implemented in 0.40.0 (`POST /auth/demo`, platform WINDOWS),
awaiting deployment. See [full handoff](windows-android-parity.md) for identity limits,
Kaspersky handoff, fallback/DNS verification and release evidence.

## Windows 0.27.1 — keep authentication through network failures

Implemented: Home, Devices, Subscription and authenticated dialogs renew expiring
access tokens through the same session service as VPN heartbeats. A temporary
refresh/storage/API failure keeps the existing screen and account; Home can retry
through its refresh icon or periodic reload. Startup restoration keeps its existing
temporary-unavailable retry screen. Confirmed revocation, blocked/expired session
or explicit logout still returns to Login. No new route or external link is added.

Backend 0.40.1 adds optional idempotent refresh (migration 0048); deployment and
exact native screenshots are recorded separately in the task PR. See
[session recovery handoff](windows-session-resilience.md).

## Windows 0.28.0 / Android 0.27.1 — service selection and FREE upgrade

Implemented on both clients: service picker → selected (alphabetical) → remaining
popular top ten → remaining catalog (alphabetical), without duplicate rows. Empty
groups disappear and toggles immediately move a service; saving/cancelling keeps
the existing draft boundary. FREE/DEMO comparison explicitly marks registration.

Home Connect with a fresh exhausted FREE balance → Subscription with the PREMIUM
offer first. Windows also follows this route after authoritative quota rejection;
Android displays the quota explanation and Buy PREMIUM action for that rejection.
No payment starts from either transition. Unknown, stale or previous-UTC-day quota
does not block a server-validated attempt; reserved-but-usable seconds are retained.
Existing DEMO restrictions and paid-account controls are unchanged.

Only a displayed current protocol has the small “reset settings” action. Windows
now clears its remembered successful method and retries enabled methods after
confirmed cleanup; Android keeps its existing reset/recovery implementation.
Allowed-method settings, country and traffic selection remain. Cancellation,
account change or disposal prevents a queued Windows reconnect; cleanup failure
leaves the connection stopped/failed without creating another tunnel.

No backend endpoint, migration or integration is pending for these transitions.
Billing capability gates still decide whether Buy can open real checkout.
See [client handoff](client-selection-polish.md) for validation and artifact identity.

## Windows 0.28.1 / Android 0.27.2 — confirmed reset and current-device exit

Implemented: the protocol's refresh icon opens an explanation → Cancel closes it
without a connection change; Confirm invokes the existing method reset/reconnect.
Escape (Windows) or Back/outside dismissal (Android) also cancels. A lost/currently
hidden protocol removes the dialog. Country and traffic choices are preserved.

Windows Settings → Devices scrolls through the main content viewport, including
mouse-wheel input over device cards. Current-device Sign out → confirmation →
local VPN cleanup → existing device revoke API → secure credential deletion → Login.
Failures remain retryable without a new tunnel or automatic logout. Other-device
revocation remains on the device list. No new route or backend integration is pending.
See [handoff](device-scroll-reset-confirm.md) for native tests and release evidence.

## Android 0.27.3 — split-traffic location

Android Home keeps the secondary location row visible while connected in
“selected” and “except selected” modes, including failed metadata lookups.
Expected session/direct-location fallback and fresh observations use the existing
card; no route, popup or external transition is added. Windows is unchanged.
There is no pending backend integration. See [handoff](android-secondary-location.md).

## Random methods — Windows 0.29.0 / Android 0.28.0 / iOS 0.4.0 / macOS 0.3.0

Settings → Advanced settings → refresh icon selects a nonempty random subset and
shuffles its saved base attempt order. Selected methods are displayed first in
that order. The action updates local settings without a popup, backend call or
connection interruption. Existing success priority and Android recovery/cooldown
still apply. Home's confirmed reset/reconnect action is independent and unchanged.
Apple's shared Settings method editor keeps its disconnected-only guard. No new
routes or external transitions, and no backend integration is pending. See
[handoff](random-method-selection.md) for persistence compatibility and evidence.

### Android 0.28.2 — stable method list and refresh feedback

Android Settings → Advanced settings keeps every method in alphabetical display
order, independently of the saved connection attempt order. Refresh rotates the
icon and briefly highlights changed choices; neither it nor checkbox editing moves
rows. Both explanatory captions are removed. Routes, backend integration and VPN
behavior are unchanged; Windows/Apple screens retain their existing behavior.
See the [Android correction handoff](random-method-selection.md#android-display-correction--2026-11-15).

## Chrome 0.3.0 — guest entry, languages and public links

Windows navigation/version are unchanged. Chrome Login → DEMO calls real guest
admission (backend 0.41.0), persists auth and opens Home. Guest country/subscription/
support → confirmed proxy cleanup and logout → email OTP Login. Existing device
and connection flows remain; DEMO is AUTO-only. No fake local session fallback.

Login/About → localized official website or one of four documents in a browser
tab. The six-language flag menu preserves selection. Remove the sign-in-tab link,
persistence explanation and redundant HTTPS proxy settings card, keeping transport
and scope in Home/About. Website Chrome download → fixed public ZIP with actual
publisher version and unpacked-install instructions. Store installation is pending.

Implementation is complete; production backend rollout and live guest traffic
acceptance remain separate. See [handoff](chrome-ui-demo.md) and its explicitly
deferred investigation of Chrome disabling the extension after closing the popup.

## Chrome 0.4.0 — countries, plans and advanced settings

Home → destination picker uses bundled flag images and localized country names,
including the active connection row. Click/Enter selects an available API country;
arrow keys/Home/End move through available options; Escape, Tab or an outside
click dismisses the list. The popup chooses above/below placement to keep options
visible. DEMO remains AUTO-only; selection is locked while connecting/connected.

Settings → Advanced Settings → Back returns to Settings and keeps its sidebar
selection. Like Android, this screen groups connection methods; Chrome currently
has only HTTPS proxy, shown selected/read-only. It does not introduce native
tunnels or a nonfunctional method selector. DEMO may open this screen too.

About's separate privacy accordion is removed. Documents → Privacy Policy keeps
the existing localized website link; website 0.6.1 adds the moved browser-specific
disclosure in clause 2.6. Home's redundant transport caption is removed; the scope
card and FAQ remain. Plan names retain uppercase and the shared Android emojis.
See [handoff](chrome-country-settings.md); no pending backend endpoint integration.

## Chrome 0.3.2 — device-list crash recovery and connection feedback

DEMO or registered account → Settings → Devices consumes the existing API's
top-level device list and marks the current device. Malformed/unavailable data
shows the existing error message while navigation remains usable; re-entering
Devices retries the request without stale cards. A successful other-device revoke
refreshes that same list. Current-device revoke finishes cleanup/sign-out and
returns to Login without fetching devices with a removed session.

Home's DEMO hint explicitly says location selection requires registration;
autopilot and Connect stay available. A Chrome proxy-error event now rechecks
ownership and verified egress before showing failure. Healthy checks preserve
CONNECTED; actual failures remain visible, with recovery on a successful check.
The existing registration transition and proxy settings are unchanged.

No new screen, route, entitlement or backend integration is introduced. Windows
and backend versions are unchanged. See [handoff](chrome-devices-fix.md).

## Shared FAQ update — Windows 0.31.2

The About selector now shows the same nine localized questions as the website
and other clients, generated from `content/faq/catalog.json`. Answers use separate
paragraphs; PREMIUM keeps uppercase. FAQ support links open the existing support
dialog, retaining the DEMO registration guard. Payment-rule links call the existing
`open_public_document` command with `payments` and the selected language; failures
show the existing document-open error. The old FAQ home/subscription links are
replaced by instructions and public payment rules. No route or auth guard is added;
no backend integration is pending. See [FAQ handoff](shared-faq.md).

## Platega checkout host — website/backend 1.0.2

Продакшен и Тестовый контур: Android 1.0.2 → «Купить»/«Продлить» → сайт →
Platega теперь допускает точный origin `https://platigate.net`, возвращаемый API
провайдера. Возврат в Android и подтверждение результата остаются прежними;
Windows и остальные клиенты не изменяются. Backend интеграция реализована,
фактические deploy и ручная оплата фиксируются отдельно в
[handoff](platega-checkout-host-102.md).

# Website recurring restoration — 0.7.3 / backend 0.54.5

Test environment only; Windows and other client navigation/source versions are unchanged.
Website offer → explicit monthly consent → Pay → Platega in the same tab.
The provider returns to `/account/success/` or `/account/failure/` with an operation
UUID; the authenticated API decides the rendered result. FAILED/CANCELED show failure,
SUCCEEDED shows success, PENDING continues verification without automatic redirection.
Refresh and repeated login preserve the operation; Retry returns to the offer without
creating a payment. Callback remains `https://prettylisavpn.com/api/payments/platega/callback`.
These flows are implemented/tested with a mock provider; test live billing remains
disabled. See [restoration handoff](website-recurring-restore.md).

## Автоподбор маршрута — Тестовый контур

Windows 0.32.0: в «Настройки → Расширенные настройки» отдельная настройка
«Автоподбор маршрута» и пояснение о прямом IP. По умолчанию
включена, доступна также DEMO. Сначала отключение и подтверждение cleanup, затем
сохранение выбора без переподключения. При ошибке прежняя настройка сохраняется.
В интерфейсе объясняется раскрытие обычного IP при прямом подключении.

Три основных режима и два независимых списка сохранены. Android 0.31.0 использует
тот же переход. iOS 0.7.0 и Chrome 0.6.0 используют тот же путь к автоподбору;
macOS 0.6.0 — раздел «Расширенные настройки» на экране настроек.
На главной всех клиентов остаются только три режима и выбор сервисов/масок,
переключателя и пояснения автоподбора там нет. Chrome сохраняет браузерную
область действия. UI и локальный профиль связаны с действующим движком/PAC;
новая backend-интеграция не ожидается. [Алгоритм и handoff](adaptive-routing.md).

## Android 1.0.1 — устранение дубликатов установки

Тестовый контур и Продакшен; Windows не меняется. Android: настройки → устройства
→ «это тот же телефон» у другой записи Android → подтверждение → обновлённый
список и счётчик. Текущий вход сохраняется, старая установка теряет доступ.
Переход связан с POST /devices/{id}/replace в backend 1.0.0; фактический rollout
фиксируется в [handoff](android-production-101.md). Совпадение названия модели
не запускает объединение автоматически. Внешний кабинет подписки использует
переносимую версию сайта 1.0.0 и её подтверждения продления/отмены.


## Platega redirect contract — backend/site 1.0.3 (2026-11-27)

Продакшен and Тестовый контур. Android 1.0.2/code77 still opens the authenticated
website from Buy/Renew; no client source changes. The website now uses the exact
POST-returned HTTPS checkout URL supplied by its authenticated billing API, with
no fixed provider-domain list and no URL reconstruction. Missing/unproven links
use the existing bounded waiting/error/return flow, preserving the operation ID.
Success still requires verified server settlement; browser return alone never
unlocks Premium. Legacy Windows direct-provider host restrictions are unchanged;
this task changes Android → website navigation only. Implementation/test evidence
and actual deployment are distinguished in [the handoff](platega-documented-checkout-103.md).


## Android payment retry and return — 1.0.3 (2026-11-27)

Продакшен, затем Тестовый контур. Windows client behavior is unchanged.
Android Buy/Renew opens the authenticated website with `action=pay&client=android`;
Check operation opens the same account without a purchase intent. A pending
transaction does not disable Buy/Renew. Payment and RUB display require Russian
language OR the persisted initial direct country RU; otherwise USD and a disabled
purchase button. VPN exit country never substitutes for the initial observation.
Website explicit retry uses `replace_operation_id`; unknown POST recovery reuses
its saved request UUID. Ordinary refresh/return never requests replacement.
Success/failure provide a full-width purple app-return button and one automatic
intent attempt after 5 seconds; pending pages offer manual return. No browser
security warning is bypassed. The app refreshes subscription state on resume.
Backend integration is implemented in 1.1.0; real deploy/CI receipts are recorded
in [the task handoff](payment-retry-reminders-110.md), separately from fixtures.

## Fresh Android checkout — 1.0.4 (2026-11-27)

Продакшен, затем Тестовый контур. Windows unchanged. This supersedes the separate
Android Check operation action described above: the subscription screen now keeps
the ordinary Buy/Renew button, without an old-payment link or technical explanation.
Each explicit purchase opens the website to create a new checkout; known unpaid
receipts are replaced internally. Website account refresh and status returns do
not open provider links. Reminder Pay follows the same rule. An uncertain POST
retains its request UUID until recovered, before a fresh action can replace it.
Return-to-app and verified subscription refresh are unchanged. Backend integration
is implemented in 1.1.1, website 1.0.5; cancellation behavior is deliberately
unchanged. See [handoff](fresh-checkout-111.md) for actual validation/publication.
## Website 1.0.7 — header account entry

Website header → localized `/account/` → existing email OTP for guests or the
current subscription view for authenticated users. This reuses the purchase/manage
destination without issuing a payment or changing native Windows routes and guards.
All six languages preserve their account route; integration already exists, with
no pending backend work. See [website handoff](website-header-copy.md).

Website 1.0.9: the authenticated public-site header now performs the existing
server logout and returns to web OTP sign-in; anonymous visitors retain the
localized account link. Windows routes and backend contracts are unchanged.
See [website header session](website-header-session.md).

Chrome 0.8.1 (test): sign-in stays on the email screen after gateway/malformed
responses and enters the OTP screen only after confirmed acceptance; a successful
retry clears the displayed error. About renders uppercase FAQ with the shared
catalogue. Existing backend integration and Windows routes are unchanged. See
[Chrome diagnosis and acceptance](chrome-connection-auth-fixes.md).

Chrome 0.9.0 (test): guest Home has an explicit back-to-sign-in action that confirms
lease cleanup/logout before returning. Connect immediately exposes Disconnect and
an animated pending status; cancelling a queued/starting connection prevents late
activation. OTP offers a 60-second resend countdown, retained through popup/worker
restart; changing email does not bypass it. Home and advanced settings no longer
expose split/direct-fallback controls. About keeps the shared FAQ catalogue with
an explicit Chrome-specific scope notice on conflicting answers.

Support now edits reply email, adds/removes up to three screenshots and previews
optional diagnostic logs. An uncertain submission survives popup/worker/browser
restart as one frozen account-scoped report; reopening Support offers status/retry
for that same request. Existing support POST/status integration is implemented;
Chrome diagnostics require backend 1.3.0. No new Windows transitions. See
[Chrome flow and support handoff](chrome-flow-support.md).

## Chrome 0.10.1 navigation follow-up

Superseded by Chrome 0.10.2 on the test channel: the automatic-method Home link
is removed. Advanced settings owns the automatic-selection switch and persistent
checkboxes; switching automatic selection off pins one checked method. Home's
live status names the method being tried and the prior unsuccessful method.
Logout goes directly to authorization without a confirmation dialog. Disconnect
removes local proxy protection immediately and server cleanup runs in the background;
new connections still require confirmed cleanup. These are implemented transitions
using existing backend APIs; see [0.10.2 handoff](chrome-responsive-0102.md).

Тестовый контур: Advanced settings now uses persistent method checkboxes and an
all-methods checkbox. At least one method remains selected; editing is disabled
during connection transitions. Home shows automatic selection while disconnected
with multiple methods, and the actual attempted/connected method while active.
Selected native methods without a host show a short availability notice and
collapsed installation instructions/refresh. Preferences apply to the next
connection without interrupting an established one. Home updates quota every
second using the existing backend observation.
Popup account refresh resumes interrupted VPN verification promptly. These are
implemented transitions, without pending backend endpoints. See
[Chrome 0.10.1 handoff](chrome-account-0101.md) for stable-ID upgrade limitations.
The same-version owner-requested selection follow-up is documented in
[method selection](chrome-method-selection.md); it uses existing backend APIs.


## Chrome 0.12.0: service multi-select

Тестовый контур; Windows unchanged. Chrome Home → «что защищаем» →
«выбрать сервисы» opens a bounded, searchable grouped multi-select with local
service icons; save commits both service choices and custom masks, close/Escape
cancels the draft. Escape restores trigger focus. Fresh preferences seed the same
include/exclude lists as Android when the catalog is complete. The catalog and
routing backend integrations already exist; no pending/new endpoint is implied.
Transport checkboxes remain only in advanced settings; no transport picker is
added to Home. See [Chrome 0.12.0](chrome-0120.md).


## Chrome 0.13.1: stable editor and direct checkout

Тестовый контур. Service-editor draft toggles do not reorder or remove rows;
Save commits selection, and the next opening applies selected-first grouping.
Background server cleanup retains its journal without a global Home notice.
Chrome 0.13.2 replaces the preparation/switching captions with the method name
and its attempt/result; cleanup of a failed attempt displays its failure until
the next method starts. Server preparation and native startup/proof each have a
separate ten-second ceiling; total preparation plus checking can exceed ten seconds.
Exhausting the requested candidates leaves a terminal method failure without a
spinner. Alarms/proxy-error callbacks and worker restart do not silently repeat
that failed initial attempt. Explicit disconnect/retry remains available;
automatic recovery of a previously verified connection is preserved. Failed
initial leases are not renewed; fail-closed policy and native/server expiry remain.

Chrome buy/renew → authenticated website handoff with `action=pay&client=chrome`
→ existing authoritative payment workflow → provider URL. Website 1.0.10 handles
the Chrome intent without a second Buy click, retains reload idempotency and any
required recurring consent, and does not create an Android return link. Backend
contract unchanged; live provider checkout has not been exercised by this task.
See [Chrome 0.13.1 handoff](chrome-0131.md) for pending live connection acceptance.
The current [Chrome 0.13.2 investigation](chrome-0132.md) keeps native WireGuard+
acceptance separate from UI fixture checks. Windows navigation is unchanged.

## Chrome 0.13.0: traffic controls and method reset

Тестовый контур; Windows unchanged. Home separates the compact traffic mode
selector from the text action opening the service editor. Include/exclude show
saved local logos before opening the editor, including while connected. The
editor's “add your own service” opens a modal with domain examples and validation;
adding changes the draft, Save commits it, Close/Escape cancels it. Unknown logos,
custom domains and overflow use an ellipsis in the compact Home strip.

Connected Home displays the actual method and a reset action. Its confirmation
forgets the remembered success, preserves checked methods and reconnects in their
default order after confirmed cleanup. Cancel leaves the connection untouched;
user disconnect cancels the pending reconnect. No direct method picker is added
to Home. Existing native/API integration is used; no pending backend endpoint.
See [Chrome 0.13.0 handoff](chrome-0130.md).

## Chrome 0.14.0: route locations and failed retry

Chrome 0.14.1 correction (test; approved production version 1.0.0): both Home
location blocks and their metadata requests now require CONNECTED with a proven
IP. Failed, disconnected and connecting states hide locations and cancel pending
lookups. The one-time disconnected billing-country lookup remains independent.
No backend endpoint or navigation destination changes.

Test contour; Windows unchanged. Home uses Connect for terminal FAILED, while
ongoing attempts retain Disconnect as cancellation. A muted first-connection hint
appears below the action. Include shows direct location in the main block and
VPN location beside selected services; Exclude reverses them. Unknown metadata
does not affect VPN state. Geolocation fallback and cancellation are implemented
in Chrome; no pending backend endpoint. Existing authentication/external payment
navigation is unchanged. See [Chrome 0.14.0 handoff](chrome-0140.md).

## Website 1.0.11: Telegram channel

Тестовый контур; Windows unchanged. The public homepage now offers a localized
Telegram invitation immediately before FAQ. Its ordinary HTTPS link opens
`https://t.me/prettylisavpn` in the same tab. Implemented in all six languages;
no authentication guard, native route or pending backend integration.

## Chrome 1.0.1: About and connection methods

Тестовый контур и Продакшен; Windows unchanged. About → Telegram opens
https://t.me/prettylisavpn in a new tab below Help and support, without auth or
backend integration. Advanced settings retain unavailable methods as disabled
checkboxes with a Windows installer hint. Existing routing/auth guards unchanged.
See [Chrome 1.0.1](chrome-101.md).

## Chrome 1.1.0 installer and dashboard 0.19.1

Тестовый контур и Продакшен; Windows app/backend unchanged. Dashboard → Chrome
EXE launches a per-user installation wizard. Finish opens chrome://extensions
and copies the stable extension directory; the user adds it through Developer
mode / Load unpacked (or reloads an existing installation). No Chrome profile
editing, enterprise policy or Web Store integration. Advanced settings point to
the unified installer when the native component is unavailable. EXE/ZIP links
are fixed, channel-scoped and gated by verified catalog metadata. No pending API.

## Website 1.0.12: visible Telegram handle

Тестовый контур и Продакшен; Windows unchanged. The existing homepage Telegram
card now shows `@prettylisavpn` beside its CTA (above on narrow screens).
This is selectable text; the existing same-tab channel link, routes and auth
guards are unchanged. No pending backend integration.

## Chrome 1.1.1: durable identity before registration

Тестовый контур и Продакшен; Windows app unchanged. On Windows, account login
and DEMO require the component supplied by the unified EXE to read the durable
installation ID. Failure keeps the existing sign-in screen and shows the identity
recovery error; no registration API call is sent. Existing signed-in session
refresh is unchanged. No new route or pending backend integration. See
[Chrome 1.1.1](chrome-111.md).

## Windows 1.0.0: connection deadline and diagnostics export

Тестовый контур; backend 1.5.0 unchanged. Home → connect stops new attempts at
10 seconds and shows failure; cleanup can continue with a disabled action until
confirmed. Late callbacks cannot restore Connected. Support → technical preview →
«Скачать всё» opens native Windows Save As and exports the complete shown v4 JSON,
including a frozen uncertain-submission snapshot. Cancel returns to the same form;
write failure permits retry. No support submission or new backend integration.
Subscription retains its routes/guards/payment handoff in one compact paid card.
During setup and cleanup, Home retains its cached profile and defers /me reads
and network warnings. Leaving that transition triggers a fresh profile read.
Paid subscription states fit the native window without scrolling; actions remain
the same website payment transitions.
See [Windows 1.0.0](windows-100.md).


## Windows 1.0.1: retries and retained local statistics

Тестовый контур и Продакшен. Home retains Connecting across the finite method pass;
progress includes attempt index/total, and cleanup progress precedes the next method.
Cancel keeps the existing safe disconnect boundary. About FAQ/support have equal
card dimensions; advanced method checkbox positions remain fixed until shuffle.
Support → «Статистика подключения» → «Скачать статистику» opens native Save As for
anonymous device timing samples retained for 30 days/200 attempts. Cancel stays in
the form; write errors allow retry. «Очистить статистику» removes the retained samples.
This separate local export is not included in the support POST and is not automatically
uploaded. No new route, auth guard or pending backend integration; backend 1.5.1.
See [Windows 1.0.1](windows-101.md) for collection/retention and acceptance identities.


## Windows 1.0.2: clipboard and attached timing samples

Тестовый контур и Продакшен. Support → «что будет приложено» now contains one
JSON preview with the v4 journal and optional `connection_statistics` samples.
«Скопировать всё» writes that entire snapshot to the system clipboard, including
an immutable uncertain-submission snapshot. Success/failure remains in the dialog;
no Save As or external navigation. «Очистить статистику» stays in this disclosure,
is disabled during submission/uncertainty, and removes only retained local samples.
Unchecking technical data excludes both logs and statistics from the support POST.
The closure notice, journal explanation and separate statistics section are removed.
Backend 1.5.2 implements the attachment contract; deploy it before distributing
Windows 1.0.2. Home progress names the current/previous method without a counter.
Existing routes, OTP guards and payment handoffs remain unchanged.
See [release handoff](windows-102.md).
# A/B API transport preparation

The A/B merge adds fixed API entry selection beneath existing screens and routes.
Windows stays at 1.1.1 by the owner's December 11 no-version-change instruction.
No new screen, navigation destination or auth-guard bypass is introduced. Test
builds keep their testing API. Production DNS/TLS and live acceptance are pending;
see [A/B/C handoff](ab-c-migration.md). An ambiguous OTP is not replayed. Existing
pending billing/VPN operations retain their original identity.


## Chrome Extension 1.3.1: installation entry

Тестовый контур и Продакшен. First installation attempts the normal toolbar popup;
Chrome refusal leaves it closed, with no automatic full-tab fallback. Updates do
not open the UI. The setup screen has three short steps, Download and Check again;
existing automatic component detection resumes authentication. Account messages
remain implemented through the existing GET/ACK integration, with no pending
backend work. Windows routes are unchanged. See [handoff](chrome-131.md).
## Dashboard 0.22.0: campaign history

Тестовый контур и Продакшен. В существующем `/dashboard/messages` нажатие названия
рассылки открывает её редактор и накопительный график. Подсказки `?` раскрываются
в заголовках таблицы; ползунок и таблица дают значения графика по времени.
Это реализованный web UI с backend 1.6.1 detail API; Windows UI/маршруты и версия
клиента не меняются. Отдельное клиентское событие показа не реализовано.


## Dashboard 0.22.3: launch audience

The existing campaign report adds «Аудитория» and its expandable definition. Selecting a campaign also shows the fixed launch audience as a dashed horizontal chart reference, with the actual snapshot timestamp. No new route or client navigation is introduced; backend 1.6.4 supplies the nullable snapshot fields. See [audience handoff](campaign-audience-handoff.md).


## Dashboard 0.22.4: payment charts

The existing product analytics page adds payment count and gross amount charts beside new accounts. A RUB/USD switch selects the amount currency; both charts distinguish first and repeat payments. Tariff filtering uses the purchased tariff. No new route or Windows/client transition is introduced. Backend 1.6.5 supplies the additive read-only contract; see [payment analytics handoff](payment-analytics-handoff.md).


## Dashboard 0.23.0: availability history

The existing `/dashboard/backend-availability` URL now opens «История доступности» in place of «Backend и резерв». Period selection, interval zoom, incident details, diagnostics and historical daily/hourly disclosures are implemented dashboard transitions. No Windows/client navigation or backend integration is changed. See [availability history](backend-availability-history.md).

## Dashboard 0.24.0 — countries

Product analytics adds country and count/share selectors and removes the first-silence chart. Existing route and Windows navigation are unchanged. See [country report](country-report.md).

## Android 1.3.1

«Устройства» → компактная кнопка сканирования справа вверху → камера в текущей ориентации телефона → сверка кода или возврат. Windows без изменений.

## Android TV 0.2.1

Вход на ТВ через QR обновляется автоматически каждые 90 секунд. Подтверждение на телефоне и вход через email остаются прежними. Маршруты Windows не меняются. См. [экран входа](android-tv.md).

## Android TV и удалённые настройки

Windows 1.2.0 получает настройки из «Устройства» на телефоне при открытом домашнем
экране зарегистрированного пользователя. Переходы Windows прежние. Получение
не запускает подключение и не прерывает активную сессию. См. [контракт](android-tv.md).

## Windows 1.1.2 · тестовый контур

В гостевом сравнении и новом предложении язык ru выбирает RUB, остальные
языки выбирают USD. Переключателя валют больше нет. Цена договора сохраняется.
«Купить» открывает штатный внешний браузер с языком приложения. Для гостя
используется публичный вход, для аккаунта одноразовый переход через backend.
Старые сведения о стране игнорируются. Условия оплаты проверяет сайт.
При возврате фокуса клиент обновляет сведения через backend. См. [приёмку](commerce.md).


## Windows 1.3.0 · выбор пакета Premium

Подписка → карточка срока с полной суммой → одноразовый переход в системный
браузер → страница провайдера без повторного выбора на сайте. Backend и сайт
реализуют этот путь в том же изменении. Устаревший выбор не запускает покупку
месячного тарифа. При возвращении приложение заново получает состояние подписки.
Без подходящих карточек сохраняются прежние кнопки покупки и продления.
См. [условия показа](commerce.md).
