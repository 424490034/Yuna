// info 编码 CLI 配置前端 API hooks（per-tool map 新结构；全部走 nodeServer POST 通道）
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type {
  CliConnectionAuditResult,
  CliGatewaySource,
  CodeCliConfigs,
  CodeCliDoctorReport,
  LaunchToolInput,
  TerminalInfo,
} from '../vendor/shared/types/codeCli';
import type {
  DoctorFixResult,
  DoctorRunResult,
  DoctorState,
  DoctorTier,
} from '../vendor/shared/types/doctor';

// info 配置写入入参（形状与后端 WriteConfigInput 一致）
export interface WriteCliConfigInput {
  toolId: string;
  providerId?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  config?: Record<string, unknown>;
  // info 模型元数据（模型目录透传，后端写入 modelLabel/contextWindow/reasoning/image）
  modelMeta?: {
    modelLabel?: string;
    contextWindow?: number;
    supportsReasoning?: boolean;
    supportsImage?: boolean;
  };
  // info 网关模式：baseUrl/apiKey 指向本地网关，真实 key 不落盘
  gateway?: boolean;
  // info 网关来源（缺省 builtin）；configured 时使用已配置本地模型网关
  gatewaySource?: CliGatewaySource;
  // info 已配置本地模型网关 id（仅 configured 模式）
  gatewayId?: string;
  // info 已配置网关裸模型 id（仅 configured 模式）
  gatewayModelId?: string;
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

// info 安装/升级请求超时（略大于后端 mise 安装超时 15min）：
// info axios 实例默认 30s 超时会在后端未完成时提前断开，造成"前端报错 + 后端继续安装"的卡死状态，
// info 此处按后端上限放宽，保证请求能等到安装真实完成/失败后再结算
const CODE_CLI_INSTALL_TIMEOUT_MS = 960_000;

/** 获取编码 CLI 配置（手动全量：含系统探测/回填，供进入面板后延迟刷新，避免首屏阻塞） */
export const useGetCodeCliConfigsFull = () =>
  useRequest<{ data: CodeCliConfigs }>(
    {
      url: NodeIPCServerUrl.CodeCliGetConfig,
      method: 'post',
    },
    { manual: true },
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
export const useGetCodeCliVersion = () =>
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

/** 启动 CLI 工具 */
export const useLaunchCodeCliTool = () =>
  useRequest<{ data: { success: boolean; message?: string } }, LaunchToolInput>(
    {
      url: NodeIPCServerUrl.CodeCliLaunchTool,
      method: 'post',
    },
    { manual: true },
  );

/** 写入 CLI 配置文件 */
export const useWriteCodeCliConfigFile = () =>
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

/** 执行编程 CLI 域诊断（托管工具健康 + Claude 登录态），结论供设置页提示 */
export const useCodeCliDiagnose = () =>
  useRequest<{ data: CodeCliDoctorReport }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliDiagnose,
      method: 'post',
    },
    { manual: true },
  );

/** 启动一次诊断引擎运行（quick 快扫 / live 深扫） */
export const useDoctorRun = () =>
  useRequest<{ data: DoctorRunResult }, { tier?: DoctorTier }>(
    {
      url: NodeIPCServerUrl.DoctorRun,
      method: 'post',
    },
    { manual: true },
  );

/** 轮询诊断状态机（运行期间渲染层定时读取进度） */
export const useDoctorState = () =>
  useRequest<{ data: DoctorState }, undefined>(
    {
      url: NodeIPCServerUrl.DoctorState,
      method: 'post',
    },
    { manual: true },
  );

/** 执行诊断修复（服务层三重防护：runId 绑定 / TTL / 修复前后复探） */
export const useDoctorFix = () =>
  useRequest<{ data: DoctorFixResult }, { runId: string; checkId: string; fixId: string; target?: string }>(
    {
      url: NodeIPCServerUrl.DoctorFix,
      method: 'post',
    },
    { manual: true },
  );

/** 取消进行中的诊断 */
export const useDoctorCancel = () =>
  useRequest<{ data: { status: 'canceled' | 'not_running' } }, { runId: string }>(
    {
      url: NodeIPCServerUrl.DoctorCancel,
      method: 'post',
    },
    { manual: true },
  );
