// info 编码 CLI 配置前端 API hooks
// info 新结构（per-tool map，CodeCli UI）与旧结构（tools 数组，旧页面迁移过渡）并存
import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';
import type {
  CliToolConfig,
  CodeCliStoreConfig,
  CodeCliConfigs,
  CliProviderConfig,
  CodeCliToolState,
  TerminalInfo,
  LaunchToolInput,
  ResolvedProviderConfig,
  CliConnectionAuditResult,
  DeepSeekHarnessStartInput,
  DeepSeekHarnessStatusResult,
  HermesDashboardStatusResult,
} from '../../../../shared/types/codeCli';

// info 重新导出共享类型（旧结构，T12 删除旧页面后清理）
export type { CliToolConfig, CodeCliStoreConfig };

// info 重新导出共享类型（新结构，CodeCli UI 使用）
export type {
  CodeCliConfigs,
  CliProviderConfig,
  CodeCliToolState,
  TerminalInfo,
  LaunchToolInput,
  ResolvedProviderConfig,
  CliConnectionAuditResult,
};

// info 安装/升级请求超时（略大于后端 mise 安装超时 15min）：
// info axios 实例默认 30s 超时会在后端未完成时提前断开，造成"前端报错 + 后端继续安装"的卡死状态，
// info 此处按后端上限放宽，保证请求能等到安装真实完成/失败后再结算
const CODE_CLI_INSTALL_TIMEOUT_MS = 960_000;

// info 配置写入入参（与后端 WriteConfigInput 对齐）
export interface WriteCliConfigInput {
  toolId: string;
  providerId?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  config?: Record<string, unknown>;
  // info 模型元数据（模型目录透传，后端写入 modelLabel/contextWindow/reasoning）
  modelMeta?: { modelLabel?: string; contextWindow?: number; supportsReasoning?: boolean };
  // info 网关模式：baseUrl/apiKey 指向本地网关，真实 key 不落盘，model 转 providerId:model 地址格式
  gateway?: boolean;
  // info own-login：CLI 使用自身登录态，仅写入工具参数，剥离受管凭证/模型键
  ownLogin?: boolean;
  // info raw 多文件原样写回（仅允许受管目标路径）
  rawWrite?: boolean;
  files?: { target: string; content: string }[];
  // info Claude detailed 模式：不写主模型，角色模型写 env（区别于 model:undefined 的"未传"）
  noPrimaryModel?: boolean;
}

// info 读取磁盘配置文件返回项
export interface CliConfigFileEntry {
  target: string;
  content: string | null;
}

/** 获取编码 CLI 配置（旧结构，T12 清理） */
export const useCodeCliConfig = () =>
  useRequest<{ data: CodeCliStoreConfig }>(
    {
      url: NodeIPCServerUrl.CodeCliGetConfig,
      method: 'post',
    },
    { manual: false },
  );

/** 保存编码 CLI 配置（旧结构，T12 清理） */
export const useSaveCodeCliConfig = () =>
  useRequest<{ data: { ok: boolean } }, CodeCliStoreConfig>(
    {
      url: NodeIPCServerUrl.CodeCliSaveConfig,
      method: 'post',
    },
    { manual: true },
  );

/** 获取编码 CLI 配置（per-tool map 新结构） */
export const useGetCodeCliConfigs = () =>
  useRequest<{ data: CodeCliConfigs }>(
    {
      url: NodeIPCServerUrl.CodeCliGetConfig,
      method: 'post',
    },
    { manual: false },
  );

/** 轻量获取编码 CLI 配置（仅 store 快照，无系统探测；供面板活跃期轮询） */
export const useGetCodeCliConfigsLite = () =>
  useRequest<{ data: CodeCliConfigs }>(
    {
      url: NodeIPCServerUrl.CodeCliGetConfigLite,
      method: 'post',
    },
    { manual: true },
  );

/** 保存编码 CLI 配置（全量覆盖） */
export const useSaveCodeCliConfigs = () =>
  useRequest<{ data: { ok: boolean } }, CodeCliConfigs>(
    {
      url: NodeIPCServerUrl.CodeCliSaveConfig,
      method: 'post',
    },
    { manual: true },
  );

/** 安装工具 */
export const useInstallCodeCliTool = () =>
  useRequest<{ data: { ok: boolean; message?: string; version?: string } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliInstallTool,
      method: 'post',
      // info 安装长超时：等待后端 mise 安装真实完成/失败，避免 30s 提前断开造成卡死态
      timeout: CODE_CLI_INSTALL_TIMEOUT_MS,
    },
    { manual: true },
  );

/** 升级工具（支持指定版本定向升级；未传则重装 latest） */
export const useUpgradeCodeCliTool = () =>
  useRequest<
    { data: { ok: boolean; message?: string; version?: string } },
    { toolId: string; targetVersion?: string }
  >(
    {
      url: NodeIPCServerUrl.CodeCliUpgradeTool,
      method: 'post',
      // info 升级长超时：与安装一致，等待后端 mise 升级真实完成/失败后再结算
      timeout: CODE_CLI_INSTALL_TIMEOUT_MS,
    },
    { manual: true },
  );

/** 移除工具 */
export const useRemoveCodeCliTool = () =>
  useRequest<{ data: { ok: boolean; message?: string } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliRemoveTool,
      method: 'post',
    },
    { manual: true },
  );

/** 检测已安装版本 */
export const useCheckCodeCliVersion = () =>
  useRequest<{ data: { version: string | null } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliCheckVersion,
      method: 'post',
    },
    { manual: true },
  );

