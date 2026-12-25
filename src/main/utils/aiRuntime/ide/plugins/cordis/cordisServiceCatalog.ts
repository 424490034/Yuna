/**
 * cordisServiceCatalog — 服务面覆盖目录（诊断与插件面板用）。
 *
 * 作用：把「生态插件需要哪些服务」与「宿主已提供哪些服务」汇总成一张可查询的表，
 * 让用户与诊断链路能直接看出某插件为什么没激活、缺哪个服务。
 *
 * 约束：
 *   - 服务清单是静态事实表，不持运行时状态；已提供集合由运行时挂载方注入
 *   - 分级口径与设计文档一致：L1 等价实现 / L2 只读桥接 / L3 显式缺失
 */
import { EXTRA_SERVICE_CATALOG } from './cordisServiceCatalogExtra';

/** 服务覆盖级别 */
export type CordisServiceLevel = 'L1' | 'L2' | 'L3';

/** 单个服务键的覆盖描述 */
export interface CordisServiceCatalogEntry {
  /** 服务键（插件 inject 声明里使用的名字） */
  key: string;
  /** 覆盖级别 */
  level: CordisServiceLevel;
  /** 宿主实现来源（包名或本仓模块） */
  providedBy: string;
  /** 能力说明 */
  summary: string;
}

