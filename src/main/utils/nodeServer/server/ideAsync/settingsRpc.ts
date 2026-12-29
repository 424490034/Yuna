import Store from 'electron-store';
import path from 'node:path';
import { app } from 'electron';
import { StoreStorageKey } from '../../../../consts';
import type { LogicFuncProps } from '../../router';
import { broadcastYunaUiSettings } from '../../../routerWin/ide/yunaAppWindow';
import { broadcastSettingsDomainsChanged } from './settingsChangeBroadcast';
import { notifyPanelThemeChanged } from '../../../aiRuntime/ide/browser/panelThemeBus';
import { invalidateJsonFileCache, readJsonFileWithMtimeCache } from './settingsDiskCache';
import { runYunaProviderMigrationOnce } from '../../../aiRuntime/ide/chat/yunaProviderMigration';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { triggerIdeProviderProjectionRefresh } from '../../../aiRuntime/ide/plugins/cordis/cordisProjectionTrigger';
import {
  normalizeModelPromptSettingsFields,
  notifyModelPromptSettingsChanged,
} from '../../../aiRuntime/ide/prompts/modelPromptSettings';
import { stripLeakedMockModels } from './settingsSnapshotSanitize';
import { readIdeWorkspaceIdentity } from './workspaceSnapshot';
import { readIdeIdentityForWindow, readIdeRootForWindow } from './workspaceWindowRoots';
import { persistScopedSettingsPatch } from '../../../aiRuntime/ide/settings/settingsScopedSaveCore';
import { encryptBlobBrokerSelfHostedTokenInSettings } from '../../../aiRuntime/ide/chat/blobBroker/secretStorage';
import {
  decodeDiscussionVoiceKeysInSettingsRoot,
  encryptDiscussionVoiceKeysInSettings,
} from '../ai/discussion/discussionVoiceSecrets';
import { normalizeWaitWindowMs } from '../../../../../shared/ide/waitWindowSetting';
import { normalizeAgentPresetSettings } from '../../../../../shared/ide/agentPresetSettings';
import { normalizeIdeAuxiliaryModelPolicy } from '../../../../../shared/ide/auxiliaryModelPolicy';
import { normalizeMcpStartupTimeoutSettings } from '../../../aiRuntime/mcp/mcpStartupSettings';
import { readScopedSettingsLayers } from '../../../aiRuntime/ide/settings/settingsScopedBackend';
import { registerCoreSettings } from '../../../aiRuntime/ide/settings/defaultSettingsCatalogCore';
import {
  flattenSettingsSnapshot,
  resolveSettingsProvenance,
  type SettingsProvenanceEntry,
  type SettingsProvenanceEnv,
} from '../../../aiRuntime/ide/settings/settingsProvenanceCore';
import {
  allSettings,
  lookupSetting,
  type SettingType,
  type SettingUiMetadata,
} from '../../../aiRuntime/ide/settings/settingsRegistryCore';
// info prompt 相关设置写入前校验（contextFiles.extra / workspace.additionalDirectories）
import { validatePromptSettingsPatch } from '../../../aiRuntime/prompt/promptSettingsCatalog';
import {
  normalizeSettingEnv,
  readSettingEnvValue,
  settingEnvYieldsToConfigured,
} from '../../../aiRuntime/ide/settings/settingsValueGuardCore';
import type { SettingsFileLayers } from '../../../aiRuntime/ide/settings/settingsScopeTypes';
import {
  AUTO_UPDATE_SETTINGS_VERSION,
  parseAutoUpdateSettings,
  resetLegacyAutoUpdateEnabled,
} from '../../../openclaw/updater/autoUpdateSettingsCore';

/** 将未知值收窄为字符串（非法回退空串） */
const asWinId = (value: unknown): string => (typeof value === 'string' ? value : '');

/** 设置写入后重新发现工作区 MCP 配置（失败不阻断保存主流程） */
const triggerWorkspaceMcpDiscovery = (winId: string): void => {
  void import('../../../aiRuntime/mcp/workspaceMcpWarmup')
    .then(({ prewarmWorkspaceMcpServers }) =>
      prewarmWorkspaceMcpServers(readIdeRootForWindow(winId)),
    )
    .catch(() => {
      // info 发现失败保持静默
    });
};

export type IdeSettingsRpcReq = {
  /** get=读取设置快照 / set=写入设置快照 / provenance=只读来源解析 */
  action?: 'get' | 'set' | 'provenance';
  /** set 动作的设置快照（全量覆盖） */
  settings?: Record<string, unknown>;
  /** set 动作写入层级：global=全局（缺省）/ workspace=当前工作区覆盖层 */
  scope?: 'global' | 'workspace';
  /** workspace 层写入路径作用域时的命中路径（为空则写项目层） */
  paths?: string[];
  /** provenance 动作待解析的点分设置键（省略时返回全部已注册设置项） */
  keys?: string[];
  /** provenance 动作解析工作目录（缺省取当前窗口工作区根目录） */
  cwd?: string;
};

/** 来源条目附加元数据：注册表声明的环境变量名与默认值 */
export type IdeSettingsProvenanceEntry = SettingsProvenanceEntry & {
  /** 设置项声明的环境变量名（缺省表示未声明） */
  envName?: string;
  /** 设置项默认值（缺省表示注册表未提供） */
  defaultValue?: unknown;
};

/** 注册项元数据（catalog 动作返回；ui 供渲染层通用设置面板） */
export interface IdeSettingsCatalogEntry {
  /** 点分设置 id */
  id: string;
  /** 设置类型 */
  type: SettingType;
  /** 默认值 */
  default: unknown;
  /** enum 允许值 */
  enumValues: readonly string[];
  /** 数组跨层合并语义 */
  merge: 'append' | 'replace';
  /** 凭证标记 */
  credential: boolean;
  /** UI 元数据（仅带元数据的项出现） */
  ui?: SettingUiMetadata;
}

