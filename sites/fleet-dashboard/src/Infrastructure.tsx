import { observationIsFresh, type BackendNode } from "./backendStatus";
import { observationState, type Topology } from "./topology";
import { date } from "./time";
const lifecycle: Record<string, string> = { active: "Действует", prepared: "Подготовка", compatibility: "Совместимость", retired: "Выведен" };
const states: Record<string, string> = { OK: "Подтверждено", DEGRADED: "Есть проблема", FAILED: "Ошибка", UNKNOWN: "Нет свежих данных", STOPPED: "Остановлен", MAINTENANCE: "Обслуживание" };
const evidence: Record<string, string> = { observed: "Наблюдалась", configured: "Настроена", planned: "Планируется" };
const roles: Record<string, string> = { ACTIVE: "Основной API", STANDBY: "API ожидаемо остановлен", DATA_PRIMARY: "Основной БД, API не готов", UNKNOWN: "Роль не подтверждена" };
const kinds: Record<string, string> = { https: "Клиентский HTTPS", origin: "Внутренний API", replication: "Репликация данных", authority: "Согласование ролей", fleet: "Управление VPN", vpn: "Пользовательский VPN-трафик", external: "Внешний сервис" };
const missing = [
  ["Приёмка продукта", "OTP, VPN, поддержка и платежи: нет свежего комплексного испытания. /ready не заменяет приёмку."],
  ["Platega", "Последнее допустимое уведомление, durable inbox, возраст ожидающих операций и сверка: нет данных. Отсутствие новых callback не означает аварию."],
  ["SMTP", "Последняя отправка, очередь и доставка: нет данных. TCP/TLS не подтверждает доставку письма."],
  ["Восстановление backup", "Дата фактического восстановления, сборка и результат: нет данных. Успешная копия не подтверждает восстановление."],
  ["DNS failover", "Состояние управляемого DNS и последнее переключение: нет данных. Кеши DNS могут задержать восстановление старых клиентов и сайта."],
  ["Нагрузка и конфигурация", "Наблюдаемые пики в основной роли и проверка равенства принятой конфигурации: нет данных. Образ остановленного контейнера не подтверждает готовность резерва."],
];
export default function Infrastructure({ topology, nodes, now, unavailable }: { topology: Topology | null; nodes: BackendNode[]; now: number; unavailable: boolean }) {
  if (!topology) return <section className="panel"><h2>Инфраструктура</h2><p>Инвентарь ещё не получен. История HTTP ниже не подтверждает состояние всей инфраструктуры.</p></section>;
  return <section className="panel ha-infrastructure" aria-label="Инфраструктура"><div className="section-title"><div><h2>Инфраструктура и связи</h2><p>Логические имена сохраняются при замене сервера. Настроенная связь не означает успешную проверку.</p></div></div>
    <div className="ha-inventory">{topology.nodes.map(node => {
      const runtime = nodes.find(n => n.id === node.id);
      const guard = node.observations.find(o => o.key === "guard");
      const active = guard && observationState(guard, now, unavailable) === "OK" && guard.value === "ACTIVE";
      return <details key={node.id} className={`ha-inventory-node ${active ? "ha-active" : ""}`}><summary><strong>{node.logical_name}</strong><span>{lifecycle[node.lifecycle]}</span><small>{node.public_ip ?? (node.dns.join(", ") || "Группа сервисов")}</small><small>{guard ? `${observationState(guard, now, unavailable) === "UNKNOWN" ? "Роль не подтверждена" : roles[guard.value] ?? guard.value} · ${date(guard.observed_at)}` : "Роль: нет свежих данных"}</small></summary>
        <p>{node.seller ?? "Продавец не подтверждён"} · {node.region ?? "Размещение не подтверждено"}</p>
        <p>Продавец: {node.seller_source ?? "нет источника"} · {date(node.seller_checked_at)}</p>
        <p>Сеть: {node.network_operator ?? "нет данных"} · {node.asn ?? "ASN не подтверждён"}</p>
        <p>Стоимость: {node.cost ?? "нет данных"} · {node.cost_source ?? "нет источника"} · {date(node.cost_checked_at)}</p>
        <p>DNS: {node.dns.join(", ") || "нет данных"}</p><p>Сервисы: {node.services.join(", ") || "нет данных"}</p>
        {runtime && <p>Backend /version: {!unavailable && observationIsFresh(runtime.observed_at, now) ? runtime.backend_version ?? "недоступна" : "недоступна"} · наблюдение {date(runtime.observed_at)}. Образ и runtime-версия учитываются отдельно.</p>}
        {!node.observations.length && <p>Текущие показатели не поступали.</p>}
        <dl>{node.observations.map((o, index) => <div key={`${o.key}-${index}`}><dt>{o.key} · {states[observationState(o, now, unavailable)]}</dt><dd>{o.value}<small>{o.source} · {date(o.observed_at)} · TTL {o.ttl_seconds} с</small></dd></div>)}</dl>
        <p>Остановленный API на подтверждённом резерве — штатное ожидание. Устаревший показатель не подтверждает текущую роль.</p>
      </details>;
    })}</div>
    <div className="ha-links" aria-label="Связи инфраструктуры">{topology.links.map((link, index) => <details key={index} className={`ha-link ${link.evidence}`}><summary><span>{topology.nodes.find(n => n.id === link.from)?.logical_name}</span><b aria-hidden="true"> → </b><span>{topology.nodes.find(n => n.id === link.to)?.logical_name}</span><small>{kinds[link.kind]} · {evidence[link.evidence]} · {lifecycle[link.lifecycle]}</small></summary><p>Источник связи: проверенный инвентарь. Текущая проверка канала и фактический выбор адреса клиентом: нет данных. Смотрите наблюдения конечных узлов.</p></details>)}</div>
    <details className="ha-filter-help"><summary>Проверки, которые ещё не поступают</summary>{missing.map(([name, description]) => <p key={name}><b>{name}.</b> {description}</p>)}<p><a href="/dashboard/">Открыть подробный отчёт VPN-флота</a>. Проверка управления с каждой стороны A/B: нет данных.</p><p>Netcup: текущий тариф сохранён по решению владельца; экономия 0 EUR. Цена в инвентаре внесена вручную, источник и дата указаны в карточке B.</p></details>
  </section>;
}
