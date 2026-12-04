// info 编码 CLI 已配置网关选项纯函数单测

import type { LocalModelGatewayView } from '../../../../../../../../../../shared/ide/localModelGateway';
import { CodeCli } from '../../../../../../../../../../shared/types/codeCli';
import {
  collectGatewayModelOptions,
  filterRunningGatewaysForTool,
} from '../gatewayOptions';

// info 构造网关视图（仅填用例所需字段）
function makeGateway(
  partial: Pick<LocalModelGatewayView, 'id' | 'protocol'> & {
    running?: boolean;
    providers?: LocalModelGatewayView['providers'];
  },
): LocalModelGatewayView {
  return {
    id: partial.id,
    name: partial.id,
    mode: 'single',
    providers: partial.providers ?? [],
    failover: {
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    },
    protocol: partial.protocol,
    lanEnabled: false,
    apiKey: 'key',
    port: 23400,
    enabled: true,
    visibleHosts: [],
    createdAt: 0,
    updatedAt: 0,
    availableHosts: [],
    status: {
      running: partial.running ?? true,
      starting: false,
      providers: {},
    },
  };
}

// info 协议过滤
describe('filterRunningGatewaysForTool', () => {
  it('keeps only running gateways with a compatible protocol', () => {
    const gateways = [
      makeGateway({ id: 'a', protocol: 'anthropic-messages' }),
      makeGateway({ id: 'b', protocol: 'openai-chat' }),
      makeGateway({ id: 'c', protocol: 'anthropic-messages', running: false }),
    ];
    expect(filterRunningGatewaysForTool(CodeCli.CLAUDE_CODE, gateways).map((g) => g.id)).toEqual([
      'a',
    ]);
    expect(filterRunningGatewaysForTool(CodeCli.PI, gateways).map((g) => g.id)).toEqual([
      'a',
      'b',
    ]);
  });
});

// info 模型并集
describe('collectGatewayModelOptions', () => {
  it('orders by priority and dedupes model ids', () => {
    const gateway = makeGateway({
      id: 'g1',
      protocol: 'anthropic-messages',
      providers: [
        {
          providerId: 'provider-b',
          providerLabel: 'B',
          priority: 2,
          models: [
            { modelId: 'm1', modelLabel: 'M1-dup' },
            { modelId: 'm2', modelLabel: 'M2' },
          ],
        },
        {
          providerId: 'provider-a',
          providerLabel: 'A',
          priority: 1,
          models: [{ modelId: 'm1', modelLabel: 'M1' }],
        },
      ],
    });
    expect(collectGatewayModelOptions(gateway)).toEqual([
      {
        value: 'm1',
        label: 'M1 · A',
        modelId: 'm1',
        modelLabel: 'M1',
        providerId: 'provider-a',
        providerLabel: 'A',
      },
      {
        value: 'm2',
        label: 'M2 · B',
        modelId: 'm2',
        modelLabel: 'M2',
        providerId: 'provider-b',
        providerLabel: 'B',
      },
    ]);
  });
});
