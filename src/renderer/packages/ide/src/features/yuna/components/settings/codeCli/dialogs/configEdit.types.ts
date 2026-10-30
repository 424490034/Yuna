// info 配置编辑弹窗类型定义（Claude 模式 / 模型元信息 / 提交参数 / 弹窗接口）
import type { CliProviderConfig } from '../../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../types/codeCli';

// info Claude 模型模式（common 主模型 / detailed 角色模型）
export type ClaudeModelMode = 'common' | 'detailed';

// info 模型元信息（模型选择器下拉项，来源模型目录）
export interface ConfigEditModelMeta {
  // info 模型 id（provider/model 格式）
  id: string;
  // info 模型显示名
  name: string;
  // info 归属供应商 id
  providerId: string;
  // info 模型类型（网关目录透传，非对话模型已由 modelFilter 排除）
  type?: string;
  // info 上下文窗口（提交时透传 modelMeta）
  contextWindow?: number;
  // info 是否支持推理（提交时透传 modelMeta）
  supportsReasoning?: boolean;
  // info 是否支持图像输入（提交时透传 modelMeta）
  supportsImage?: boolean;
}

// info 提交参数
export interface ConfigEditSubmitInput {
  // info 主模型 id（detailed 模式为 null，不写主模型）
  modelId: string | null;
  // info 工具参数配置对象
  config: Record<string, unknown>;
  // info Claude detailed 模式：不写主模型（角色模型写 env）
  noPrimaryModel?: boolean;
  // info 模型元数据（模型目录透传，后端写入 modelLabel/contextWindow/reasoning/image）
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

// info 配置编辑弹窗接口
export interface ConfigEditDialogProps {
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
  // info 弹窗挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}