export type IdeSettingsRpcResp = {
  ok: boolean;
  /** get 动作返回已持久化的设置快照（未保存过时为 null，由渲染层合并默认值） */
  settings?: Record<string, unknown> | null;
  /** get 动作返回各设置域的版本快照（域变更即递增，供消费方按域感知陈旧） */
  versions?: Record<string, number>;
  /** get 动作返回全量写入版本号（任意域变更即递增） */
  version?: number;
  /** set 动作返回本次写入后规范化生效的默认模型（空串表示无可用默认模型，避免调用方误判） */
  defaultModel?: string;
  /** provenance 动作返回：点分键 → 生效值、来源层与注册表元数据（凭证值已脱敏为 null） */
  provenance?: Record<string, IdeSettingsProvenanceEntry>;
  /** provenance 动作返回来源非 default 的设置项数量 */
  modifiedCount?: number;
  /** catalog 动作返回注册项元数据 */
  entries?: IdeSettingsCatalogEntry[];
  error?: string;
};

type Props = LogicFuncProps<IdeSettingsRpcReq, IdeSettingsRpcResp>;

/** IDE Yuna 设置持久化（独立终端/浏览器窗口 宿主共享同一份）；
 * 进程级单例：跨 chunk 各模块副本经 globalThis 共享同一 electron-store 实例，
 * 写入即时对审批门/token 刷新等读取方可见（修复跨实例内存缓存隔离） */
export const settingsStore = getIdeYunaSettingsStore();

// info 工作区覆盖层 store 的 globalThis 挂载键（跨 chunk 共享同一实例，避免内存缓存隔离）
const IDE_YUNA_SETTINGS_WORKSPACE_GLOBAL_KEY = '__yuna_ide_yuna_settings_workspace_store__';

// info globalThis 容器形状（避免宽松索引访问）
interface IdeWorkspaceSettingsGlobalContainer {
  [IDE_YUNA_SETTINGS_WORKSPACE_GLOBAL_KEY]?: Store<Record<string, unknown>>;
}

/** 获取工作区覆盖层 electron-store 进程级单例（首次调用创建并挂载 globalThis） */
function getIdeYunaSettingsWorkspaceStore(): Store<Record<string, unknown>> {
  const container = globalThis as unknown as IdeWorkspaceSettingsGlobalContainer;
  if (!container[IDE_YUNA_SETTINGS_WORKSPACE_GLOBAL_KEY]) {
    container[IDE_YUNA_SETTINGS_WORKSPACE_GLOBAL_KEY] = new Store<Record<string, unknown>>({
      name: 'ide-yuna-settings-workspace',
    });
  }
  return container[IDE_YUNA_SETTINGS_WORKSPACE_GLOBAL_KEY];
}

/**
 * IDE Yuna 工作区级设置覆盖层持久化（进程级单例，跨 chunk 共享一份内存缓存）。
 * 值形状：{ [identityKey: string]: Record<string, unknown> }——按工作区身份键存补丁，
 * 读取时与全局设置浅合并（工作区覆盖优先），name 级自定义不落全局 store。
 */
export const settingsWorkspaceStore = getIdeYunaSettingsWorkspaceStore();

// info 各设置域版本号（set 命中即递增，get 快照随响应返回）
const settingsDomainVersions = new Map<string, number>();

// info 全量写入版本号（任意域变更即递增）
let settingsWriteVersion = 0;

// info get 快照缓存条目（底层快照实例或窗口身份变化即失效）
interface SettingsGetCacheEntry {
  // info 全局设置快照实例引用
  storeRef: unknown;
  // info 工作区覆盖层快照实例引用
  workspaceRef: unknown;
  // info 调用窗口 id（工作区身份解析输入）
  winId: string;
  // info 归一化后的设置快照
  settings: Record<string, unknown> | null;
}

// info 已归一化的 get 快照缓存（避免每次 get 重跑迁移与整域遍历）
let cachedSettingsGet: SettingsGetCacheEntry | null = null;

// info 进行中的 get 任务（同签名并发单飞）
interface SettingsGetInFlight {
  // info 全局设置快照实例引用
  storeRef: unknown;
  // info 工作区覆盖层快照实例引用
  workspaceRef: unknown;
  // info 调用窗口 id
  winId: string;
  // info 共享的归一化任务
  promise: Promise<Record<string, unknown> | null>;
}

// info 当前进行中的 get 任务（同签名并发复用同一 Promise）
let settingsGetInFlight: SettingsGetInFlight | null = null;

/** 任意设置写入（含其他模块直写共享单例）后失效磁盘读取缓存与 get 内存快照缓存 */
function invalidateSettingsCachesOnStoreChange(): void {
  invalidateJsonFileCache();
  cachedSettingsGet = null;
}

// info 订阅共享单例变更：同毫秒同尺寸落盘或同引用就地改写也能可靠失效
settingsStore.onDidAnyChange(invalidateSettingsCachesOnStoreChange);
settingsWorkspaceStore.onDidAnyChange(invalidateSettingsCachesOnStoreChange);

/** 递增指定设置域版本号并推高全量版本，返回写入后的全量版本号 */
function bumpSettingsDomainVersions(domains: readonly string[]): number {
  for (const domain of domains) {
    settingsDomainVersions.set(domain, (settingsDomainVersions.get(domain) ?? 0) + 1);
  }
  settingsWriteVersion += 1;
  return settingsWriteVersion;
}

/** 判定未知值是否为普通对象（排除数组与 null） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 布局窗口级合并写入：把本次 ui.sidebarLayout 按窗口 id 落到 ui.sidebarLayoutByWindow，
 * 避免同根多窗互相覆盖；未携带窗口 id 时保持旧的全量语义（legacy 回退）。
 */
function withWindowScopedUiPatch(
  patch: Record<string, unknown>,
  winId: string,
  persistedUi: unknown,
): Record<string, unknown> {
  const ui = patch.ui;
  if (!winId || !isPlainRecord(ui) || !isPlainRecord(ui.sidebarLayout)) {
    return patch;
  }
  const persistedMap = isPlainRecord(persistedUi) ? persistedUi.sidebarLayoutByWindow : undefined;
  const nextMap: Record<string, unknown> = isPlainRecord(persistedMap) ? { ...persistedMap } : {};
  nextMap[winId] = { ...ui.sidebarLayout };
  return {
    ...patch,
    ui: {
      ...ui,
      sidebarLayoutByWindow: nextMap,
    },
  };
}

/**
 * 布局窗口级投影：get 时把调用窗口自己的 sidebarLayout 投影到 ui.sidebarLayout。
 * 无窗口条目时保留持久化值（legacy 与外部写入回退）。
 */
