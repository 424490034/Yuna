// info 编码 CLI 已配置网关选项纯函数单测

import type { LocalModelGatewayView } from '../../../../../../../../agent-chat/src/vendor/shared/ide/localModelGateway';
import { CodeCli } from '../../../../../../../../agent-chat/src/vendor/shared/types/codeCli';
import {
  collectGatewayModelOptions,
  filterRunningGatewaysForTool,
} from '../../../../../../../../agent-chat/src/components/settings/codeCli/gatewayOptions';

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
      anchors: {},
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
  it('orders by priority and keeps every provider/model pair', () => {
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
    // info value 为地址型 id：同模型多供应商各成一项（不再按裸模型名去重吞掉低优先级供应商）
    expect(collectGatewayModelOptions(gateway)).toEqual([
      {
        value: 'provider-a:m1',
        label: 'M1 · A',
        modelId: 'm1',
        modelLabel: 'M1',
        providerId: 'provider-a',
        providerLabel: 'A',
      },
      {
        value: 'provider-b:m1',
        label: 'M1-dup · B',
        modelId: 'm1',
        modelLabel: 'M1-dup',
        providerId: 'provider-b',
        providerLabel: 'B',
      },
      {
        value: 'provider-b:m2',
        label: 'M2 · B',
        modelId: 'm2',
        modelLabel: 'M2',
        providerId: 'provider-b',
        providerLabel: 'B',
      },
    ]);
  });
});

describe('collectGatewayModelOptions localModels 本地模型选项', () => {
  it('追加 local-llm: 地址选项并去重', () => {
    const opts = collectGatewayModelOptions(
      { id: 'g', name: 'gw', port: 1234, apiKey: '', protocol: 'openai', status: { running: true }, providers: [] } as never,
      [{ id: 'm1', name: '本地模型1' }],
    );
    const local = opts.find((o) => o.providerId === 'local-llm');
    expect(local).toBeDefined();
    expect(local?.value).toBe('local-llm:m1');
  });
});
