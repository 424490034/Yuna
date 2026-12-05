/** 设置页导航类型、导航白名单与旧导航重定向映射 */
import type { UserModelEntry, UserLlmProvider } from '../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../utils/providerIdentitySettings';
import type { DownloadProxySettings, GlobalProxySettings, ProviderProxyOverride } from '../../../../../../../shared/ide/proxySettings';
import type { AgentCustomization, RoleModelSettings, TeamSettings } from '../types/agentSettingsTypes';
import type { BotIntegrationConfig } from '../types/botSettingsTypes';
import type { ProviderPoliciesSettings } from '../types/providerPolicyTypes';
import type { EditorSettings } from '../components/editor/EditorSettingsPanel';
import type { AppColorMode, ThemeTransitionOrigin } from '../utils/colorMode';
import type { McpServerConfig, McpServerStatus } from '../types/mcpTypes';
import type { AppLocale } from '../i18n';
import type { AppAppearanceSettings } from '../utils/appearanceSettings';
import type { CapabilitySettings } from '../../../../../../../shared/ide/capabilitySettings';
import type { StartupWindowPreference } from '../utils/preferencesSettings';

/** 设置页导航 id（多 tab 整合后的一级导航） */
export type SettingsNavId =
  | 'general'
  | 'knowledge'
  | 'models'
  | 'agents'
  | 'scheduler'
  | 'search'
  | 'marketplace'
  | 'ecosystem'
  | 'externalCalls'
  | 'tools'
  | 'localModels'
  | 'pet'
  | 'persona'
  | 'diagnostics'
  | 'sessionTransfer'
  | 'phase7';

/** 与 `app:requestOpenSettings` 白名单及侧栏顺序保持一致，供运行时校验导航 id */
export const ALL_SETTINGS_NAV_IDS: SettingsNavId[] = [
  'general',
  'knowledge',
  'models',
  'agents',
  'scheduler',
  'search',
  'marketplace',
  'ecosystem',
  'externalCalls',
  'tools',
  'localModels',
  'pet',
  'persona',
  'diagnostics',
  'sessionTransfer',
  'phase7',
];

/** 聚合面板内 tab id（旧导航经重定向落到对应面板的对应 tab） */
export type SettingsNavTabId =
  | 'preferences'
  | 'appearance'
  | 'editor'
  | 'autoUpdate'
  | 'models'
  | 'modelPricing'
  | 'plan'
  | 'agents'
  | 'prompts'
  | 'team'
  | 'bots'
  | 'search'
  | 'browser'
  | 'indexing'
  | 'codeCli'
  | 'languageServers'
  | 'sources';

/** 仅存在于旧导航结构中的 id（重定向期保留，跳转时映射到新导航 + tab） */
export type LegacySettingsNavId =
  | 'appearance'
  | 'editor'
  | 'autoUpdate'
  | 'plan'
  | 'prompts'
  | 'team'
  | 'bots'
  | 'browser'
  | 'indexing'
  | 'codeCli'
  | 'languageServers'
  | 'localModels'
  | 'capabilities';

/** 带 tab 的一级导航深链（如 ecosystem?tab=sources；跨窗口联动携带 tab 用） */
export type SettingsNavDeepLink = `${SettingsNavId}?tab=${SettingsNavTabId}`;

/** 打开设置页的导航请求：新导航 id、旧导航 id 或带 tab 深链（内部统一经重定向解析） */
export type SettingsNavRequest = SettingsNavId | LegacySettingsNavId | SettingsNavDeepLink;

/** 解析后的设置页落点：一级导航 + 可选的聚合面板初始 tab */
export interface SettingsNavTarget {
  /** 一级导航 id */
  nav: SettingsNavId;
  /** 聚合面板初始 tab（缺省用面板默认 tab） */
  tab?: SettingsNavTabId;
}

