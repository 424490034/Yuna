import { getNative } from '../desktopWindow';

export type WlanBand = '2.4GHz' | '5GHz' | '6GHz';

export type WlanNetwork = {
  ssid: string;
  signalQuality: number;
  securityEnabled: boolean;
  isConnected: boolean;
  hasProfile: boolean;
  autoConnect: boolean;
  hasSavedPassword: boolean;
  profileName?: string;
  savedPassword?: string;
  bssid?: string;
  interfaceDescription?: string;
  bssType?: 'infrastructure' | 'independent' | 'any';
  centerFrequencyMHz?: number;
  channel?: number;
  rssiDbm?: number;
  band?: WlanBand;
};

export type WlanScanResult = {
  networks: WlanNetwork[];
};

export type WlanScanMode = 'raw' | 'aggregate';

export type WlanConnectOptions = {
  ssid: string;
  password?: string;
  autoConnect?: boolean;
};

export type WlanConnectResult = {
  ok: boolean;
  isConnected: boolean;
  status: string;
};

export type WlanDisconnectResult = {
  ok: boolean;
  status: string;
};

type NativeWlanExports = {
  wlanScan?: () => unknown;
  wlanScanStream?: (
    cb: (n: WlanNetwork) => unknown,
    mode?: WlanScanMode,
  ) => unknown;
  wlanConnect?: (opts: WlanConnectOptions) => unknown;
  wlanDisconnect?: () => unknown;
  wlanNetworkInfo?: (opts: { ssid: string }) => unknown;
  wlanSetScanConfig?: (opts: WlanScanConfig) => unknown;
  wlanConnected?: () => unknown;
  wlanWatcherStart?: (
    cb: (evt: { type: WlanWatcherEventType; network: WlanNetwork }) => unknown,
    opts?: { intervalMs?: number },
  ) => unknown;
  wlanWatcherStop?: (id: number) => unknown;
  wlanEnabled?: () => unknown;
  wlanSetEnabled?: (enable: boolean) => unknown;
};

function isString(v: unknown): v is string {
  return typeof v === 'string';
}

function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean';
}

function isNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function toStringSafe(v: unknown): string {
  return isString(v) ? v : '';
}

function toBoolSafe(v: unknown): boolean {
  return isBool(v) ? v : false;
}

function toNumberSafe(v: unknown): number {
  return isNumber(v) ? v : 0;
}

function normalizeNetwork(obj: unknown): WlanNetwork {
  const o = (obj as Record<string, unknown>) || {};
  const net: WlanNetwork = {
    ssid: toStringSafe(o.ssid),
    signalQuality: toNumberSafe(o.signalQuality),
    securityEnabled: toBoolSafe(o.securityEnabled),
    isConnected: toBoolSafe(o.isConnected),
    hasProfile: toBoolSafe(o.hasProfile),
    autoConnect: toBoolSafe(o.autoConnect),
    hasSavedPassword: toBoolSafe(o.hasSavedPassword),
  };
  const profileName = toStringSafe(o.profileName);
  if (profileName) net.profileName = profileName;
  const savedPassword = toStringSafe(o.savedPassword);
  if (savedPassword) net.savedPassword = savedPassword;
  const bssid = toStringSafe(o.bssid);
  if (bssid) net.bssid = bssid;
  const iface = toStringSafe(o.interfaceDescription);
  if (iface) net.interfaceDescription = iface;
  const bssTypeStr = toStringSafe(o.bssType);
  if (
    bssTypeStr === 'infrastructure' ||
    bssTypeStr === 'independent' ||
    bssTypeStr === 'any'
  ) {
    net.bssType = bssTypeStr;
  }
  const freqMHz = toNumberSafe(o.centerFrequencyMHz);
  if (freqMHz > 0) net.centerFrequencyMHz = freqMHz;
  const channel = toNumberSafe(o.channel);
  if (channel > 0) net.channel = channel;
  if (typeof o.rssiDbm === 'number' && Number.isFinite(o.rssiDbm)) {
    net.rssiDbm = o.rssiDbm as number;
  }
  const bandStr = toStringSafe(o.band);
  if (bandStr === '2.4GHz' || bandStr === '5GHz' || bandStr === '6GHz') {
    net.band = bandStr as WlanBand;
  }
  return net;
}

export function wlanScan(mode: WlanScanMode = 'aggregate'): WlanScanResult {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanScan?.();
    const obj = (res as Record<string, unknown>) || {};
    const raw = Array.isArray(obj.networks) ? (obj.networks as unknown[]) : [];
    const normalized = raw.map(normalizeNetwork);
    if (mode === 'raw') {
      return { networks: normalized };
    }
    const aggregated = aggregateBySsid(normalized);
    return { networks: aggregated };
  } catch {
    return { networks: [] };
  }
}

// Stream scan: call callback per discovered network; returns count
export function wlanScanStream(
  onFound: (net: WlanNetwork) => void,
  mode: WlanScanMode = 'aggregate',
): number {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanScanStream?.(onFound, mode);
    return typeof res === 'number' ? res : 0;
  } catch {
    return 0;
  }
}

