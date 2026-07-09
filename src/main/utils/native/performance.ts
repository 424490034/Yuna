import { getNative } from '../desktopWindow';

export type CpuUsageResult = {
  usage: number;
  speed: number;
};

export type MemoryUsageResult = {
  total: number;
  available: number;
  used: number;
  load: number;
};

export type NetworkSpeedResult = {
  download: number;
  upload: number;
};

export type DiskUsageResult = {
  name: string;
  load: number;
  read: number;
  write: number;
};

export type GpuUsageResult = {
  name: string;
  memoryTotal: number;
  memoryUsed: number;
};

type NativePerformanceExports = {
  getCpuUsage?: () => CpuUsageResult;
  getMemoryUsage?: () => Record<string, number>;
  getNetworkSpeed?: () => Record<string, number>;
  getDiskUsage?: () => DiskUsageResult[];
  getGpuUsage?: () => GpuUsageResult[];
};

export function getCpuUsage(): CpuUsageResult {
  const web = getNative() as NativePerformanceExports;
  try {
    const res = web.getCpuUsage?.();
    return {
      usage: res?.usage || 0,
      speed: res?.speed || 0,
    };
  } catch {
    return { usage: 0, speed: 0 };
  }
}

export function getMemoryUsage(): MemoryUsageResult {
  const web = getNative() as NativePerformanceExports;
  try {
    const res = web.getMemoryUsage?.() || {};
    return {
      total: res.total || 0,
      available: res.available || 0,
      used: res.used || 0,
      load: res.load || 0,
    };
  } catch {
    return { total: 0, available: 0, used: 0, load: 0 };
  }
}

export function getNetworkSpeed(): NetworkSpeedResult {
  const web = getNative() as NativePerformanceExports;
  try {
    const res = web.getNetworkSpeed?.() || {};
    return {
      download: res.download || 0,
      upload: res.upload || 0,
    };
  } catch {
    return { download: 0, upload: 0 };
  }
}

export function getDiskUsage(): DiskUsageResult[] {
  const web = getNative() as NativePerformanceExports;
  try {
    return web.getDiskUsage?.() || [];
  } catch {
    return [];
  }
}

export function getGpuUsage(): GpuUsageResult[] {
  const web = getNative() as NativePerformanceExports;
  try {
    return web.getGpuUsage?.() || [];
  } catch {
    return [];
  }
}