/** 旧导航 id → 新导航 + tab 的重定向映射（重定向期保留，后续版本可移除） */
export const LEGACY_SETTINGS_NAV_REDIRECT: Record<LegacySettingsNavId, SettingsNavTarget> = {
  appearance: { nav: 'general', tab: 'appearance' },
  editor: { nav: 'general', tab: 'editor' },
  autoUpdate: { nav: 'general', tab: 'autoUpdate' },
  plan: { nav: 'models', tab: 'plan' },
  prompts: { nav: 'agents', tab: 'prompts' },
  team: { nav: 'agents', tab: 'team' },
  bots: { nav: 'agents', tab: 'bots' },
  browser: { nav: 'search', tab: 'browser' },
  indexing: { nav: 'search', tab: 'indexing' },
  codeCli: { nav: 'tools', tab: 'codeCli' },
  languageServers: { nav: 'tools', tab: 'languageServers' },
  localModels: { nav: 'localModels' },
  capabilities: { nav: 'ecosystem', tab: 'sources' },
};

/** 页面是否自带标题（壳层跳过主标题渲染，避免与页内标题重复） */
export function hasSettingsNavOwnTitle(nav: SettingsNavId): boolean {
  return nav === 'marketplace';
}

/** 兼容导出：导航解析实现下沉到 settingsNavResolve，历史调用方仍从本文件导入 */
export {
  ALL_SETTINGS_NAV_TAB_IDS,
  isKnownSettingsNavRequest,
  parseSettingsNavParam,
  resolveSettingsNavRequest,
} from './settingsNavResolve';