/** 服务目录（宿主实现事实表：已落地 L1 + 关键缺口，其余见 cordisServiceCatalogExtra） */
const SERVICE_CATALOG: readonly CordisServiceCatalogEntry[] = [
  { key: 'tools', level: 'L1', providedBy: '本仓 cordisToolsAdapter', summary: '工具注册与执行' },
  { key: 'commands', level: 'L1', providedBy: '本仓 cordisCommandsAdapter', summary: '斜杠命令注册与执行' },
  { key: 'skills', level: 'L1', providedBy: '本仓 cordisSkillsAdapter', summary: '技能注册与检索' },
  { key: 'sessionProjections',
    level: 'L1',
    providedBy: '@deepseek-ai/dsh-session-projection',
    summary: '会话投影注册与读取',
  },
  { key: 'systemPrompt', level: 'L1', providedBy: '@deepseek-ai/dsh-system-prompt', summary: '系统提示词分节' },
  { key: 'fs', level: 'L1', providedBy: '@deepseek-ai/dsh-fs-sandbox', summary: '文件系统（沙箱策略约束）' },
  { key: 'subprocess', level: 'L1', providedBy: '@deepseek-ai/dsh-subprocess-local', summary: '本地子进程' },
  {
    key: 'shell',
    level: 'L1',
    providedBy: 'Windows: @deepseek-ai/dsh-pwsh-local / 其他: @deepseek-ai/dsh-bash-local',
    summary: '命令执行后端',
  },
  { key: 'shellEnv', level: 'L1', providedBy: '@deepseek-ai/dsh-shell-env', summary: 'shell 受信环境变量' },
  { key: 'jobs', level: 'L1', providedBy: '@deepseek-ai/dsh-jobs-local', summary: '后台任务注册表' },
  {
    key: 'approval',
    level: 'L1',
    providedBy: '本仓 cordisApprovalService + IDE 审批卡',
    summary: '工具审批策略与请求',
  },
  {
    key: 'userQuestions',
    level: 'L1',
    providedBy: '本仓 cordisUserQuestionService + IDE ask 表单',
    summary: '向用户提问',
  },
  {
    key: 'workingDirectory',
    level: 'L1',
    providedBy: '本仓 cordisWorkingDirectoryService',
    summary: '会话工作目录与访问瀑布',
  },
  { key: 'agents', level: 'L1', providedBy: '@deepseek-ai/dsh-agent', summary: 'agent 注册表与发起者归属' },
  {
    key: 'sessions',
    level: 'L1',
    providedBy: '@deepseek-ai/dsh-session-store',
    summary: '会话存储（rc.1 起 dsh-session 不再提供服务，改由 session-store 提供）',
  },
  { key: 'goals', level: 'L1', providedBy: '@deepseek-ai/dsh-goal', summary: '目标创建与推进' },
  { key: 'logger', level: 'L1', providedBy: 'cordis 原生', summary: '日志派生' },
  { key: 'loader', level: 'L1', providedBy: 'cordis 原生', summary: '插件装载' },
  { key: 'timer', level: 'L1', providedBy: 'cordis 原生', summary: '定时器' },
  { key: 'llm', level: 'L1', providedBy: '@deepseek-ai/dsh-llm', summary: '模型适配器注册与发现' },
  {
    key: 'connection',
    level: 'L1',
    providedBy: '本仓 cordisConnectionService + nodeServer Express',
    summary: 'HTTP 精确路由与请求鉴别',
  },
  {
    key: 'connection:authentication',
    level: 'L1',
    providedBy: '本仓 cordisConnectionService',
    summary: '请求鉴别器注册',
  },
  { key: 'subagents', level: 'L1', providedBy: '@deepseek-ai/dsh-subagent', summary: '子代理提供者与运行' },
  { key: 'attachments', level: 'L1', providedBy: '@deepseek-ai/dsh-attachment-local', summary: '附件注册与投递' },
  { key: 'credentials', level: 'L1', providedBy: '@deepseek-ai/dsh-credentials', summary: '凭据记录与引用' },
  { key: 'settings', level: 'L1', providedBy: '@deepseek-ai/dsh-settings', summary: '设置命名空间与文档' },
  {
    key: 'typert',
    level: 'L1',
    providedBy: '@deepseek-ai/dsh-typert-registry',
    summary: 'Typert 反射注册表与 Remote 调用面',
  },
  {
    key: 'typertGateway',
    level: 'L1',
    providedBy: '@deepseek-ai/dsh-api-gateway',
    summary: 'Typert 方法网关（远程调用分发）',
  },
  {
    key: 'sessionPersistence',
    level: 'L1',
    providedBy: '@deepseek-ai/dsh-session-persistence',
    summary: '会话持久化接缝',
  },
  { key: 'sessionQuery', level: 'L1', providedBy: '@deepseek-ai/dsh-session-query', summary: '会话内容检索' },
  { key: 'tokenMeter', level: 'L1', providedBy: '@deepseek-ai/dsh-token-meter', summary: '用量计量与定价' },
  { key: 'compaction', level: 'L1', providedBy: '@deepseek-ai/dsh-compaction', summary: '上下文压缩' },
  {
    key: 'toolResultPruner',
    level: 'L1',
    providedBy: '@deepseek-ai/dsh-compaction-tool-result-pruner',
    summary: '工具结果裁剪策略',
  },
  { key: 'sandbox', level: 'L1', providedBy: '@deepseek-ai/dsh-sandbox', summary: '沙箱能力面' },
  { key: 'authorization', level: 'L1', providedBy: '@deepseek-ai/dsh-authorization', summary: '授权登记与结算' },
  { key: 'ptcRuntime', level: 'L1', providedBy: '@deepseek-ai/dsh-ptc-runtime', summary: 'PTC 代码运行时' },
  {
    key: 'deepseekLlmApiExtensions',
    level: 'L1',
    providedBy: '@deepseek-ai/dsh-deepseek-llm-api-extensions',
    summary: 'LLM API 请求扩展',
  },
  {
    key: 'terminals',
    level: 'L3',
    providedBy: '(未提供)',
    summary: '持久终端会话（官方实现不可直接构造）',
  },
  { key: 'sandboxPolicy', level: 'L3', providedBy: '(未提供)', summary: '沙箱策略（需配置注入）' },
];

/** 合并后的完整目录（主表 + 补充分级表） */
const MERGED_SERVICE_CATALOG: readonly CordisServiceCatalogEntry[] = [
  ...SERVICE_CATALOG,
  ...EXTRA_SERVICE_CATALOG,
];

import { getSharedPluginState } from '../sharedPluginState';

/** 已由运行时实际提供的服务键（跨 chunk 共享单例；由挂载方写入） */
const serviceCatalogState = getSharedPluginState('cordisServiceCatalog.provided', () => ({
  providedServiceKeys: new Set<string>() as ReadonlySet<string>,
}));

/**
 * 归一化 cordis 服务键：运行时已把旧点号分隔符统一为冒号。
 *
 * @param key 服务键（点号或冒号写法）
 * @returns 冒号写法服务键
 */
export function normalizeCordisServiceKey(key: string): string {
  return key.includes('.') ? key.replaceAll('.', ':') : key;
}

/**
 * 登记运行时实际提供的服务键
 *
 * @param keys 服务键集合
 */