/** 获取 npm 最新版本 */
export const useGetLatestCodeCliVersion = () =>
  useRequest<{ data: { version: string | null } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliGetLatestVersion,
      method: 'post',
    },
    // info autoCancel 关闭：面板对多工具顺序查询时，新请求不得取消上一个未完成请求，
    // info 否则慢网络下前一请求被取消、fetch 返回 undefined（axios-hooks 自动取消默认开启）
    { manual: true, autoCancel: false },
  );

/** 获取可用终端列表 */
export const useGetAvailableTerminals = () =>
  useRequest<{ data: { terminals: TerminalInfo[] } }>(
    {
      url: NodeIPCServerUrl.CodeCliGetAvailableTerminals,
      method: 'post',
    },
    { manual: false },
  );

// info 构建终端内启动编码 CLI 的命令结果（与后端 terminalSwitch.CodeCliTerminalOrder 对齐）
export interface CodeCliTerminalOrderResult {
  // info 完整命令串（含 env 赋值，新窗口 EncodedCommand 等无 env 注入场景使用）
  order: string;
  // info 工具展示名（菜单标题）
  title: string;
  // info 完整执行环境（应用内终端创建时注入 pty 进程，避免长命令回显）
  env?: Record<string, string>;
  // info 短启动命令（env 注入后仅执行工具启动）
  execOrder?: string;
}

/** 构建终端内启动编码 CLI 的命令串（供应用内终端右键菜单切换使用） */
export const useBuildCodeCliTerminalOrder = () =>
  useRequest<{ data: CodeCliTerminalOrderResult | null }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.TerminalCodeCliBuildOrder,
      method: 'post',
    },
    { manual: true },
  );

/** 启动 CLI 工具 */
export const useLaunchCodeCliTool = () =>
  useRequest<{ data: { success: boolean; message?: string } }, LaunchToolInput>(
    {
      url: NodeIPCServerUrl.CodeCliLaunchTool,
      method: 'post',
    },
    { manual: true },
  );

/** 解析 Provider 配置 */
export const useResolveProvider = () =>
  useRequest<{ data: ResolvedProviderConfig | null }, { providerId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliResolveProvider,
      method: 'post',
    },
    { manual: true },
  );

/** 写入 CLI 配置文件 */
export const useWriteCodeCliConfig = () =>
  useRequest<{ data: { success: boolean; message?: string } }, WriteCliConfigInput>(
    {
      url: NodeIPCServerUrl.CodeCliWriteConfigFiles,
      method: 'post',
    },
    { manual: true },
  );

/** 读取磁盘上已生成的配置文件 */
export const useReadCodeCliConfigFiles = () =>
  useRequest<{ data: { files: CliConfigFileEntry[] } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliReadConfigFiles,
      method: 'post',
    },
    { manual: true },
  );

/** 清除平台受管配置片段 */
export const useClearCodeCliConfig = () =>
  useRequest<{ data: { success: boolean; message?: string } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliClearConfig,
      method: 'post',
    },
    { manual: true },
  );

/** 连接对账（磁盘配置 vs 面板所选连接） */
export const useGetCliConnection = () =>
  useRequest<{ data: CliConnectionAuditResult }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliGetConnection,
      method: 'post',
    },
    { manual: true },
  );

/** Claude OAuth 登录状态探测（只读不取值） */
export const useCheckClaudeLogin = () =>
  useRequest<{ data: { loggedIn: boolean; source: 'keychain' | 'file' | 'none' } }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliCheckClaudeLogin,
      method: 'post',
    },
    { manual: true },
  );

// ====== DeepSeek Harness（DSH）托管服务 ======

/** 启动 DSH Web 服务（gateway/direct 双模式，成功返回可用 URL） */
export const useStartDeepSeekHarness = () =>
  useRequest<{ data: { success: boolean; url?: string; message?: string } }, DeepSeekHarnessStartInput>(
    {
      url: NodeIPCServerUrl.CodeCliDeepSeekHarnessStart,
      method: 'post',
    },
    { manual: true },
  );

/** 停止 DSH Web 服务（幂等） */
export const useStopDeepSeekHarness = () =>
  useRequest<{ data: { ok: boolean } }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliDeepSeekHarnessStop,
      method: 'post',
    },
    { manual: true },
  );

/** 查询 DSH 运行状态（渲染层 5s 轮询） */
export const useGetDeepSeekHarnessStatus = () =>
  useRequest<{ data: DeepSeekHarnessStatusResult }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliDeepSeekHarnessGetStatus,
      method: 'post',
    },
    { manual: true },
  );

// ====== Hermes Dashboard 托管服务 ======

/** 启动 Hermes Dashboard（使用 ~/.hermes 默认配置，成功返回可用 URL） */
export const useStartHermesDashboard = () =>
  useRequest<
    {
      data: {
        success: boolean;
        url?: string;
        reason?: string;
        message?: string;
      };
    },
    undefined
  >(
    {
      url: NodeIPCServerUrl.CodeCliHermesDashboardStart,
      method: 'post',
    },
    { manual: true },
  );

/** 停止 Hermes Dashboard（幂等） */
export const useStopHermesDashboard = () =>
  useRequest<{ data: { ok: boolean } }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliHermesDashboardStop,
      method: 'post',
    },
    { manual: true },
  );

/** 查询 Hermes Dashboard 运行状态（渲染层 5s 轮询） */
export const useGetHermesDashboardStatus = () =>
  useRequest<{ data: HermesDashboardStatusResult }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliHermesDashboardGetStatus,
      method: 'post',
    },
    { manual: true },
  );

/** 在系统默认浏览器中打开外部链接（DSH Web UI 打开通道） */
export const useOpenExternal = () =>
  useRequest<{ data: { success: boolean; error?: string } }, { url: string }>(
    {
      url: NodeIPCServerUrl.OpenClawWebBrowserOpenExternal,
      method: 'post',
    },
    { manual: true },
  );
