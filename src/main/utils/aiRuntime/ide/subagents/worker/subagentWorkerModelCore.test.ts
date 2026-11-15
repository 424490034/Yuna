/**
 * @jest-environment node
 */
// info worker 模型核心运输配置合并测试 — 带 transport 时开关生效、缺省保持原配置

import type { AIAssistantRuntimeConfig } from '../../../core/types';
import { resolveResponsesWebSocketConfig } from '../../../core/responsesWebSocketSettingsCore';
import { resolveAnthropicMessageThreadsConfig } from '../../chat/anthropicThreads/anthropicThreadSettingsCore';
import { mergeTransportIntoRuntimeConfig } from './subagentWorkerModelCore';

/** 基础运行时配置（不含传输覆盖） */
const BASE_CONFIG: AIAssistantRuntimeConfig = {
  providerKey: 'openai',
  accountId: 'account-1',
  modelId: 'gpt-5',
  modelRef: 'openai/gpt-5',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'test-key',
  apiProtocol: 'openai-responses',
  vendorId: 'openai',
};

describe('mergeTransportIntoRuntimeConfig', () => {
  it('worker 请求带 transport 时并入运行时配置且开关生效', () => {
    const transport = {
      responsesWebSocket: {
        enabled: true,
        idleTimeoutMs: 12_000,
        fallbackEnabled: false,
        maxReconnect: 3,
      },
      anthropicMessageThreads: { enabled: true, rebuildOnInvalid: false },
    };
    const merged = mergeTransportIntoRuntimeConfig(BASE_CONFIG, transport);
    expect(merged.transportOverrides).toEqual(transport);
    expect(merged.providerKey).toBe(BASE_CONFIG.providerKey);
    expect(
      resolveResponsesWebSocketConfig({
        overrides: merged.transportOverrides?.responsesWebSocket,
      }),
    ).toEqual(transport.responsesWebSocket);
    expect(
      resolveAnthropicMessageThreadsConfig({
        overrides: merged.transportOverrides?.anthropicMessageThreads,
      }),
    ).toEqual(transport.anthropicMessageThreads);
  });

  it('缺省 transport 时原配置不变', () => {
    const merged = mergeTransportIntoRuntimeConfig(BASE_CONFIG, undefined);
    expect(merged).toBe(BASE_CONFIG);
    expect(merged.transportOverrides).toBeUndefined();
  });
});
