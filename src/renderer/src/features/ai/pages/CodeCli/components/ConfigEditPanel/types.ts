// info 配置编辑面板类型定义（Claude 模式 / 模型元信息 / 提交参数 / 面板接口）
import type { CliProviderConfig } from '../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../openclaw/lib/providers';

// info Claude 模型模式（common 主模型 / detailed 角色模型）
export type ClaudeModelMode = 'common' | 'detailed';

// info 模型元信息（模型选择器下拉项，来源 useConfigMetadata.models）
export interface ConfigEditModelMeta {
  id: string;
  name: string;
  providerId: string;
  // info 模型类型（网关目录透传，非对话模型已由 makeModelFilter 排除）
  type?: string;
  // info 上下文窗口（提交时透传 modelMeta）
  contextWindow?: number;
  // info 是否支持推理（提交时透传 modelMeta）
  supportsReasoning?: boolean;
  // info 是否支持图像输入（提交时透传 modelMeta，Pi input 数组标记）
  supportsImage?: boolean;
}

// info 提交参数
export interface ConfigEditSubmitInput {
  // info 主模型 id（detailed 模式为 null，不写主模型）
  modelId: string | null;
  config: Record<string, unknown>;
  // info Claude detailed 模式：不写主模型（角色模型写 env）
  noPrimaryModel?: boolean;
  // info 模型元数据（模型目录透传，后端写入 modelLabel/contextWindow/reasoning/image）
  modelMeta?: { modelLabel?: string; contextWindow?: number; supportsReasoning?: boolean; supportsImage?: boolean };
  // info 多模态（图片输入）开关（显式值随 partial 落入 providerConfig.supportsImage）
  supportsImage?: boolean;
  // info 1M 上下文开关（true 时 modelMeta.contextWindow 提升至不低于 CLI_MAX_CONTEXT_TOKENS）
  maxContext?: boolean;
  // info 启动参数（trim 后随 partial 落入 providerConfig.parameters，空串表示清空）
  parameters?: string;
}

// info 配置编辑面板接口
export interface ConfigEditPanelProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 工具名称
  toolName: string;
  // info 当前 CLI 工具（工具参数表单按工具渲染）
  cliTool: string;
  // info 正在编辑的供应商
  provider: ProviderAccount | null;
  // info 该供应商已有配置
  providerConfig?: CliProviderConfig;
  // info 模型列表（全量）
  models: ConfigEditModelMeta[];
  // info 模型过滤函数（按供应商生成过滤条件）
  modelFilter: (providerId: string) => (model: ConfigEditModelMeta) => boolean;
  // info 模型列表加载中
  isModelsLoading: boolean;
  // info 提交回调（上层负责持久化 + 写配置文件）
  onSubmit: (input: ConfigEditSubmitInput) => Promise<void> | void;
  // info foreign 模式：磁盘配置与面板所选连接不一致，锁定工具参数编辑（raw/模型选择不受影响）
  foreignLocked?: boolean;
}
