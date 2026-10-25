// info 网关协议适配器注册表 — 按请求协议选择统一转换器
// info 请求侧用于解析原始请求体，响应侧用于生成协议一致的错误信封
import type {
  IMessageConverter,
  ISseFormatter,
  IStreamAdapter,
  ProtocolType,
} from './types';
import { AnthropicCompatAdapter } from './anthropic/AnthropicCompatAdapter';
import { OpenAICompatAdapter } from './openai/OpenAICompatAdapter';
import { OpenAIResponsesAdapter } from './openai/OpenAIResponsesAdapter';

// info 网关支持的协议标识（openai-responses 为 Responses 方言）
export type GatewayProtocol = ProtocolType | 'openai-responses';

// info 网关协议适配器契约
export interface GatewayProtocolAdapter extends IMessageConverter, IStreamAdapter, ISseFormatter {
  // info 协议标识
  readonly protocol: GatewayProtocol;
}

// info 协议适配器实例表
const adapterTable: Record<GatewayProtocol, GatewayProtocolAdapter> = {
  anthropic: new AnthropicCompatAdapter(),
  openai: new OpenAICompatAdapter(),
  'openai-responses': new OpenAIResponsesAdapter(),
};

// info 判断字符串是否为受支持的网关协议
export function isGatewayProtocol(value: string): value is GatewayProtocol {
  return value === 'anthropic' || value === 'openai' || value === 'openai-responses';
}

// info 按协议解析适配器 — 未识别协议返回 undefined（由调用方回退既有链路）
export function resolveProtocolAdapter(
  protocol: string,
): GatewayProtocolAdapter | undefined {
  return isGatewayProtocol(protocol) ? adapterTable[protocol] : undefined;
}

// info 获取全部协议适配器（诊断/枚举用）
export function listProtocolAdapters(): GatewayProtocolAdapter[] {
  return Object.values(adapterTable);
}