export function setProvidedServiceKeys(keys: Iterable<string>): void {
  serviceCatalogState.providedServiceKeys = new Set(
    [...keys].map((key) => normalizeCordisServiceKey(key)),
  );
}

/**
 * 判断某服务当前是否由运行时提供
 *
 * @param key 服务键
 * @returns 是否已提供
 */
export function isServiceProvided(key: string): boolean {
  return serviceCatalogState.providedServiceKeys.has(normalizeCordisServiceKey(key));
}

/**
 * 读取运行时实际已提供的服务键
 *
 * @returns 服务键数组
 */
export function readProvidedServiceKeys(): string[] {
  return [...serviceCatalogState.providedServiceKeys];
}

/**
 * 读取宿主声明的可提供能力集（L1 分级项）。
 *
 * 运行时尚未启动时（如安装入口）以本集合作为「将会提供」的判定依据：
 * L1 条目对应的是无条件挂载的宿主实现，与启动后的实际集合一致。
 *
 * @returns 服务键数组
 */
export function listDeclaredProvidedServiceKeys(): string[] {
  return MERGED_SERVICE_CATALOG.filter((entry) => entry.level === 'L1').map((entry) => entry.key);
}

/**
 * 读取完整目录的服务键词表（bundle 行驱动模式下的动态探测用）
 *
 * @returns 服务键数组
 */
export function listCatalogServiceKeys(): string[] {
  return MERGED_SERVICE_CATALOG.map((entry) => entry.key);
}

/**
 * 客户端 UI 服务键（宿主进程不提供，命中时不计为「缺失」）。
 *
 * 口径：这些键由渲染层模块注册（槽位/主题/多语言/客户端会话视图等），
 * 宿主主进程无法提供；插件声明它们时属于「客户端插件」范畴，
 * 需要渲染层 slots 体系（M5）才能承接，因此在本仓按「不适用」处理而非「缺失」。
 */
export const CORDIS_CLIENT_UI_SERVICE_KEYS: readonly string[] = [
  'accountUi',
  'chatFileMentions',
  'clientModules',
  'commandUi',
  'config',
  'configForms',
  'connectorAccounts',
  'contextMenus',
  'conversation',
  'conversationEvents',
  'conversationViews',
  'documentPreviews',
  'feedbackUi',
  'fileActions',
  'fileDrag',
  'fileUploads',
  'forgeChanges',
  'inputTriggers',
  'layout',
  'locale',
  'modelDirectories',
  'modules',
  'pluginChanges',
  'pluginEvents',
  'pluginNavigation',
  'pluginRegistryProbe',
  'productAnalytics',
  'remoteConnection',
  'resources',
  'scriptRealms',
  'sessionPanelActivities',
  'sessionStatus',
  'sessionToolResults',
  'settingsSchema',
  'shortcuts',
  'sidebarRight',
  'sidebarRightTabs',
  'slots',
  'theme',
  'uiConversation',
  'uiRenderer',
  'uiSession',
  'uiSession.sessionStatus',
  'uiWorkspace',
  'userQuestionPanels',
];

/** 客户端 UI 服务键前缀（远程代理服务同时接受新旧分隔符） */
const CLIENT_UI_SERVICE_KEY_PREFIX = 'remote:';

/** 客户端 UI 服务键集合（按归一化写法查表） */
const clientUiServiceKeySet = new Set(
  CORDIS_CLIENT_UI_SERVICE_KEYS.map((key) => normalizeCordisServiceKey(key)),
);

/**
 * 判断服务键是否属客户端 UI 范畴（宿主不提供且不计为缺失）
 *
 * @param key 服务键
 * @returns 是否客户端 UI 键
 */
export function isClientUiServiceKey(key: string): boolean {
  const normalized = normalizeCordisServiceKey(key);
  return clientUiServiceKeySet.has(normalized) || normalized.startsWith(CLIENT_UI_SERVICE_KEY_PREFIX);
}

/**
 * 读取完整服务目录（附带当前是否已提供）
 *
 * @returns 目录条目数组
 */
export function listServiceCatalog(): Array<CordisServiceCatalogEntry & { provided: boolean }> {
  return MERGED_SERVICE_CATALOG.map((entry) => ({ ...entry, provided: isServiceProvided(entry.key) }));
}

