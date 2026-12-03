// Same server method identifiers as Android/Windows. A '+' uses a relay.
export const engines = {
  wireguard: "WIREGUARD",
  amneziawg: "AMNEZIA",
  vless_reality: "VLESS_REALITY",
  vless: "VLESS_TLS",
  vmess: "VMESS_TLS",
  shadowsocks2022: "SHADOWSOCKS_2022",
  hysteria: "HYSTERIA1_TLS",
  hysteria2: "HYSTERIA2_TLS",
  hysteria2_salamander: "HYSTERIA2_SALAMANDER",
  sstp: "SSTP",
  softether: "SOFTETHER",
} as const;
export type NativeMethod =
  keyof typeof engines | `${keyof typeof engines}_relay`;
export type Method = "https_proxy" | NativeMethod;
const names = [
  "WireGuard",
  "AmneziaWG",
  "VLESS Reality",
  "VLESS TLS",
  "VMess TLS",
  "Shadowsocks 2022",
  "Hysteria",
  "Hysteria 2",
  "Hysteria 2 Salamander",
  "SSTP",
  "SoftEther",
];
export const methods: { id: Method; name: string }[] = [
  { id: "https_proxy", name: "HTTPS proxy" },
  ...Object.keys(engines).flatMap((key, index) => [
    { id: key as Method, name: names[index] },
    { id: `${key}_relay` as Method, name: names[index] + "+" },
  ]),
];
export function isMethod(value: unknown): value is Method {
  return methods.some(({ id }) => id === value);
}
export const allMethods = methods.map(({ id }) => id);
export function parseMethods(value: unknown): Method[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > allMethods.length ||
    !value.every(isMethod)
  )
    throw Error("INVALID_REQUEST");
  return [...new Set(value)];
}
export function candidateMethods(
  selected: Method[],
  native: boolean,
  last?: Method,
): Method[] {
  // Keep each direct transport beside its relay variant. Only proven success
  // overrides this order; a selected/attempted method is not proof.
  const order = [
    ...(last ? [last] : []),
    ...allMethods.filter((id) => id !== "https_proxy"),
    "https_proxy" as Method,
  ];
  return [...new Set(order)].filter(
    (id) => selected.includes(id) && (native || id === "https_proxy"),
  );
}