function projectWindowScopedSettings(
  settings: Record<string, unknown> | null,
  winId: string,
): Record<string, unknown> | null {
  if (!settings || !winId) {
    return settings;
  }
  const ui = settings.ui;
  if (!isPlainRecord(ui)) {
    return settings;
  }
  const map = ui.sidebarLayoutByWindow;
  if (!isPlainRecord(map)) {
    return settings;
  }
  const entry = map[winId];
  if (!isPlainRecord(entry)) {
    return settings;
  }
  // info 只投影调用窗口的布局，不把整张窗口映射下发给渲染层
  const projectedUi: Record<string, unknown> = { ...ui, sidebarLayout: { ...entry } };
  delete projectedUi.sidebarLayoutByWindow;
  return {
    ...settings,
    ui: projectedUi,
  };
}

/** 读取各设置域版本快照（克隆为普通对象，避免外部改写内部状态） */
function readSettingsDomainVersions(): Record<string, number> {
  return Object.fromEntries(settingsDomainVersions);
}

/** 写入全局设置快照并使磁盘读取缓存失效（磁盘内容已变化，避免 mtime 命中陈旧缓存） */
function writeGlobalSettingsSnapshot(next: Record<string, unknown>): void {
  settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, next);
  invalidateJsonFileCache();
}

/** 写入工作区覆盖层快照并使磁盘读取缓存失效 */
function writeWorkspaceOverridesSnapshot(next: Record<string, unknown>): void {
  settingsWorkspaceStore.set(StoreStorageKey.IdeYunaSettingsWorkspaceStore, next);
  invalidateJsonFileCache();
}

/** 重置设置域版本与 get 单飞/缓存状态（测试用） */
export function resetSettingsSnapshotCacheForTests(): void {
  settingsDomainVersions.clear();
  settingsWriteVersion = 0;
  cachedSettingsGet = null;
  settingsGetInFlight = null;
}

/** workspace 设置域磁盘直读形状（主进程消费侧缺省兜底后的稳定形状） */
export interface IdeWorkspaceSettingsDisk {
  /** 最近工作区列表上限（clamp 10..500，缺省 20） */
  recentsLimit: number;
  /** untitled 工作区关闭/切换前是否弹保存确认（缺省 true） */
  confirmSaveUntitled: boolean;
}

/** workspace 设置域缺省值与 clamp 边界（唯一权威来源） */
const WORKSPACE_SETTINGS_DEFAULTS = {
  recentsLimit: 20,
  recentsLimitMin: 10,
  recentsLimitMax: 500,
  confirmSaveUntitled: true,
} as const;

/** 将未知值 clamp 为区间内整数（非数值回退缺省） */
function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const n = Math.floor(value);
  return Math.min(max, Math.max(min, n));
}

/**
 * 读取 workspace 设置域（磁盘直读 + 合并 workspace 覆盖层）。
 * 供兄弟模块免 import store 实例使用（与 readIdeSettingsFromDisk 同一跨 chunk 兜底语义）。
 */
export function readWorkspaceSettingsFromDisk(): IdeWorkspaceSettingsDisk {
  const stored = readIdeSettingsFromDisk();
  const domain =
    stored?.workspace && typeof stored.workspace === 'object' && !Array.isArray(stored.workspace)
      ? (stored.workspace as Record<string, unknown>)
      : {};
  return {
    recentsLimit: clampNumber(
      domain.recentsLimit,
      WORKSPACE_SETTINGS_DEFAULTS.recentsLimitMin,
      WORKSPACE_SETTINGS_DEFAULTS.recentsLimitMax,
      WORKSPACE_SETTINGS_DEFAULTS.recentsLimit,
    ),
    confirmSaveUntitled:
      typeof domain.confirmSaveUntitled === 'boolean'
        ? domain.confirmSaveUntitled
        : WORKSPACE_SETTINGS_DEFAULTS.confirmSaveUntitled,
  };
}

/**
 * 读取工作区身份键下的覆盖层补丁（内存实例；无身份/无层返回空 patch）。
 * workspace 覆盖优先：调用方与全局设置浅合并。
 * identityOverride：调用窗口生效身份（窗口级工作区隔离；缺省回落全局身份）。
 */
function workspaceOverridePatch(
  map: Record<string, unknown> | undefined,
  identityOverride?: string | null,
): Record<string, unknown> {
  const identity = identityOverride ?? readIdeWorkspaceIdentity();
  if (!identity || !map || typeof map !== 'object') {
    return {};
  }
  const patch = map[identity];
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return {};
  }
  return patch as Record<string, unknown>;
}

/**
 * 从磁盘直读工作区覆盖层映射表（身份键 → 设置补丁），绕过实例内存缓存。
 * 读取顺序：store.path 落盘文件 → userData 目录约定路径 → 内存实例兜底；未持久化时 undefined。
 */
function readWorkspaceOverridesStoreFromDisk(): Record<string, unknown> | undefined {
  const candidates: string[] = [];
  const storePath = (settingsWorkspaceStore as unknown as { path?: string }).path;
  if (typeof storePath === 'string' && storePath) {
    candidates.push(storePath);
  }
  try {
    candidates.push(path.join(app.getPath('userData'), 'ide-yuna-settings-workspace.json'));
  } catch {
    // info app 未就绪（如 jest 环境）时忽略该候选
  }
  for (const file of candidates) {
    const parsed = readJsonFileWithMtimeCache(file);
    const stored = parsed?.[StoreStorageKey.IdeYunaSettingsWorkspaceStore];
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      return stored as Record<string, unknown>;
    }
  }
  return settingsWorkspaceStore.get(StoreStorageKey.IdeYunaSettingsWorkspaceStore) as
    | Record<string, unknown>
    | undefined;
}

/**
 * 从磁盘直读设置快照（绕过 electron-store 实例内存缓存）。
 *
 * 背景：主进程产物按 chunk 切分后，settingsStore 可能被打包进多个 chunk 形成
 * 独立实例（各有内存缓存），写入方与读取方跨 chunk 时互不可见。
 * 读取顺序：store.path 落盘文件 → userData 目录约定路径 → 内存实例兜底。
 * 磁盘不可读时回退内存实例值，保证功能永不劣化。
 */