/** 单个插件缺口的诊断结论 */
export interface PluginServiceGap {
  /** 插件名（缺省取 id） */
  pluginId: string;
  /** 插件声明依赖但宿主未提供的服务键 */
  missingServices: string[];
  /** 属客户端 UI 范畴的服务键（宿主不提供，按不适用处理） */
  notApplicableServices: string[];
}

/**
 * 诊断一个插件的服务缺口
 *
 * @param pluginId 插件 id
 * @param inject 插件声明的依赖服务键
 * @returns 缺口结论
 */
export function diagnosePluginServices(
  pluginId: string,
  inject: readonly string[],
): PluginServiceGap {
  const missing: string[] = [];
  const notApplicable: string[] = [];
  for (const key of inject) {
    if (isServiceProvided(key)) {
      continue;
    }
    if (isClientUiServiceKey(key)) {
      notApplicable.push(key);
      continue;
    }
    missing.push(key);
  }
  return { pluginId, missingServices: missing, notApplicableServices: notApplicable };
}

/**
 * 批量诊断插件服务缺口（仅返回有缺口的插件）
 *
 * @param plugins 插件 id 与依赖声明
 * @returns 有缺口的结论数组
 */
export function diagnosePluginServiceGaps(
  plugins: ReadonlyArray<{ pluginId: string; inject: readonly string[] }>,
): PluginServiceGap[] {
  return plugins
    .map((plugin) => diagnosePluginServices(plugin.pluginId, plugin.inject))
    .filter((gap) => gap.missingServices.length > 0);
}

/**
 * 清空已提供服务登记（运行时关闭时调用）
 */
export function resetServiceCatalog(): void {
  serviceCatalogState.providedServiceKeys = new Set();
}

/** api-catalog 覆盖度统计 */
export interface CordisApiCoverageSummary {
  /** 服务键总数（DSH 权威目录口径） */
  serviceTotal: number;
  /** 已由宿主提供的服务键数 */
  serviceProvided: number;
  /** 插件可用但登记为 L3 的服务键（登记缺失，实际是否提供以运行时为准） */
  serviceUncatalogued: string[];
  /** 宿主已提供但不在权威目录中的服务键（本仓扩展） */
  serviceExtra: string[];
  /** 事件键总数（DSH 权威目录口径） */
  eventTotal: number;
  /** 服务覆盖率（0~1） */
  serviceCoverage: number;
}

/**
 * 统计 API 目录覆盖度（`cordis_inspect` 等价查询面）
 *
 * @param dshServiceKeys DSH 服务键全集
 * @param dshEventCount DSH 事件键总数
 * @returns 覆盖度摘要
 */
export function summarizeApiCoverage(
  dshServiceKeys: readonly string[],
  dshEventCount: number,
): CordisApiCoverageSummary {
  const catalogKeys = new Set(
    MERGED_SERVICE_CATALOG.map((entry) => normalizeCordisServiceKey(entry.key)),
  );
  const dshKeys = new Set(dshServiceKeys.map((key) => normalizeCordisServiceKey(key)));
  const provided = dshServiceKeys.filter((key) => isServiceProvided(key));
  return {
    serviceTotal: dshServiceKeys.length,
    serviceProvided: provided.length,
    // info 已提供但本仓目录未分级的键：说明目录滞后于挂载，需要补登记
    serviceUncatalogued: provided.filter(
      (key) => !catalogKeys.has(normalizeCordisServiceKey(key)),
    ),
    // info 本仓扩展键（不属于 DSH 权威目录的服务）
    serviceExtra: MERGED_SERVICE_CATALOG
      .map((entry) => entry.key)
      .filter((key) => !dshKeys.has(normalizeCordisServiceKey(key))),
    eventTotal: dshEventCount,
    serviceCoverage: dshServiceKeys.length === 0 ? 0 : provided.length / dshServiceKeys.length,
  };
}

/**
 * 列出 DSH 服务键中宿主未提供、且已明确分级为 L3 的键（显式缺失）
 *
 * @param dshServiceKeys DSH 服务键全集
 * @returns 显式缺失的服务键
 */
export function listExplicitlyMissingServices(dshServiceKeys: readonly string[]): string[] {
  const levelByKey = new Map(
    MERGED_SERVICE_CATALOG.map((entry) => [normalizeCordisServiceKey(entry.key), entry.level]),
  );
  return dshServiceKeys.filter(
    (key) => levelByKey.get(normalizeCordisServiceKey(key)) === 'L3' && !isServiceProvided(key),
  );
}
