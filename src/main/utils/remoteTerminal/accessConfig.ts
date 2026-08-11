import Store, { Options } from 'electron-store';
import { StoreStorageKey } from '../../consts';

/** 外部终端访问配置类型 */
export type RemoteTerminalAccessConfig = {
  /** 是否允许外部终端连接 */
  enabled: boolean;
  /** IP 白名单（空数组 = 放行所有 IP） */
  ipWhitelist: string[];
  /** 配置版本号（变更后旧 WS token 失效） */
  authVersion: number;
};

/** 默认配置：开关关闭，白名单为空（放行所有） */
const DEFAULT_CONFIG: RemoteTerminalAccessConfig = {
  enabled: false,
  ipWhitelist: [],
  authVersion: 1,
};

/** electron-store 实例（对齐 io/index.ts 的 store 模式） */
const store = new Store<Record<StoreStorageKey, unknown>>({
  projectName: 'Yuna',
} as Options<Record<StoreStorageKey, unknown>>);

/** 读取配置（无记录时返回默认并落盘） */
export const getRemoteTerminalAccessConfig = (): RemoteTerminalAccessConfig => {
  const stored = store.get(
    StoreStorageKey.RemoteTerminalAccessStore,
  ) as RemoteTerminalAccessConfig | undefined;
  if (!stored) {
    store.set(StoreStorageKey.RemoteTerminalAccessStore, DEFAULT_CONFIG);
    return { ...DEFAULT_CONFIG };
  }
  return { ...DEFAULT_CONFIG, ...stored };
};

/** 更新配置（authVersion 自增使旧 WS token 失效） */
export const updateRemoteTerminalAccessConfig = (
  patch: Partial<Omit<RemoteTerminalAccessConfig, 'authVersion'>>,
): RemoteTerminalAccessConfig => {
  const current = getRemoteTerminalAccessConfig();
  const next: RemoteTerminalAccessConfig = {
    ...current,
    ...patch,
    authVersion: current.authVersion + 1,
  };
  store.set(StoreStorageKey.RemoteTerminalAccessStore, next);
  return next;
};

/** 是否允许外部终端连接 */
export const isAccessEnabled = (): boolean => getRemoteTerminalAccessConfig().enabled;

/** IP 是否在白名单内（白名单为空 = 放行所有） */
export const isIpAllowed = (ip: string): boolean => {
  const { ipWhitelist } = getRemoteTerminalAccessConfig();
  if (ipWhitelist.length === 0) {
    return true;
  }
  return ipWhitelist.includes(ip);
};
