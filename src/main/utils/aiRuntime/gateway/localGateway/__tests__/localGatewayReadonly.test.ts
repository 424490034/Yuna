// info 编码 CLI 本地 API 网关只读映射单测

import type { CodeCliToolState } from '../../../../../../shared/types/codeCli';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
} from '../../../../../../shared/types/codeCli';
import { buildLocalGatewayReadonlyViews } from '../localGatewayReadonly';

// info 构造工具状态
function makeState(
  current: string | null,
  providerId?: string,
  modelId?: string,
): CodeCliToolState {
  return {
    current,
    installStatus: 'installed',
    providers: providerId
      ? {
          [CLI_API_GATEWAY_PROVIDER_ID]: {
            modelId: modelId ?? null,
            config: { gatewayProviderId: providerId },
          },
        }
      : {},
  };
}

// info 只读映射
describe('buildLocalGatewayReadonlyViews', () => {
  it('maps configured gateway tools and strips provider prefix', async () => {
    const views = await buildLocalGatewayReadonlyViews({
      states: {
        'claude-code': makeState(CLI_API_GATEWAY_PROVIDER_ID, 'provider-a', 'provider-a/glm-5'),
         'openai-codex': makeState(CLI_API_GATEWAY_PROVIDER_ID, 'provider-b', 'qwen-max'),
      },
      baseUrl: 'http://127.0.0.1:23333',
      apiKey: 'sk-gateway',
      running: true,
      resolveProviderLabel: async (providerId) => `label:${providerId}`,
    });
    expect(views).toEqual([
      {
        id: 'codecli:claude-code',
        toolId: 'claude-code',
        toolLabel: 'Claude Code',
        providerId: 'provider-a',
        providerLabel: 'label:provider-a',
        modelId: 'glm-5',
        modelLabel: 'glm-5',
        baseUrl: 'http://127.0.0.1:23333',
        apiKey: 'sk-gateway',
        running: true,
      },
      {
        id: 'codecli:openai-codex',
        toolId: 'openai-codex',
        toolLabel: 'OpenAI Codex',
        providerId: 'provider-b',
        providerLabel: 'label:provider-b',
        modelId: 'qwen-max',
        modelLabel: 'qwen-max',
        baseUrl: 'http://127.0.0.1:23333',
        apiKey: 'sk-gateway',
        running: true,
      },
    ]);
  });

  it('ignores non-gateway tools and incomplete configs', async () => {
    const views = await buildLocalGatewayReadonlyViews({
      states: {
        'claude-code': makeState(CLI_OWN_LOGIN_PROVIDER_ID),
         'openai-codex': makeState(CLI_API_GATEWAY_PROVIDER_ID),
        'qwen-code': makeState(CLI_API_GATEWAY_PROVIDER_ID, 'provider-a'),
      },
      baseUrl: 'http://127.0.0.1:23333',
      apiKey: 'sk-gateway',
      running: false,
      resolveProviderLabel: async (providerId) => providerId,
    });
    expect(views).toEqual([]);
  });

  it('resolves each provider label once', async () => {
    const resolveProviderLabel = jest.fn(async (providerId: string) => providerId);
    await buildLocalGatewayReadonlyViews({
      states: {
        'claude-code': makeState(CLI_API_GATEWAY_PROVIDER_ID, 'shared', 'm1'),
         'openai-codex': makeState(CLI_API_GATEWAY_PROVIDER_ID, 'shared', 'm2'),
      },
      baseUrl: 'http://127.0.0.1:23333',
      apiKey: 'sk-gateway',
      running: false,
      resolveProviderLabel,
    });
    expect(resolveProviderLabel).toHaveBeenCalledTimes(1);
  });
});
