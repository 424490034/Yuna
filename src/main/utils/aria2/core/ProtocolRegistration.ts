import { app } from 'electron';
import is from 'electron-is';

/** 支持注册的协议 */
export type ProtocolScheme = 'yuna' | 'magnet' | 'mo' | 'motrix';

/** 全部协议 */
export const PROTOCOL_SCHEMES: readonly ProtocolScheme[] = [
  'yuna',
  'magnet',
  'mo',
  'motrix',
];

/** 修复注册时默认覆盖的协议 */
export const REPAIR_PROTOCOL_SCHEMES: readonly ProtocolScheme[] = [
  'yuna',
  'magnet',
];

/** 协议注册适配器 */
export interface ProtocolRegistrationAdapter {
  /** 查询是否已注册 */
  isRegistered: (scheme: ProtocolScheme) => boolean;
  /** 注册或取消注册 */
  setRegistered: (scheme: ProtocolScheme, enabled: boolean) => boolean;
}

/** 协议注册操作结果 */
export interface ProtocolActionResult {
  /** 是否全部成功 */
  ok: boolean;
  /** 已处理协议 */
  applied: ProtocolScheme[];
  /** 失败协议 */
  failed: ProtocolScheme[];
  /** 失败原因 */
  reason?: string;
}

/** 判断当前运行环境是否允许修改协议注册 */
const supportsProtocolRegistration = (): boolean => {
  try {
    if (is.dev()) {
      return false;
    }
    const mas = (is as unknown as { mas?: () => boolean }).mas;
    return typeof mas === 'function' ? !mas() : true;
  } catch {
    return false;
  }
};

/** 创建基于 Electron 的协议注册适配器 */
export const createElectronProtocolAdapter =
  (): ProtocolRegistrationAdapter | null => {
    if (!supportsProtocolRegistration()) {
      return null;
    }
    if (
      typeof app.isDefaultProtocolClient !== 'function' ||
      typeof app.setAsDefaultProtocolClient !== 'function' ||
      typeof app.removeAsDefaultProtocolClient !== 'function'
    ) {
      return null;
    }
    return {
      isRegistered: (scheme) => app.isDefaultProtocolClient(scheme),
      setRegistered: (scheme, enabled) => {
        if (enabled) {
          if (!app.isDefaultProtocolClient(scheme)) {
            app.setAsDefaultProtocolClient(scheme);
          }
          return true;
        }
        app.removeAsDefaultProtocolClient(scheme);
        return true;
      },
    };
  };

/**
 * 批量注册或取消协议
 * @param options 协议、目标状态与适配器
 * @returns 操作结果
 */
export const applyProtocolRegistration = (options: {
  schemes: readonly ProtocolScheme[];
  enabled: boolean;
  adapter: ProtocolRegistrationAdapter | null;
}): ProtocolActionResult => {
  const { schemes, enabled, adapter } = options;
  if (!adapter) {
    return {
      ok: false,
      applied: [],
      failed: [...schemes],
      reason: '当前运行环境不支持修改协议注册',
    };
  }
  const applied: ProtocolScheme[] = [];
  const failed: ProtocolScheme[] = [];
  schemes.forEach((scheme) => {
    try {
      if (adapter.setRegistered(scheme, enabled)) {
        applied.push(scheme);
      } else {
        failed.push(scheme);
      }
    } catch {
      failed.push(scheme);
    }
  });
  return { ok: failed.length === 0, applied, failed };
};

/**
 * 读取协议注册状态
 * @param schemes 待查询协议
 * @param adapter 注册适配器
 * @returns 各协议注册状态
 */
export const readProtocolRegistration = (
  schemes: readonly ProtocolScheme[] = PROTOCOL_SCHEMES,
  adapter: ProtocolRegistrationAdapter | null = createElectronProtocolAdapter(),
): Record<ProtocolScheme, boolean | null> => {
  const state: Record<ProtocolScheme, boolean | null> = {
    yuna: null,
    magnet: null,
    mo: null,
    motrix: null,
  };
  if (!adapter) {
    return state;
  }
  schemes.forEach((scheme) => {
    try {
      state[scheme] = adapter.isRegistered(scheme);
    } catch {
      state[scheme] = null;
    }
  });
  return state;
};
