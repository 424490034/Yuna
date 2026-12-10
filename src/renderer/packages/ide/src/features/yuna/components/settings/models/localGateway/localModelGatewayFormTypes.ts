// info 本地模型网关表单类型：编辑草稿与提交值

import type {
  LocalModelGatewayFailoverConfig,
  LocalModelGatewayMode,
  LocalModelGatewayProtocol,
  LocalModelGatewayProviderBinding,
  LocalModelGatewayProviderIdentity,
} from '../../../../../../../../../../shared/ide/localModelGateway';

// info 模型绑定编辑项（模型 id + 提供商标识 + 会话头默认填充）
export interface LocalModelGatewayModelFormValue {
  // info 允许模型 id
  modelId?: string;
  // info 提供商标识（缺省 default = 不注入身份头）
  providerIdentity?: LocalModelGatewayProviderIdentity;
  // info 会话头默认填充开关（仅 opencode-go 消费；缺省 true，显式 false 表示关闭填充）
  identityFillSession?: boolean;
}

// info 供应商编辑草稿
export interface LocalModelGatewayProviderFormValue {
  // info 底层供应商账户 id
  providerId?: string;
  // info 优先级（越小越优先）
  priority?: number;
  // info 允许模型绑定列表（含 per-model 提供商标识）
  modelBindings?: LocalModelGatewayModelFormValue[];
}

// info 表单值
export interface LocalModelGatewayFormValues {
  // info 网关名称
  name?: string;
  // info 单/多供应商模式
  mode: LocalModelGatewayMode;
  // info 供应商分组
  providers: LocalModelGatewayProviderFormValue[];
  // info 提供商标识（网关级全局配置，写入全部模型绑定；default = 不注入身份头）
  providerIdentity: LocalModelGatewayProviderIdentity;
  // info 会话头默认填充开关（仅 opencode-go 消费；缺省 true，显式 false 表示关闭填充）
  identityFillSession: boolean;
  // info 连续错误阈值
  errorThreshold: number;
  // info 冷却时间（秒）
  cooldownSeconds: number;
  // info 降级时禁用供应商
  disableProviderOnFailover: boolean;
  // info 入站协议
  protocol: LocalModelGatewayProtocol;
  // info 是否允许局域网访问
  lanEnabled: boolean;
}

// info 提交值
export interface LocalModelGatewaySubmitValues {
  // info 网关名称
  name: string;
  // info 配置模式
  mode: LocalModelGatewayMode;
  // info 归一化供应商绑定
  providers: LocalModelGatewayProviderBinding[];
  // info 降级参数
  failover: LocalModelGatewayFailoverConfig;
  // info 入站协议
  protocol: LocalModelGatewayProtocol;
  // info 是否允许局域网访问
  lanEnabled: boolean;
}