export function readIdeSettingsFromDisk(): Record<string, unknown> | undefined {
  // info 候选落盘路径：优先实例自身 path，缺失时按 electron-store 约定拼 userData 路径
  const candidates: string[] = [];
  const storePath = (settingsStore as unknown as { path?: string }).path;
  if (typeof storePath === 'string' && storePath) {
    candidates.push(storePath);
  }
  try {
    candidates.push(path.join(app.getPath('userData'), 'ide-yuna-settings.json'));
  } catch {
    // info app 未就绪（如 jest 环境）时忽略该候选
  }
  for (const file of candidates) {
    const parsed = readJsonFileWithMtimeCache(file);
    const stored = parsed?.[StoreStorageKey.IdeYunaSettingsStore];
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      return stored as Record<string, unknown>;
    }
  }
  // info 兜底：内存实例（跨 chunk 隔离问题不存在时与磁盘等价）
  const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
    | Record<string, unknown>
    | undefined;
  return mergeWithWorkspaceOverrides(stored);
}

/** 与工作区覆盖层浅合并（工作区覆盖优先；无身份或无覆盖数据时原样返回） */
function mergeWithWorkspaceOverrides(
  stored: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const overrides = workspaceOverridePatch(readWorkspaceOverridesStoreFromDisk());
  if (Object.keys(overrides).length === 0) {
    return stored;
  }
  return { ...(stored ?? {}), ...overrides };
}

/**
 * 二级合并写入：
 * - 对象域（ui/agent/models/…）逐子键合并，未携带的子键保留旧值，
 *   避免渲染层单键补丁（如 {ui:{colorMode}}）覆盖其他外观设置；
 * - 标量与数组直接替换（数组整体语义，不做逐项合并）。
 */
const mergeSettings = (
  prev: Record<string, unknown> | undefined,
  patch: Record<string, unknown>,
): Record<string, unknown> => {
  const base = prev ?? {};
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const oldValue = base[key];
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      oldValue !== null &&
      typeof oldValue === 'object' &&
      !Array.isArray(oldValue)
    ) {
      next[key] = { ...(oldValue as Record<string, unknown>), ...(value as Record<string, unknown>) };
    } else {
      next[key] = value;
    }
  }
  return next;
};

/** 从完整补丁中裁剪出指定域（广播载荷只携带变更域，接收端无需整包） */
function pickSettingsPatchDomains(
  patch: Record<string, unknown>,
  domains: readonly string[],
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const domain of domains) {
    if (Object.prototype.hasOwnProperty.call(patch, domain)) {
      picked[domain] = patch[domain];
    }
  }
  return picked;
}

/**
 * 归一 wait 域写入补丁：仅显式携带 windowMs 时归一，非法值写 0。
 * @param raw wait 域原始值
 * @returns 归一后的 wait 子键补丁；未携带 windowMs 返回 undefined
 */
function normalizeWaitSettingsFields(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const domain = raw as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(domain, 'windowMs')) {
    return undefined;
  }
  return { windowMs: normalizeWaitWindowMs(domain.windowMs) };
}

/**
 * 归一辅助服务策略写入补丁：仅显式携带 agent.auxiliaryModelPolicy 时归一。
 * @param rawAgent agent 域原始值
 * @returns 归一后的子键补丁；未携带返回 undefined
 */
function normalizeAuxiliaryPolicyFields(rawAgent: unknown): Record<string, unknown> | undefined {
  if (!rawAgent || typeof rawAgent !== 'object' || Array.isArray(rawAgent)) {
    return undefined;
  }
  const agent = rawAgent as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(agent, 'auxiliaryModelPolicy')) {
    return undefined;
  }
  return { auxiliaryModelPolicy: normalizeIdeAuxiliaryModelPolicy(agent.auxiliaryModelPolicy) };
}

/** 读取设置根中的自托管上传器令牌（缺失/非法返回空串） */
function readBlobBrokerSelfHostedToken(settings: Record<string, unknown> | undefined): string {
  const agent = settings?.agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
    return '';
  }
  const broker = (agent as Record<string, unknown>).blobBroker;
  if (!broker || typeof broker !== 'object' || Array.isArray(broker)) {
    return '';
  }
  const selfHosted = (broker as Record<string, unknown>).selfHosted;
  if (!selfHosted || typeof selfHosted !== 'object' || Array.isArray(selfHosted)) {
    return '';
  }
  const token = (selfHosted as Record<string, unknown>).token;
  return typeof token === 'string' ? token : '';
}

/** 读取设置根中的语音讨论域（缺失/非法返回 undefined） */
function readDiscussionVoiceDomain(
  settings: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const domain = settings?.discussionVoice;
  return domain && typeof domain === 'object' && !Array.isArray(domain)
    ? (domain as Record<string, unknown>)
    : undefined;
}

/** 读取设置根中的语音讨论 apiKey 拼接串（stt|tts，用于变更判定） */
function readDiscussionVoiceKeys(settings: Record<string, unknown> | undefined): string {
  const domain = readDiscussionVoiceDomain(settings);
  const readKey = (section: unknown): string => {
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      return '';
    }
    const key = (section as Record<string, unknown>).apiKey;
    return typeof key === 'string' ? key : '';
  };
  return `${readKey(domain?.stt)}|${readKey(domain?.tts)}`;
}

/**
 * 读取本次写入作用域当前已生效的设置（用于判定令牌是否真的变更）。
 * 全局作用域读全局存储；工作区作用域叠加该身份下的覆盖层。
 */
function readScopePersistedSettings(
  body: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const globalStored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
    | Record<string, unknown>
    | undefined;
  if (body.scope !== 'workspace') {
    return globalStored;
  }
  const identity = readIdeIdentityForWindow(asWinId(body.yunaWinId));
  if (!identity) {
    return globalStored;
  }
  const layer = settingsWorkspaceStore.get(StoreStorageKey.IdeYunaSettingsWorkspaceStore) as
    | Record<string, unknown>
    | undefined;
  const patch = layer?.[identity];
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return globalStored;
  }
  return mergeSettings(globalStored, patch as Record<string, unknown>);
}

