// info cuaAccess Remote 反射测试夹具：构造覆盖 15 个官方方法的服务桩与调用记录。
/** 调用记录集合 */
export interface CuaAccessStubCalls {
  /** setSystemInputBlocked 入参记录 */
  setSystemInputBlocked: unknown[][];
  /** enablePersistentPtc 入参记录 */
  enablePersistentPtc: unknown[][];
  /** applications 入参记录 */
  applications: unknown[][];
  /** sessionAppIcon 入参记录 */
  sessionAppIcon: unknown[][];
  /** sessionApps 入参记录 */
  sessionApps: unknown[][];
}

/** cuaAccess 服务桩 */
export interface CuaAccessStubService {
  /** 查询系统输入拦截配置 */
  systemInputConfiguration: () => { blocked: boolean };
  /** 设置系统输入拦截 */
  setSystemInputBlocked: (blocked: boolean) => unknown;
  /** 预览是否可用 */
  previewAvailable: () => boolean;
  /** 动画是否可用 */
  animationsAvailable: () => boolean;
  /** PTC 配置 */
  ptcConfiguration: () => { persistent: boolean; writable: boolean };
  /** 持久 PTC 开关 */
  enablePersistentPtc: () => unknown;
  /** 应用清单 */
  applications: () => unknown;
  /** 系统状态 */
  systemStatus: () => { platform: string; captureAvailable: boolean };
  /** 应用图标 */
  applicationIcons: (ids: string[]) => unknown;
  /** 请求权限 */
  requestPermission: (permission: string, locale: string) => unknown;
  /** 打开系统设置 */
  openSettings: (permission: string, locale: string) => unknown;
  /** 撤销授权 */
  revoke: (id: string) => unknown;
  /** 会话应用图标 */
  sessionAppIcon: (sessionId: string, bundleId: string) => unknown;
  /** 会话应用快照流 */
  sessionApps: (sessionId: string, signal?: AbortSignal) => AsyncGenerator<unknown, void, unknown>;
  /** 重试审批 */
  retryApproval: (id: string) => unknown;
}

/** 测试夹具 */
export interface CuaAccessStub {
  /** 服务桩实例 */
  service: CuaAccessStubService;
  /** 方法调用记录 */
  calls: CuaAccessStubCalls;
}

/** 创建 cuaAccess 服务桩（带 15 个方法） */
export function createCuaAccessStub(): CuaAccessStub {
  // 方法调用记录
  const calls: CuaAccessStubCalls = {
    setSystemInputBlocked: [],
    enablePersistentPtc: [],
    applications: [],
    sessionAppIcon: [],
    sessionApps: [],
  };
  // 系统输入拦截状态
  let blocked = true;
  // 15 个方法实现
  const service: CuaAccessStubService = {
    systemInputConfiguration: () => ({ blocked }),
    setSystemInputBlocked: (next) => {
      calls.setSystemInputBlocked.push([next]);
      blocked = next;
      return { blocked };
    },
    previewAvailable: () => true,
    animationsAvailable: () => true,
    ptcConfiguration: () => ({ persistent: true, writable: true }),
    enablePersistentPtc: () => {
      calls.enablePersistentPtc.push([]);
      return undefined;
    },
    applications: () => {
      calls.applications.push([]);
      return [{ bundleId: 'com.example.code' }];
    },
    systemStatus: () => ({ platform: 'windows', captureAvailable: true }),
    applicationIcons: (ids) => Object.fromEntries(ids.map((id) => [id, 'data:image/png;base64,AA=='])),
    requestPermission: () => ({ granted: true }),
    openSettings: () => undefined,
    revoke: () => undefined,
    sessionAppIcon: (sessionId, bundleId) => {
      calls.sessionAppIcon.push([sessionId, bundleId]);
      return 'data:image/png;base64,AA==';
    },
    sessionApps: async function* (sessionId) {
      calls.sessionApps.push([sessionId]);
      yield { sessionId, apps: [] };
    },
    retryApproval: () => ({ retried: true }),
  };
  return { service, calls };
}
