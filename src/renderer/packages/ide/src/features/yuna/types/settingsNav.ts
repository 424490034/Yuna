/** 设置页导航类型与常量（设置 UI 面板在后续 change 迁移，此处仅保留类型契约） */
import type { UserModelEntry, UserLlmProvider } from '../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../utils/providerIdentitySettings';
import type { GlobalProxySettings, ProviderProxyOverride } from '../../../../../../../shared/ide/proxySettings';
import type { AgentCustomization, RoleModelSettings, TeamSettings } from '../types/agentSettingsTypes';
import type { BotIntegrationConfig } from '../types/botSettingsTypes';
import type { EditorSettings } from '../components/editor/EditorSettingsPanel';
import type { AppColorMode, ThemeTransitionOrigin } from '../utils/colorMode';
import type { McpServerConfig, McpServerStatus } from '../types/mcpTypes';
import type { AppLocale } from '../i18n';
import type { AppAppearanceSettings } from '../utils/appearanceSettings';
import type { CapabilitySettings } from '../../../../../../../shared/ide/capabilitySettings';
import type { StartupWindowPreference } from '../utils/preferencesSettings';

/** 设置页导航 id */
export type SettingsNavId =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'search'
  | 'plan'
  | 'team'
  | 'bots'
  | 'agents'
  | 'models'
  | 'codeCli'
  | 'plugins'
  | 'languageServers'
  | 'prompts'
  | 'rules'
  | 'tools'
  | 'indexing'
  | 'autoUpdate'
  | 'browser'
  | 'diagnostics';

/** 与 `app:requestOpenSettings` 白名单及侧栏顺序保持一致，供运行时校验导航 id */
export const ALL_SETTINGS_NAV_IDS: SettingsNavId[] = [
  'general',
  'appearance',
  'editor',
  'search',
  'models',
  'codeCli',
  'plugins',
  'languageServers',
  'prompts',
  'agents',
  'bots',
  'rules',
  'indexing',
  'autoUpdate',
  'browser',
  'tools',
  'plan',
  'team',
  'diagnostics',
];

/** 设置页属性（设置 UI 面板迁移前仅作为类型契约使用） */
export type SettingsPageProps = {
  onClose: () => void;
  initialNav: SettingsNavId;
  defaultModel: string;
  modelProviders: UserLlmProvider[];
  modelEntries: UserModelEntry[];
  providerIdentity: ProviderIdentitySettings;
  /** 平台（openclaw）只读提供商的身份预设覆盖层（key=ocp-<账户id>；本地提供商覆盖存 providers 内） */
  providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
  /** 平台（openclaw）只读提供商的代理覆盖层（key=ocp-<账户id>；本地提供商代理存 providers 内） */
  providerProxyOverrides?: Record<string, ProviderProxyOverride>;
  /** 全局网络代理设置（通用面板持久化域：proxySettings） */
  globalProxy: GlobalProxySettings;
  /** 全局代理设置变更 */
  onChangeGlobalProxy: (next: GlobalProxySettings) => void;
  onChangeModelProviders: (providers: UserLlmProvider[]) => void;
  onChangeModelEntries: (entries: UserModelEntry[]) => void;
  onChangeProviderIdentity: (next: ProviderIdentitySettings) => void;
  /** 平台提供商身份覆盖写入：next=undefined 表示删除覆盖（回退全局） */
  onChangeProviderIdentityOverride?: (providerId: string, next: ProviderIdentitySettings | undefined) => void;
  /** 平台提供商代理覆盖写入：next=undefined 表示删除覆盖（回退全局/直连语义由 mode 决定） */
  onChangeProviderProxyOverride?: (providerId: string, next: ProviderProxyOverride | undefined) => void;
  onPickDefaultModel: (id: string) => void;
  agentCustomization: AgentCustomization;
  onChangeAgentCustomization: (v: AgentCustomization) => void;
  teamSettings: TeamSettings;
  onChangeTeamSettings: (v: TeamSettings) => void;
  /** 辅助角色模型（标题/记忆/摘要各自指定模型条目；空 = 继承会话模型） */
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