export function wlanConnect(options: WlanConnectOptions): WlanConnectResult {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanConnect?.(options);
    const o = (res as Record<string, unknown>) || {};
    return {
      ok: toBoolSafe(o.ok),
      isConnected: toBoolSafe(o.isConnected),
      status: toStringSafe(o.status),
    };
  } catch {
    return { ok: false, isConnected: false, status: 'error' };
  }
}

export function wlanDisconnect(): WlanDisconnectResult {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanDisconnect?.();
    const o = (res as Record<string, unknown>) || {};
    return {
      ok: toBoolSafe(o.ok),
      status: toStringSafe(o.status),
    };
  } catch {
    return { ok: false, status: 'error' };
  }
}

export function wlanNetworkInfo(ssid: string): WlanNetwork {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanNetworkInfo?.({ ssid });
    return normalizeNetwork(res);
  } catch {
    return {
      ssid: '',
      signalQuality: 0,
      securityEnabled: false,
      isConnected: false,
      hasProfile: false,
      autoConnect: false,
      hasSavedPassword: false,
    };
  }
}

export function wlanSetScanConfig(cfg: WlanScanConfig): boolean {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanSetScanConfig?.(cfg);
    return res === true;
  } catch {
    return false;
  }
}

export function wlanConnected(): WlanNetwork[] {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanConnected?.();
    const raw = Array.isArray(res) ? (res as unknown[]) : [];
    const normalized = raw.map(normalizeNetwork);
    return aggregateBySsid(normalized);
  } catch {
    return [];
  }
}

export type WlanWatcherEventType = 'added' | 'updated' | 'removed';
export type WlanWatcherEvent = {
  type: WlanWatcherEventType;
  network: WlanNetwork;
};

function normalizeWatcherEvent(raw: unknown): WlanWatcherEvent {
  const o = (raw as Record<string, unknown>) || {};
  const tRaw = toStringSafe(o.type);
  const type: WlanWatcherEventType =
    tRaw === 'added' || tRaw === 'updated' || tRaw === 'removed'
      ? (tRaw as WlanWatcherEventType)
      : 'updated';
  const net = normalizeNetwork(o.network);
  return { type, network: net };
}

export function wlanWatcherStart(
  onEvent: (evt: WlanWatcherEvent) => void,
  opts?: { intervalMs?: number },
): number {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanWatcherStart?.((evt: unknown) => {
      try {
        onEvent(normalizeWatcherEvent(evt));
      } catch {
        // ignore
      }
    }, opts);
    return typeof res === 'number' ? res : 0;
  } catch {
    return 0;
  }
}

export function wlanWatcherStop(id: number): boolean {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanWatcherStop?.(id);
    return res === true;
  } catch {
    return false;
  }
}

export function wlanEnabled(): boolean {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanEnabled?.();
    return res === true;
  } catch {
    return false;
  }
}

export function wlanSetEnabled(enable: boolean): boolean {
  const web = getNative() as NativeWlanExports;
  try {
    const res = web.wlanSetEnabled?.(enable);
    return res === true;
  } catch {
    return false;
  }
}

export default {
  wlanScan,
  wlanScanStream,
  wlanConnect,
  wlanDisconnect,
  wlanNetworkInfo,
  wlanConnected,
  wlanSetScanConfig,
  wlanWatcherStart,
  wlanWatcherStop,
  wlanEnabled,
  wlanSetEnabled,
};

// Group networks by SSID and pick connected or best signal as representative
function aggregateBySsid(list: WlanNetwork[]): WlanNetwork[] {
  const groups = new Map<string, WlanNetwork[]>();
  for (const n of list) {
    const key = n.ssid || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(n);
  }
  const out: WlanNetwork[] = [];
  for (const [ssid, arr] of groups.entries()) {
    if (!ssid) continue;
    const connected = arr.filter((n) => n.isConnected);
    const pickFrom = connected.length > 0 ? connected : arr;
    const chosen = [...pickFrom].sort(
      (a, b) => b.signalQuality - a.signalQuality,
    )[0];
    const anyHasProfile = arr.some((n) => n.hasProfile);
    const anyHasSavedPassword = arr.some((n) => n.hasSavedPassword);
    const merged: WlanNetwork = {
      ssid,
      signalQuality: chosen.signalQuality,
      securityEnabled: chosen.securityEnabled,
      isConnected: arr.some((n) => n.isConnected),
      hasProfile: anyHasProfile,
      autoConnect: chosen.autoConnect,
      hasSavedPassword: anyHasSavedPassword,
      bssid: chosen.bssid,
      profileName:
        chosen.profileName || arr.find((n) => !!n.profileName)?.profileName,
      savedPassword:
        chosen.savedPassword ||
        arr.find((n) => !!n.savedPassword)?.savedPassword,
      interfaceDescription: chosen.interfaceDescription,
      bssType: chosen.bssType,
      centerFrequencyMHz: chosen.centerFrequencyMHz,
      channel: chosen.channel,
      rssiDbm: typeof chosen.rssiDbm === 'number' ? chosen.rssiDbm : undefined,
      band:
        (chosen.band as WlanBand | undefined) ||
        (arr.find((n) => !!n.band)?.band as WlanBand | undefined),
    };
    out.push(merged);
  }
  return out;
}
export type WlanScanConfig = {
  activeScan?: boolean;
  attempts?: number;
  delayMs?: number;
  warmupDelayMs?: number;
  enableBackground?: boolean;
};
