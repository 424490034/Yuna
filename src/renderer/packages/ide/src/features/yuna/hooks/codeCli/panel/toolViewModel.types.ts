// info 编码 CLI 每工具视图模型类型定义（从 hook 本体拆出保证单文件行数达标）
import type {
  CliGatewaySource,
  CliProviderConfig,
  TerminalInfo,
} from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import type { buildVersionCard } from './versionCard';
import type { ProviderMetaResolver } from './useCliPanelPure';
import type { CodeCliModelMeta } from '../useConfigMetadata';
import type { CodeToolMeta, VersionStatus } from '../types';

// info 视图模型入参
export interface ToolPanelViewModelOptions {
  // info 弹窗挂载容器获取函数（Task 9/10 弹窗 getContainer 预留）
  getContainer?: () => HTMLElement | null;
}

// info 配置面板提交入参
export interface ConfigSubmitInput {
  modelId: string | null;
  config: Record<string, unknown>;
  modelMeta?: {
    modelLabel?: string;
    contextWindow?: number;
    supportsReasoning?: boolean;
    supportsImage?: boolean;
  };
  // info Claude detailed 模式：不写主模型（角色模型写 env）
  noPrimaryModel?: boolean;
  // info 多模态开关值（写入 providerConfig.supportsImage）
  supportsImage?: boolean;
  // info 1M 上下文开关值（写入 providerConfig.maxContext）
  maxContext?: boolean;
  // info 启动参数（写入 providerConfig.parameters，空串表示清空）
  parameters?: string;
}

// info 网关配置提交入参
export interface GatewaySubmitInput {
  modelId: string;
  providerId: string;
  // info 网关来源
  gatewaySource: CliGatewaySource;
  // info 已配置网关 id（configured 模式）
  gatewayId?: string;
  // info 已配置网关裸模型 id（configured 模式）
  gatewayModelId?: string;
  // info 已配置网关模型所属供应商 id（configured 模式）
  gatewayModelProviderId?: string;
  config: Record<string, unknown>;
  modelMeta?: {
    modelLabel?: string;
    contextWindow?: number;
    supportsReasoning?: boolean;
    supportsImage?: boolean;
  };
  // info 多模态开关值（写入 providerConfig.supportsImage）
  supportsImage?: boolean;
  // info 1M 上下文开关值（写入 providerConfig.maxContext）
  maxContext?: boolean;
  // info 启动参数（写入 providerConfig.parameters，空串表示清空）
  parameters?: string;
}

// info 视图模型操作句柄全集
export interface ToolPanelHandlers {
  install: () => void;
  upgrade: (targetVersion?: string) => void;
  remove: () => void;
  start: () => void;
  stop: () => void;
  openWebUi: (() => Promise<void>) | undefined;
  configure: (provider: ProviderAccount) => void;
  toggleCurrent: (provider: ProviderAccount) => Promise<void>;
  reorder: (nextProviders: ProviderAccount[]) => Promise<void>;
  login: () => Promise<void>;
  closeEditing: () => void;
  configSubmit: (input: ConfigSubmitInput) => Promise<void>;
  closeGatewayConfig: () => void;
  gatewaySubmit: (input: GatewaySubmitInput) => Promise<void>;
  closeLaunch: () => void;
  selectFolder: () => Promise<void>;
  selectTerminal: (terminal: string) => Promise<void>;
  launch: () => Promise<void>;
}

// info 视图模型返回值（沿旧 useCliPanel 返回面，per-tool 化）
export interface ToolViewModel {
  // info 工具元信息
  activeMeta: CodeToolMeta;
  // info 版本状态（含 dependents 卸载阻断合并）
  versionStatus: VersionStatus;
  // info 版本卡行为开关
  versionCard: ReturnType<typeof buildVersionCard>;
  // info 是否安装中
  isInstalling: boolean;
  // info 是否升级中
  isUpgrading: boolean;
  // info ACP 开关是否开启
  acpEnabled: boolean;
  // info 切换 ACP 开关
  onToggleAcp: (next: boolean) => Promise<void>;
  // info 是否 provider-less 工具
  isProviderless: boolean;
  // info 当前启用模型展示名
  currentProviderModelName?: string;
  // info 过滤排序后的供应商列表（含虚拟条目）
  supportedProviders: ProviderAccount[];
  // info 当前工具 provider 配置表
  providerConfigs: Record<string, CliProviderConfig>;
  // info 当前启用 provider id
  currentProviderId: string | null;
  // info 解析供应商/模型展示名称
  resolveProviderMeta: ProviderMetaResolver;
  // info 启用/停用操作中的 provider id
  togglingProviderId: string | null;
  // info 配置编辑面板编辑中的供应商
  editingProvider: ProviderAccount | null;
  // info 编辑中供应商的配置
  editingProviderConfig?: CliProviderConfig;
  // info 网关配置面板可见
  gatewayConfigOpen: boolean;
  // info 启动对话框可见
  launchOpen: boolean;
  // info 启动对话框所选模型 id
  launchModelId: string | null;
  // info 启动对话框可选模型
  launchModelOptions: { id: string; name: string }[];
  // info 启动对话框模型选择回调（写入本次启动模型）
  onSelectLaunchModel: (modelId: string) => void;
  // info 连接对账不一致警示数据
  connectionMismatch: { currentModel: string; onDiskModel: string | null } | null;
  // info 连接对账手动刷新
  mismatchRefresh: () => void;
  // info Claude own-login 登录状态
  claudeLoginStatus: boolean | null;
  // info 归属当前工具的安装/升级错误
  currentInstallError?: string;
  // info 模型目录
  models: CodeCliModelMeta[];
  // info 生成按供应商过滤模型的函数
  makeModelFilter: (providerId: string) => (model: CodeCliModelMeta) => boolean;
  // info 模型目录加载中
  modelsLoading: boolean;
  // info 可用终端列表
  terminals: TerminalInfo[];
  // info 工作目录
  directory?: string;
  // info 所选终端
  selectedTerminal?: string;
  // info 操作句柄全集
  handlers: ToolPanelHandlers;
}

