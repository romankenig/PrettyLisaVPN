export type Measure = "connections" | "registrations";
type Counts = Record<string, number>;
export type CountryHistory = { plan: string; points: ({ date: string } & Record<Measure, Counts>)[] };

export function validateCountries(history: CountryHistory, plan: string, today?: string) {
  if (!history || history.plan !== plan || !Array.isArray(history.points) ||
      !history.points.length || history.points.length > 63 || history.points.at(-1)?.date !== today)
    throw Error("Invalid country period");
  let previous: number | undefined;
  for (const point of history.points) {
    const time = Date.parse(point.date);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== point.date ||
        (previous !== undefined && time !== previous + 86400000)) throw Error("Invalid country day");
    previous = time;
    for (const counts of [point.connections, point.registrations]) {
      if (!counts || typeof counts !== "object" || Array.isArray(counts) ||
          Object.entries(counts).some(([code,n]) => !/^(?:[A-Z]{2}|LEGACY)$/.test(code) ||
            !Number.isSafeInteger(n) || n <= 0)) throw Error("Invalid country count");
    }
  }
}

export function countrySeries(days: Counts[], selected = "") {
  const sums: Counts = {};
  const totals = days.map(day => {
    for (const [code,n] of Object.entries(day)) sums[code] = (sums[code] ?? 0) + n;
    return Object.values(day).reduce((a,b) => a+b, 0);
  });
  const countries = Object.keys(sums).filter(c => c !== "ZZ" && c !== "LEGACY")
    .sort((a,b) => sums[b]-sums[a] || a.localeCompare(b));
  const top = selected && countries.includes(selected) ? [selected] : countries.slice(0,6);
  const rest = countries.slice().filter(c => !top.includes(c));
  const keys = [...top, ...(rest.length ? ["OTHER"] : []), ...["ZZ","LEGACY"].filter(c => sums[c])];
  const series = keys.map(code => ({
    code, values: days.map(day => code === "OTHER" ? rest.reduce((n,c) => n+(day[c] ?? 0),0) : day[code] ?? 0)
  }));
  return { countries, series, totals };
}
