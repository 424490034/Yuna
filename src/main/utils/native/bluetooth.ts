import { getNative } from '../desktopWindow';

type BluetoothDeviceKind = 'audio' | 'input' | 'other';

export type BluetoothDeviceBrief = {
  id: string;
  name: string;
  address: string;
  isPaired: boolean;
  isConnected: boolean;
  kind?: BluetoothDeviceKind;
};

export type BluetoothScanResult = {
  paired: BluetoothDeviceBrief[];
  newDevices: BluetoothDeviceBrief[];
};

export type BluetoothConnectResult = {
  ok: boolean;
  paired: boolean;
  isConnected: boolean;
  status: string;
};

export type BluetoothDisconnectResult = {
  ok: boolean;
  status: string;
};

export type BluetoothWatcherEventType = 'added' | 'updated' | 'removed';
export type BluetoothWatcherEvent = {
  type: BluetoothWatcherEventType;
  device: BluetoothDeviceBrief;
};

type NativeBluetoothExports = {
  bluetoothScan?: () => unknown;
  bluetoothConnect?: (id: string) => unknown;
  bluetoothDisconnect?: (id: string) => unknown;
  bluetoothDeviceInfo?: (id: string) => unknown;
  bluetoothConnected?: () => unknown;
  bluetoothWatcherStart?: (cb: (evt: unknown) => unknown) => unknown;
  bluetoothWatcherStop?: (id: number) => unknown;
  bluetoothEnabled?: () => unknown;
  bluetoothSetEnabled?: (enable: boolean) => unknown;
};

function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean';
}

function isString(v: unknown): v is string {
  return typeof v === 'string';
}

function toStringSafe(v: unknown): string {
  return isString(v) ? v : '';
}

function toBoolSafe(v: unknown): boolean {
  return isBool(v) ? v : false;
}

function normalizeDevice(obj: unknown): BluetoothDeviceBrief {
  const o = (obj as Record<string, unknown>) || {};
  const device: BluetoothDeviceBrief = {
    id: toStringSafe(o.id),
    name: toStringSafe(o.name),
    address: toStringSafe(o.address),
    isPaired: toBoolSafe(o.isPaired),
    isConnected: toBoolSafe(o.isConnected),
  };
  const kindVal = o.kind;
  if (kindVal === 'audio' || kindVal === 'input' || kindVal === 'other') {
    device.kind = kindVal;
  }
  return device;
}

export function bluetoothScan(): BluetoothScanResult {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothScan?.();
    const obj = (res as Record<string, unknown>) || {};
    const pairedRaw = Array.isArray(obj.paired)
      ? (obj.paired as unknown[])
      : [];
    const newRaw = Array.isArray(obj.newDevices)
      ? (obj.newDevices as unknown[])
      : [];
    return {
      paired: pairedRaw.map(normalizeDevice),
      newDevices: newRaw.map(normalizeDevice),
    };
  } catch {
    return { paired: [], newDevices: [] };
  }
}

export function bluetoothConnect(id: string): BluetoothConnectResult {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothConnect?.(id);
    const o = (res as Record<string, unknown>) || {};
    return {
      ok: toBoolSafe(o.ok),
      paired: toBoolSafe(o.paired),
      isConnected: toBoolSafe(o.isConnected),
      status: toStringSafe(o.status),
    };
  } catch {
    return { ok: false, paired: false, isConnected: false, status: 'error' };
  }
}

export function bluetoothDisconnect(id: string): BluetoothDisconnectResult {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothDisconnect?.(id);
    const o = (res as Record<string, unknown>) || {};
    return {
      ok: toBoolSafe(o.ok),
      status: toStringSafe(o.status),
    };
  } catch {
    return { ok: false, status: 'error' };
  }
}

export function bluetoothDeviceInfo(id: string): BluetoothDeviceBrief {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothDeviceInfo?.(id);
    return normalizeDevice(res);
  } catch {
    return {
      id: '',
      name: '',
      address: '',
      isPaired: false,
      isConnected: false,
    };
  }
}

export function bluetoothConnected(): BluetoothDeviceBrief[] {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothConnected?.();
    const raw = Array.isArray(res) ? (res as unknown[]) : [];
    return raw.map(normalizeDevice);
  } catch {
    return [];
  }
}

function normalizeWatcherEvent(obj: unknown): BluetoothWatcherEvent {
  const o = (obj as Record<string, unknown>) || {};
  const t = o.type;
  const typeRaw = typeof t === 'string' ? t : '';
  const type: BluetoothWatcherEventType =
    typeRaw === 'added' || typeRaw === 'updated' || typeRaw === 'removed'
      ? typeRaw
      : 'added';
  const device = normalizeDevice(o.device);
  return { type, device };
}

export function bluetoothWatcherStart(
  onEvent: (evt: BluetoothWatcherEvent) => void,
): number {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothWatcherStart?.((e: unknown) => {
      const evt = normalizeWatcherEvent(e);
      onEvent(evt);
    });
    return typeof res === 'number' ? res : 0;
  } catch {
    return 0;
  }
}

export function bluetoothWatcherStop(id: number): boolean {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothWatcherStop?.(id);
    return res === true;
  } catch {
    return false;
  }
}

export function bluetoothEnabled(): boolean {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothEnabled?.();
    return res === true;
  } catch {
    return false;
  }
}

export function bluetoothSetEnabled(enable: boolean): boolean {
  const web = getNative() as NativeBluetoothExports;
  try {
    const res = web.bluetoothSetEnabled?.(enable);
    return res === true;
  } catch {
    return false;
  }
}

export default {
  bluetoothScan,
  bluetoothConnect,
  bluetoothDisconnect,
  bluetoothDeviceInfo,
  bluetoothConnected,
  bluetoothWatcherStart,
  bluetoothWatcherStop,
  bluetoothEnabled,
  bluetoothSetEnabled,
};
