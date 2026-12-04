// info 本地网关配置弹窗类型定义（提交入参与组件 Props）

import type {
  CliGatewaySource,
  CliProviderConfig,
} from '../../../../../../../../../../shared/types/codeCli';
import type { LocalModelGatewayView } from '../../../../../../../../../../shared/ide/localModelGateway';
import type { ProviderAccount } from '../../../../types/codeCli';
import type { ConfigEditModelMeta } from './configEdit.types';

// info 提交参数
export interface GatewayConfigSubmitInput {
  // info 所选模型 id（目录格式 provider/model）
  modelId: string;
  // info 底层供应商 id
  providerId: string;
  // info 网关来源
  gatewaySource: CliGatewaySource;
  // info 已配置网关 id（configured 模式）
  gatewayId?: string;
  // info 已配置网关裸模型 id（configured 模式）
  gatewayModelId?: string;
  // info 已配置网关模型所属供应商 id（configured 模式）
  gatewayModelProviderId?: string;
  // info 网关配置对象
  config: Record<string, unknown>;
  // info 模型元数据（目录透传）
  modelMeta?: {
    modelLabel?: string;
    contextWindow?: number;
    supportsReasoning?: boolean;
    supportsImage?: boolean;
  };
  // info 多模态开关值
  supportsImage?: boolean;
  // info 1M 上下文开关值
  maxContext?: boolean;
  // info 启动参数
  parameters?: string;
}

// info 网关配置弹窗 Props
export interface GatewayConfigDialogProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 工具名称
  toolName: string;
  // info 候选底层供应商（内置网关模式）
  providers: ProviderAccount[];
  // info 网关已有配置
  providerConfig?: CliProviderConfig;
  // info 模型列表（全量）
  models: ConfigEditModelMeta[];
  // info 模型过滤函数
  modelFilter: (providerId: string) => (model: ConfigEditModelMeta) => boolean;
  // info 模型列表加载中
  isModelsLoading: boolean;
  // info 运行中且协议兼容的已配置网关
  gateways: LocalModelGatewayView[];
  // info 已配置网关列表加载中
  gatewaysLoading: boolean;
  // info 提交回调
  onSubmit: (input: GatewayConfigSubmitInput) => Promise<void> | void;
  // info 弹窗挂载容器
  containerEl?: HTMLElement | null;
}