/** 读取当前设置快照实例引用（get 缓存与单飞的失效判定依据） */
function currentSettingsSnapshotRefs(): { storeRef: unknown; workspaceRef: unknown } {
  return {
    storeRef: settingsStore.get(StoreStorageKey.IdeYunaSettingsStore),
    workspaceRef: settingsWorkspaceStore.get(StoreStorageKey.IdeYunaSettingsWorkspaceStore),
  };
}

/**
 * 计算归一化后的 get 快照（泄漏剥离 + 令牌迁移 + 工作区覆盖层合并）。
 * 返回写入后的快照引用，供单飞缓存以最新实例判定失效。
 */
function computeSettingsGetSnapshot(winId: string): {
  settings: Record<string, unknown> | null;
  storeRef: unknown;
  workspaceRef: unknown;
} {
  const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
    | Record<string, unknown>
    | undefined;
  // info 剥离历史 mock 泄漏条目（幂等；发生剥离时回写，保证全局存储已干净）
  const stripped = stripLeakedMockModels(stored);
  // info 自托管令牌迁移：旧明文自动加密，已编码值保持（回写持久化）
  const migrated = stripped.next
    ? encryptBlobBrokerSelfHostedTokenInSettings(stripped.next)
    : null;
  if (migrated?.changed) {
    writeGlobalSettingsSnapshot(migrated.settings);
  } else if (stripped.changed && stripped.next) {
    writeGlobalSettingsSnapshot(stripped.next);
  }
  // info 语音讨论 apiKey 迁移：旧明文自动加密（回写持久化），已加密值保持
  const voiceMigrated = migrated?.settings
    ? encryptDiscussionVoiceKeysInSettings(migrated.settings)
    : null;
  if (voiceMigrated?.changed) {
    writeGlobalSettingsSnapshot(voiceMigrated.settings);
  }
  const globalSettings = voiceMigrated?.settings ?? migrated?.settings ?? stripped.next;
  // info 工作区覆盖层浅合并（workspace 域有覆盖数据时优先于全局剥离结果）
  // info 身份按调用窗口解析（窗口级工作区隔离：editor 窗口读自身项目设置）
  const identity = readIdeIdentityForWindow(winId);
  let overrides = workspaceOverridePatch(
    settingsWorkspaceStore.get(StoreStorageKey.IdeYunaSettingsWorkspaceStore) as
      | Record<string, unknown>
      | undefined,
    identity,
  );
  // info 工作区覆盖层中的旧明文令牌同样迁移并回写
  const migratedOverrides = encryptBlobBrokerSelfHostedTokenInSettings(overrides);
  if (migratedOverrides.changed && identity) {
    overrides = migratedOverrides.settings;
    const prevLayer = settingsWorkspaceStore.get(
      StoreStorageKey.IdeYunaSettingsWorkspaceStore,
    ) as Record<string, unknown> | undefined;
    const layer =
      prevLayer && typeof prevLayer === 'object' && !Array.isArray(prevLayer)
        ? prevLayer
        : {};
    writeWorkspaceOverridesSnapshot({
      ...layer,
      [identity]: overrides,
    });
  }
  // info 返回前解密语音讨论 apiKey：渲染层回显与消费链路拿到明文
  const settings =
    Object.keys(overrides).length === 0
      ? (decodeDiscussionVoiceKeysInSettingsRoot(globalSettings) ?? null)
      : (decodeDiscussionVoiceKeysInSettingsRoot({
          ...(globalSettings ?? {}),
          ...overrides,
        }) ?? null);
  // info 布局按调用窗口投影：同根多窗各自读取自己的侧栏布局，无条目回退持久化全量值
  return { settings: projectWindowScopedSettings(settings, winId), ...currentSettingsSnapshotRefs() };
}

/**
 * 获取 get 快照：同签名并发单飞复用同一 Promise，实例引用未变时命中缓存。
 * 避免并发/连续 get 重复执行泄漏剥离、令牌迁移与整域遍历。
 */
function getSettingsSnapshot(winId: string): Promise<Record<string, unknown> | null> {
  const refs = currentSettingsSnapshotRefs();
  if (
    cachedSettingsGet &&
    cachedSettingsGet.storeRef === refs.storeRef &&
    cachedSettingsGet.workspaceRef === refs.workspaceRef &&
    cachedSettingsGet.winId === winId
  ) {
    return Promise.resolve(cachedSettingsGet.settings);
  }
  if (
    settingsGetInFlight &&
    settingsGetInFlight.storeRef === refs.storeRef &&
    settingsGetInFlight.workspaceRef === refs.workspaceRef &&
    settingsGetInFlight.winId === winId
  ) {
    return settingsGetInFlight.promise;
  }
  // info 微任务执行计算，保证同 tick 的并发调用能命中下方在飞任务
  const promise = Promise.resolve().then(() => {
    const result = computeSettingsGetSnapshot(winId);
    cachedSettingsGet = {
      storeRef: result.storeRef,
      workspaceRef: result.workspaceRef,
      winId,
      settings: result.settings,
    };
    return result.settings;
  });
  const inFlight: SettingsGetInFlight = {
    storeRef: refs.storeRef,
    workspaceRef: refs.workspaceRef,
    winId,
    promise,
  };
  settingsGetInFlight = inFlight;
  // info 任务结束（成功或失败）后清理在飞标记，仅清理自身避免覆盖新任务
  const clearInFlight = (): void => {
    if (settingsGetInFlight === inFlight) {
      settingsGetInFlight = null;
    }
  };
  void promise.then(clearInFlight, clearInFlight);
  return promise;
}

// info 收集 provenance 请求键：去重、去空白、忽略非字符串
function normalizeProvenanceKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const keys = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const key = item.trim();
    if (key) {
      keys.add(key);
    }
  }
  return [...keys];
}

// info 构造环境变量适配器：按已注册设置定义读取 env 声明
function createProvenanceEnv(): SettingsProvenanceEnv {
  return {
    read(key) {
      const handle = lookupSetting(key);
      return handle ? readSettingEnvValue(handle.definition) : { hit: false };
    },
    yieldsToConfigured(key, configured) {
      const handle = lookupSetting(key);
      return handle ? settingEnvYieldsToConfigured(handle.definition, configured) : false;
    },
  };
}

