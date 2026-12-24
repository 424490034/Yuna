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

// info 汇总网关全部供应商模型（按优先级排序、按「供应商+模型」地址去重）
// info value 为 providerId:modelId 地址型 id：同模型多供应商各成一项不再被按模型名去重吞掉
export function collectGatewayModelOptions(
  gateway: LocalModelGatewayView,
  localModels: readonly { id: string; name: string }[] = [],
): GatewayModelOption[] {
  const ordered = [...gateway.providers].sort(
    (left, right) => left.priority - right.priority,
  );
  const seen = new Set<string>();
  const options: GatewayModelOption[] = [];
  for (const provider of ordered) {
    for (const model of provider.models) {
      const address = `${provider.providerId}:${model.modelId}`;
      if (seen.has(address)) continue;
      seen.add(address);
      options.push({
        value: address,
        label: `${model.modelLabel} · ${provider.providerLabel}`,
        modelId: model.modelId,
        modelLabel: model.modelLabel,
        providerId: provider.providerId,
        providerLabel: provider.providerLabel,
      });
    }
  }
  // 本地模型库目录：以 local-llm:<modelId> 地址直达网关的本地模型适配分支
  for (const local of localModels) {
    const address = `local-llm:${local.id}`;
    if (seen.has(address)) continue;
    seen.add(address);
    options.push({
      value: address,
      label: `${local.name} · 本地模型`,
      modelId: local.id,
      modelLabel: local.name,
      providerId: 'local-llm',
      providerLabel: '本地模型',
    });
  }
  return options;
}

// info 按选项值（providerId:modelId 地址）查找
export function findGatewayModelOption(
  options: readonly GatewayModelOption[],
  value: string | null | undefined,
): GatewayModelOption | undefined {
  if (!value) return undefined;
  return options.find((option) => option.value === value);
}
