import { useState } from "react";
import { Download, Globe, Monitor, Smartphone, Tv } from "lucide-react";
import { tvPackages, chromeInstallerUrl, chromeInstallerNote, downloadUrls, sourceUrls, simulatorUrl, platformNames, packageLabels, installNotes, PLATFORMS, CHANNELS, channelNames, channelUrl, type DownloadCatalogs } from "./downloads";
import { date, TIME_ZONE_LABEL } from "./time";

export default function Downloads({ catalogs }: { catalogs: DownloadCatalogs }) {
  const [tvSelection, setTvSelection] = useState({ production: 0, testing: 0 });
  return <section className="panel downloads" aria-label="Скачать клиенты">
    <div className="section-title"><div><h2>Скачать PrettyLisaVPN</h2><p>Текущие опубликованные сборки. Выберите нужный контур; ссылки обновляются автоматически.</p></div></div>
    {CHANNELS.map(channel => {
      const { clients, unavailable } = catalogs[channel];
      return <section className="download-channel" key={channel} aria-label={`Скачать: ${channelNames[channel]}`}>
      <h3>{channelNames[channel]}</h3>
      {unavailable && <p role="status" className="download-help">Список версий этого контура временно недоступен. Повторите обновление.</p>}
    <div className="download-list">{PLATFORMS.map(platform => {
      const tvIndex = tvSelection[channel];
      const client = clients[platform];
      const tv = platform === "android-tv" ? tvPackages[tvIndex] : undefined;
      return <article className="download-client" key={platform}>
        {tv ? <Tv size={23} /> : platform === "chrome" ? <Globe size={23} /> : platform === "android" || platform === "ios" ? <Smartphone size={23} /> : <Monitor size={23} />}
        <div><h4>{platformNames[platform]}{client?.abi && " · ARM64"}{client && <span>{client.version}</span>}</h4><p>{client ? `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format((client.tvSizes?.[tvIndex] ?? client.installer_bytes ?? client.bytes) / 1048576)} МБ · ${date(client.published_at)} ${TIME_ZONE_LABEL}` : "Сборка пока недоступна"}</p><p>{client?.installer_bytes ? chromeInstallerNote : installNotes[platform]}</p></div>
        {client && <div className="download-actions">
          {platform === "chrome" && client.installer_bytes && <a href={channelUrl(channel, chromeInstallerUrl)} download aria-label={`Скачать Chrome Extension EXE — ${channelNames[channel]}`}><Download size={16} />EXE</a>}
          {platform === "ios" && client.has_simulator && <a href={channelUrl(channel, simulatorUrl)} download aria-label={`Скачать iOS Simulator ZIP — ${channelNames[channel]}`}><Download size={16} />Симулятор</a>}
          {tv && <select aria-label={`Архитектура Android TV — ${channelNames[channel]}`} value={tvIndex} onChange={event => setTvSelection({ ...tvSelection, [channel]: Number(event.target.value) })}>
            {tvPackages.map(({ abi, label }, index) => <option key={abi} value={index}>{label}</option>)}
          </select>}
          <a href={channelUrl(channel, tv?.url ?? downloadUrls[platform])} download aria-label={`Скачать ${platformNames[platform]}${tv ? " " + tv.label : ""} ${platform === "ios" ? "для iPhone ZIP" : packageLabels[platform]} — ${channelNames[channel]}`}><Download size={16} />{platform === "ios" ? "iPhone" : packageLabels[platform]}</a>
        </div>}
      </article>;
    })}</div>
    {PLATFORMS.some(platform => clients[platform]?.has_sources) && <p className="download-help">Исходники и лицензии: {PLATFORMS.filter(platform => clients[platform]?.has_sources).map((platform, index) => <span key={platform}>{index > 0 && " · "}<a href={channelUrl(channel, sourceUrls[platform]!)} download>{platformNames[platform]}</a></span>)}</p>}
    </section>;
    })}
  </section>;
}
