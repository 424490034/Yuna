// info 编码 CLI 已配置网关选项：按工具协议过滤网关并汇总网关模型

import type { LocalModelGatewayView } from '../../../../../../../../../shared/ide/localModelGateway';
import { isGatewayProtocolCompatibleWithCli } from '../../../../../../../../../shared/ide/codeCliGatewayProtocols';

// info 判断网关协议是否与工具兼容
export function isGatewayCompatibleWithTool(
  toolId: string,
  gateway: LocalModelGatewayView,
): boolean {
  return isGatewayProtocolCompatibleWithCli(toolId, gateway.protocol);
}

// info 过滤出运行中且协议兼容的网关
export function filterRunningGatewaysForTool(
  toolId: string,
  gateways: readonly LocalModelGatewayView[],
): LocalModelGatewayView[] {
  return gateways.filter(
    (gateway) => gateway.status.running && isGatewayCompatibleWithTool(toolId, gateway),
  );
}

// info 网关模型选项
export interface GatewayModelOption {
  // info 选项值（裸模型 id）
  value: string;
  // info 展示文案（模型名 · 供应商标识）
  label: string;
  // info 裸模型 id
  modelId: string;
  // info 模型展示名
  modelLabel: string;
  // info 模型所属供应商 id
  providerId: string;
  // info 模型所属供应商展示名
  providerLabel: string;
}

// info 汇总网关全部供应商模型（按优先级排序、按模型 id 去重）
export function collectGatewayModelOptions(
  gateway: LocalModelGatewayView,
): GatewayModelOption[] {
  const ordered = [...gateway.providers].sort(
    (left, right) => left.priority - right.priority,
  );
  const seen = new Set<string>();
  const options: GatewayModelOption[] = [];
  for (const provider of ordered) {
    for (const model of provider.models) {
      if (seen.has(model.modelId)) continue;
      seen.add(model.modelId);
      options.push({
        value: model.modelId,
        label: `${model.modelLabel} · ${provider.providerLabel}`,
        modelId: model.modelId,
        modelLabel: model.modelLabel,
        providerId: provider.providerId,
        providerLabel: provider.providerLabel,
      });
    }
  }
  return options;
}

// info 按模型 id 查找选项
export function findGatewayModelOption(
  options: readonly GatewayModelOption[],
  modelId: string | null | undefined,
): GatewayModelOption | undefined {
  if (!modelId) return undefined;
  return options.find((option) => option.modelId === modelId);
}
