// info 本地模型网关表单类型：编辑草稿与提交值

import type {
  LocalModelGatewayFailoverConfig,
  LocalModelGatewayMode,
  LocalModelGatewayProtocol,
  LocalModelGatewayProviderBinding,
} from '../../../../../../../../../../shared/ide/localModelGateway';

// info 供应商编辑草稿
export interface LocalModelGatewayProviderFormValue {
  // info 底层供应商账户 id
  providerId?: string;
  // info 优先级（越小越优先）
  priority?: number;
  // info 允许模型 id 列表
  modelIds?: string[];
}

// info 表单值
export interface LocalModelGatewayFormValues {
  // info 网关名称
  name?: string;
  // info 单/多供应商模式
  mode: LocalModelGatewayMode;
  // info 供应商分组
  providers: LocalModelGatewayProviderFormValue[];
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