// info 读取来源解析所需分层：用户层取全局设置快照，项目层与路径作用域读磁盘
async function readProvenanceLayers(workspaceRoot: string | null): Promise<SettingsFileLayers> {
  const globalRoot = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore);
  const user = flattenSettingsSnapshot(isPlainRecord(globalRoot) ? globalRoot : {});
  if (!workspaceRoot) {
    return { user, project: {}, scopes: [] };
  }
  try {
    const disk = await readScopedSettingsLayers({ workspaceRoot, platform: process.platform });
    return { user, project: disk.project, scopes: disk.scopes };
  } catch {
    // info 项目层读取失败时仅按用户层解析，不阻断只读来源展示
    return { user, project: {}, scopes: [] };
  }
}

// info 凭证类设置来源仍保留，但值不下发明文
function redactCredentialProvenance(
  entries: Record<string, SettingsProvenanceEntry>,
): Record<string, SettingsProvenanceEntry> {
  const redacted: Record<string, SettingsProvenanceEntry> = {};
  for (const [key, entry] of Object.entries(entries)) {
    const handle = lookupSetting(key);
    redacted[key] =
      handle?.isCredential && entry.provenance !== 'default'
        ? { value: null, provenance: entry.provenance }
        : entry;
  }
  return redacted;
}

// info 为来源条目附加注册表元数据：环境变量名与默认值，供设置字段辅助信息展示
function enrichProvenanceMetadata(
  entries: Record<string, SettingsProvenanceEntry>,
): Record<string, IdeSettingsProvenanceEntry> {
  const enriched: Record<string, IdeSettingsProvenanceEntry> = {};
  for (const [key, entry] of Object.entries(entries)) {
    const handle = lookupSetting(key);
    const envName = handle ? normalizeSettingEnv(handle.definition.env)?.name : undefined;
    const hasDefault = handle !== undefined && handle.default !== undefined;
    enriched[key] = {
      ...entry,
      ...(envName ? { envName } : {}),
      ...(hasDefault ? { defaultValue: handle.default } : {}),
    };
  }
  return enriched;
}