/** 设置页属性 */
export type SettingsPageProps = {
  onClose: () => void;
  /** 全量保存是否进行中（关闭入口据此展示 loading 并禁用重复关闭） */
  isPersistingSettings?: boolean;
  /** 打开设置页时的导航请求（新/旧 id 均可，内部经重定向映射解析） */
  initialNav: SettingsNavRequest;
  /** 当前会话 id（用量面板展示会话级缓存指标；缺省不展示） */
  threadId?: string | null;
  /** 当前会话标题（会话包导出默认值） */
  threadTitle?: string | null;
  /** 当前工作区根路径（会话包导出与外部会话导入默认工作区键） */
  workspaceRoot?: string | null;
  defaultModel: string;
  modelProviders: UserLlmProvider[];
  modelEntries: UserModelEntry[];
  providerIdentity: ProviderIdentitySettings;
  /** 平台（openclaw）只读提供商的身份预设覆盖层（key=ocp-<账户id>；本地提供商覆盖存 providers 内） */
  providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
  /** 平台（openclaw）只读提供商的代理覆盖层（key=ocp-<账户id>；主进程按同键消费） */
  providerProxyOverrides?: Record<string, ProviderProxyOverride>;
  /** 全局网络代理设置（通用面板持久化域：proxySettings） */
  globalProxy: GlobalProxySettings;
  /** 全局代理设置变更 */
  onChangeGlobalProxy: (next: GlobalProxySettings) => void;
  /** 本地下载代理设置（通用面板持久化域：downloadProxySettings） */
  downloadProxy: DownloadProxySettings;
  /** 本地下载代理设置变更 */
  onChangeDownloadProxy: (next: DownloadProxySettings) => void;
  /** provider 级策略（停用原因 / 登录风险；缺省不影响既有行为） */
  providerPolicies?: ProviderPoliciesSettings;
  /** provider 级策略变更 */
  onChangeProviderPolicies?: (next: ProviderPoliciesSettings) => void;
  onChangeModelProviders: (providers: UserLlmProvider[]) => void;
  onChangeModelEntries: (entries: UserModelEntry[]) => void;
  onChangeProviderIdentity: (next: ProviderIdentitySettings) => void;
  /** 平台提供商身份覆盖写入：next=undefined 表示删除覆盖（回退全局） */
  onChangeProviderIdentityOverride?: (providerId: string, next: ProviderIdentitySettings | undefined) => void;
  /** 平台提供商代理覆盖写入：next=undefined 表示删除覆盖（回退全局） */
  onChangeProviderProxyOverride?: (providerId: string, next: ProviderProxyOverride | undefined) => void;
  onPickDefaultModel: (id: string) => void;
  agentCustomization: AgentCustomization;
  onChangeAgentCustomization: (v: AgentCustomization) => void;
  teamSettings: TeamSettings;
  onChangeTeamSettings: (v: TeamSettings) => void;
  roleModelSettings: RoleModelSettings;
  onChangeRoleModelSettings: (v: RoleModelSettings) => void;
  botIntegrations: BotIntegrationConfig[];
  onChangeBotIntegrations: (v: BotIntegrationConfig[]) => void;
  /** 工具能力设置（浏览器引擎 + 电脑操作开关） */
  capabilitySettings: CapabilitySettings;
  /** 工具能力设置变更 */
  onChangeCapabilitySettings: (v: CapabilitySettings) => void;
  /** 默认启动窗口偏好（偏好设置区块） */
  startupWindowPreference: StartupWindowPreference;
  /** 默认启动窗口偏好变更 */
  onChangeStartupWindowPreference: (next: StartupWindowPreference) => void;
  /** 会话自动滚动开关（默认开启；关闭后聊天主视口不再自动贴底） */
  chatAutoScrollEnabled: boolean;
  /** 会话自动滚动开关变更 */
  onChangeChatAutoScrollEnabled: (next: boolean) => void;
  /** 打开 Skill Creator：新建对话并发送引导消息 */
  onOpenSkillCreator?: () => void | Promise<void>;
  /** 在编辑器中打开工作区内的 SKILL.md（设置里磁盘技能卡片） */
  onOpenWorkspaceSkillFile?: (relPath: string) => void | Promise<void>;
  /** 删除磁盘上的技能目录（SKILL.md 相对路径 + 归属 origin）；成功返回 true */
  onDeleteWorkspaceSkillDisk?: (skillMdRelPath: string, origin: 'user' | 'project') => Promise<boolean>;
  /** 重新扫描磁盘技能（工作区 + 全局） */
  onRefreshDiskSkills?: () => void;
  /** 市场安装完成后刷新宿主全局继承 Skills 列表 */
  onRefreshGlobalSkills?: () => void;
  editorSettings: EditorSettings;
  onChangeEditorSettings: (v: EditorSettings) => void;
  /** 语言切换后立即持久化（与关闭设置页时的全量保存配合） */
  onPersistLanguage?: (locale: AppLocale) => void;
  /** MCP 服务器配置（IDE 专属，洋葱圈外圈可编辑） */
  mcpServers: McpServerConfig[];
  onChangeMcpServers: (servers: McpServerConfig[]) => void;
  mcpStatuses: McpServerStatus[];
  onRefreshMcpStatuses: () => void;
  onStartMcpServer: (id: string) => void;
  onStopMcpServer: (id: string) => void;
  onRestartMcpServer: (id: string) => void;
  /** MCP 启动窗口毫秒数（undefined = 未配置，走后端默认 250ms） */
  mcpStartupTimeoutMs?: number;
  /** MCP 启动窗口变更（undefined 入参表示恢复默认） */
  onChangeMcpStartupTimeoutMs?: (value: number | undefined) => void;
  /** 继承自宿主平台的 server（洋葱圈内圈只读引用 + IDE 级启停） */
  inheritedMcpServers: McpServerConfig[];
  inheritedMcpStatuses: McpServerStatus[];
  inheritedMcpOverrides: Record<string, boolean>;
  onToggleInheritedMcpServer: (id: string, enabled: boolean) => void;
  onRefreshInheritedMcpStatuses: () => void;
  /** MCP 市场安装完成后刷新宿主全局继承 server 列表 */
  onRefreshInheritedMcpServers?: () => void | Promise<void>;
  shell: NonNullable<Window['yunaShell']> | null;
  workspaceOpen: boolean;
  colorMode: AppColorMode;
  onChangeColorMode: (next: AppColorMode, origin?: ThemeTransitionOrigin) => void | Promise<void>;
  /** 当前有效亮/暗，用于外观「恢复默认」与内置主题保持一致 */
  effectiveColorScheme: 'light' | 'dark';
  appearanceSettings: AppAppearanceSettings;
  onChangeAppearanceSettings: (next: AppAppearanceSettings) => void | Promise<void>;
  showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
};