/** /ide/settings/rpc 入口：IDE Yuna 应用设置读取/写入 */
export default async function (props: Props): Promise<IdeSettingsRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  if (action === 'provenance') {
    // info 注册内置设置项：来源解析需要 env 声明与默认值（重复注册幂等）
    registerCoreSettings();
    const requested = normalizeProvenanceKeys(body.keys);
    const keys = requested.length > 0 ? requested : allSettings().map((handle) => handle.id);
    const workspaceRoot = readIdeRootForWindow(asWinId(body.yunaWinId));
    const cwd =
      typeof body.cwd === 'string' && body.cwd.trim() !== '' ? body.cwd : workspaceRoot ?? '';
    const layers = await readProvenanceLayers(workspaceRoot);
    const resolved = resolveSettingsProvenance({
      keys,
      layers,
      cwd,
      platform: process.platform,
      env: createProvenanceEnv(),
      defaultFor: (key) => lookupSetting(key)?.default,
    });
    const provenance = enrichProvenanceMetadata(redactCredentialProvenance(resolved));
    const modifiedCount = Object.values(provenance).filter(
      (entry) => entry.provenance !== 'default',
    ).length;
    return { ok: true, provenance, modifiedCount };
  }
  if (action === 'catalog') {
    registerCoreSettings();
    const tab = typeof body.tab === 'string' ? body.tab : '';
    const entries: IdeSettingsCatalogEntry[] = allSettings()
      .filter((handle) => handle.ui !== undefined && (tab === '' || handle.ui.tab === tab))
      .map((handle) => ({
        id: handle.id,
        type: handle.type,
        default: handle.default,
        enumValues: handle.enumValues,
        merge: handle.merge,
        credential: handle.isCredential,
        ...(handle.ui ? { ui: handle.ui } : {}),
      }));
    return { ok: true, entries };
  }
  if (action === 'get') {
    // info 触发存量本地模型配置迁移（幂等，fire-and-forget；本次返回迁移前快照）
    void runYunaProviderMigrationOnce();
    // info 升级后首次读取设置就把旧的「自动检查已开启」重置为关闭，避免页面在更新器迁移前显示旧开关
    const storedForRead = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore);
    const resetAutoUpdate = resetLegacyAutoUpdateEnabled(storedForRead);
    if (resetAutoUpdate) {
      writeGlobalSettingsSnapshot(resetAutoUpdate);
    }
    const settings = await getSettingsSnapshot(asWinId(body.yunaWinId));
    return {
      ok: true,
      settings,
      versions: readSettingsDomainVersions(),
      version: settingsWriteVersion,
    };
  }
  if (action === 'set') {
    if (!body.settings || typeof body.settings !== 'object') {
      return { ok: false, error: 'invalid-settings' };
    }
    // info 每模型提示字段归一：仅显式携带键写入，空值/非法值归一为空映射（清空回退）
    // info 自托管令牌写入前统一加密（已编码值保持；旧版明文自动加密）
    const submittedSettings = body.settings as Record<string, unknown>;
    const encryptedSettings = encryptBlobBrokerSelfHostedTokenInSettings(submittedSettings);
    // info safeStorage 不可用时仅拒绝“确实变更且非空”的令牌，避免旧明文令牌阻塞其他设置保存
    if (
      encryptedSettings.error &&
      readBlobBrokerSelfHostedToken(submittedSettings) !== '' &&
      readBlobBrokerSelfHostedToken(submittedSettings) !==
        readBlobBrokerSelfHostedToken(readScopePersistedSettings(body))
    ) {
      return { ok: false, error: `blobBroker-token-${encryptedSettings.error}` };
    }
    // info 语音讨论 apiKey 写入前统一加密（已编码值保持；旧版明文自动加密）
    const voiceEncrypted = encryptDiscussionVoiceKeysInSettings(encryptedSettings.settings);
    // info safeStorage 不可用时仅拒绝“确实变更且非空”的 apiKey，避免阻塞其他设置保存
    if (
      voiceEncrypted.error &&
      readDiscussionVoiceKeys(submittedSettings) !== '|' &&
      readDiscussionVoiceKeys(submittedSettings) !==
        readDiscussionVoiceKeys(readScopePersistedSettings(body))
    ) {
      return { ok: false, error: `discussion-voice-key-${voiceEncrypted.error}` };
    }
    const incoming = voiceEncrypted.settings;
    // info prompt 相关设置写入前校验（非法上下文文件/额外目录直接拒绝）
    try {
      validatePromptSettingsPatch(incoming);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    // info wait 根域写入前归一 windowMs（非法值落 0，避免坏数据进入等待计算链路）
    const waitPatch = normalizeWaitSettingsFields(incoming.wait);
    const withWaitPatch =
      waitPatch && incoming.wait && typeof incoming.wait === 'object' && !Array.isArray(incoming.wait)
        ? {
            ...incoming,
            wait: {
              ...(incoming.wait as Record<string, unknown>),
              ...waitPatch,
            },
          }
        : incoming;
    // info 辅助服务策略写入前归一（非法模式回落 allow，坏数据不进入消费链）
    const auxiliaryPolicyPatch = normalizeAuxiliaryPolicyFields(withWaitPatch.agent);
    const withAuxiliaryPatch =
      auxiliaryPolicyPatch &&
      withWaitPatch.agent &&
      typeof withWaitPatch.agent === 'object' &&
      !Array.isArray(withWaitPatch.agent)
        ? {
            ...withWaitPatch,
            agent: {
              ...(withWaitPatch.agent as Record<string, unknown>),
              ...auxiliaryPolicyPatch,
            },
          }
        : withWaitPatch;
    const modelPromptPatch = normalizeModelPromptSettingsFields(withAuxiliaryPatch.agent);
    const rawSettingsPatch =
      modelPromptPatch &&
      withAuxiliaryPatch.agent &&
      typeof withAuxiliaryPatch.agent === 'object' &&
      !Array.isArray(withAuxiliaryPatch.agent)
        ? {
            ...withAuxiliaryPatch,
            agent: {
              ...(withAuxiliaryPatch.agent as Record<string, unknown>),
              ...modelPromptPatch,
            },
          }
        : withAuxiliaryPatch;
    // info Agent 预设域写入前归一，非法模式回落标准模式，防坏数据进入新会话创建链路
    const settingsPatch = Object.hasOwn(rawSettingsPatch, 'agentPresets')
      ? { ...rawSettingsPatch, agentPresets: normalizeAgentPresetSettings(rawSettingsPatch.agentPresets) }
      : rawSettingsPatch;
    // info workspace 层同样归一 MCP 启动窗口字段
    normalizeMcpStartupTimeoutSettings(withWaitPatch);
    // info workspace 层写入：按当前身份键存补丁；无挂载身份直接拒绝（渲染层应先挂载再写覆盖）
    // info 身份按调用窗口解析（editor 窗口写自身项目设置；未挂载窗口拒绝）
    if (body.scope === 'workspace') {
      const identity = readIdeIdentityForWindow(asWinId(body.yunaWinId));
      if (!identity) {
        return { ok: false, error: 'no-workspace' };
      }
      // info 已注册设置项同步写入项目设置文件：paths 非空写路径作用域，否则写项目层
      const scopedPaths = Array.isArray(body.paths)
        ? body.paths.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        : [];
      try {
        await persistScopedSettingsPatch({
          workspaceRoot: readIdeRootForWindow(asWinId(body.yunaWinId)),
          patch: withWaitPatch,
          layer: scopedPaths.length > 0 ? 'path' : 'project',
          paths: scopedPaths,
        });
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      // info 布局按窗口 id 落覆盖层，避免同根多窗互相覆盖（ui 域同样走窗口级合并）
      const persistedGlobal = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
        | Record<string, unknown>
        | undefined;
      const persistedGlobalUi = persistedGlobal?.ui;
      const workspaceSettingsPatch = withWindowScopedUiPatch(
        settingsPatch,
        asWinId(body.yunaWinId),
        persistedGlobalUi,
      );
      const prev = settingsWorkspaceStore.get(StoreStorageKey.IdeYunaSettingsWorkspaceStore) as
        | Record<string, unknown>
        | undefined;
      const layer = prev && typeof prev === 'object' ? prev : {};
      const current =
        layer[identity] && typeof layer[identity] === 'object' && !Array.isArray(layer[identity])
          ? (layer[identity] as Record<string, unknown>)
          : {};
      const workspaceEffectiveSettings = mergeSettings(current, workspaceSettingsPatch);
      writeWorkspaceOverridesSnapshot({
        ...layer,
        [identity]: workspaceEffectiveSettings,
      });
      triggerWorkspaceMcpDiscovery(asWinId(body.yunaWinId));
      // info 每模型提示配置写入后失效提示缓存，确保下一轮生效
      if (modelPromptPatch) {
        await notifyModelPromptSettingsChanged();
      }
      // info 工作区覆盖层变更同样只发一条广播并递增域版本，保证多窗口按域重取
      const workspaceChangedDomains = Object.keys(workspaceSettingsPatch);
      const workspaceVersion = bumpSettingsDomainVersions(workspaceChangedDomains);
      const workspaceNonUiDomains = workspaceChangedDomains.filter((domain) => domain !== 'ui');
      if (workspaceNonUiDomains.length > 0) {
        broadcastSettingsDomainsChanged(workspaceNonUiDomains, {
          version: workspaceVersion,
          versions: readSettingsDomainVersions(),
          patch: pickSettingsPatchDomains(workspaceSettingsPatch, workspaceNonUiDomains),
          originWinId: asWinId(body.yunaWinId),
          scope: 'workspace',
          identity,
        });
      }
      // info 返回规范化后的有效默认模型：工作区覆盖层优先，未覆盖时回落到全局值
      const workspaceEffectiveModel =
        typeof workspaceEffectiveSettings.defaultModel === 'string'
          ? workspaceEffectiveSettings.defaultModel
          : typeof persistedGlobal?.defaultModel === 'string'
            ? persistedGlobal.defaultModel
            : '';
      return { ok: true, defaultModel: workspaceEffectiveModel };
    }
    // info MCP 启动窗口写入前归一（非法值移除，保证 MCP manager 与 ACP 读到同一份合法值）
    normalizeMcpStartupTimeoutSettings(settingsPatch);
    const globalWinId = asWinId(body.yunaWinId);
    // info 已持久化 ui 作为窗口级布局合并基底（保留其他窗口的 sidebarLayout 条目）
    const prevGlobal = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    const globalSettingsPatch = withWindowScopedUiPatch(
      settingsPatch,
      globalWinId,
      prevGlobal?.ui,
    );
    // info 用户明确保存了开关值即视为完成「默认关闭」迁移，补写结构版本避免下次读取重置其选择
    const savedAutoUpdate = globalSettingsPatch.autoUpdate;
    if (
      savedAutoUpdate &&
      typeof savedAutoUpdate === 'object' &&
      !Array.isArray(savedAutoUpdate) &&
      Object.prototype.hasOwnProperty.call(savedAutoUpdate, 'enabled')
    ) {
      globalSettingsPatch.autoUpdate = {
        ...(savedAutoUpdate as Record<string, unknown>),
        schemaVersion: AUTO_UPDATE_SETTINGS_VERSION,
      };
    }
    // info 部分补丁浅合并写入（避免覆盖未携带的其他设置域）
    const merged = mergeSettings(prevGlobal, globalSettingsPatch);
    // info 写入前剥离 mock 泄漏条目（防陈旧渲染层状态回灌造成二次污染）
    const { next } = stripLeakedMockModels(merged);
    writeGlobalSettingsSnapshot(next ?? merged);
    // info 每模型提示配置写入后失效提示缓存，确保下一轮生效
    if (modelPromptPatch) {
      await notifyModelPromptSettingsChanged();
    }
    // info 写入包含 models 域时触发存量迁移（幂等，fire-and-forget）
    if ((globalSettingsPatch as { models?: unknown }).models) {
      void runYunaProviderMigrationOnce();
    }
    // info 凭据轮换：models.providers 变更（改 key/baseUrl）时重置账号级状态，
    // info 避免换 key 后仍沿用旧失效配置/模型目录（GAP-6）。经迁移同步到账号库前先行失效，
    // info 与 provider-service.updateAccount 侧互为兜底（两处幂等重复清无害）
    const modelsDomain = (globalSettingsPatch as { models?: { providers?: unknown } }).models;
    if (modelsDomain && Array.isArray(modelsDomain.providers) && modelsDomain.providers.length > 0) {
      void import('../../../aiRuntime/core/credentialRotationReset')
        .then(({ resetAccountStateOnCredentialChange }) => {
          resetAccountStateOnCredentialChange('settingsRpc.set.models.providers');
        })
        .catch(() => {
          // info 重置失败不阻断设置保存主流程
        });
    }
    // info 单次广播携带完整变更域集合、目标窗口、版本与补丁（设置面板本地合并回显，避免每窗全量 get）
    const changedDomains = Object.keys(globalSettingsPatch);
    const writeVersion = bumpSettingsDomainVersions(changedDomains);
    const nonUiDomains = changedDomains.filter((domain) => domain !== 'ui');
    if (nonUiDomains.length > 0) {
      broadcastSettingsDomainsChanged(nonUiDomains, {
        version: writeVersion,
        versions: readSettingsDomainVersions(),
        patch: pickSettingsPatchDomains(globalSettingsPatch, nonUiDomains),
        originWinId: globalWinId,
        scope: 'global',
      });
    }
    // info 语音设置变更后通知桌宠刷新 TTS 自检（音量/引擎）；动态引入避免加载期循环依赖
    if (Object.prototype.hasOwnProperty.call(globalSettingsPatch, 'voice')) {
      void import('../../../petDesktop/petIdeEventBridge')
        .then(({ pushPetVoiceSettingsChanged }) => {
          pushPetVoiceSettingsChanged();
        })
        .catch(() => undefined);
    }
    // info 辅助角色模型/模型目录变更后实时重投影 cordis provider（外部插件专用模型立即生效）；
    //      触发器动态 import cordisRuntime 避免加载期循环依赖（jest 环境加载失败静默）
    if (
      ['roleModels', 'models'].some((domain) =>
        Object.prototype.hasOwnProperty.call(globalSettingsPatch, domain),
      )
    ) {
      triggerIdeProviderProjectionRefresh();
      // info 插件事件：模型拓扑变更广播（官方 `llm/adapters-updated` + `llm/models-updated` payload-free；
      // info cost-meter/vision-router 等插件据此失效模型缓存）
      void import('../../../aiRuntime/ide/plugins/cordis/cordisEventBus')
        .then(({ emitCordisLlmAdaptersUpdated }) => {
          emitCordisLlmAdaptersUpdated();
        })
        .catch(() => undefined);
    }
    // info ui 外观域变更广播（多窗口主题/配色/字体跟随；载荷携带完整 ui 补丁）
    const ui = (globalSettingsPatch as { ui?: unknown }).ui;
    if (ui && typeof ui === 'object') {
      broadcastYunaUiSettings(ui as Record<string, unknown>);
      // info 侧栏浏览器面板跟随用户外观主题
      notifyPanelThemeChanged();
      // info cordis ui-theme 行热更（dsh-orb watchAppearance 消费：dsh 辅助窗口配色跟随 IDE 主题）
      const colorMode = (ui as { colorMode?: unknown }).colorMode;
      if (colorMode !== undefined) {
        void import('../../../aiRuntime/ide/plugins/cordis/services/cordisUiThemeProjection')
          .then(({ triggerIdeColorModeProjection }) => {
            triggerIdeColorModeProjection(colorMode);
          })
          .catch(() => undefined);
      }
    }
    triggerWorkspaceMcpDiscovery(globalWinId);
    // info 返回写入后规范化生效的默认模型：泄漏剥离等写入期回退对调用方可见，避免静默回退
    const writtenSettings = next ?? merged;
    // info 自动检查开关从关拨到开时立即检查一次（启动检查只在下次启动生效）
    if (
      !parseAutoUpdateSettings(prevGlobal).enabled &&
      parseAutoUpdateSettings(writtenSettings).enabled
    ) {
      void import('../../../openclaw/updater')
        .then(({ getAppUpdater }) => {
          getAppUpdater()?.checkAfterAutoUpdateEnabled();
        })
        .catch(() => {
          // info 更新器尚未创建（无主窗口）时跳过，下次启动仍会按开关检查
        });
    }
    return {
      ok: true,
      defaultModel:
        typeof writtenSettings.defaultModel === 'string' ? writtenSettings.defaultModel : '',
    };
  }
  return { ok: false, error: 'invalid-action' };
}
