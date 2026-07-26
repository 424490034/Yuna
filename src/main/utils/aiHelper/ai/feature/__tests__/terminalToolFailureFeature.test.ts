/**
 * @jest-environment node
 */
// info Terminal Tool Failure Feature 单元测试
// info 覆盖停止条件贡献、终端失败检测、providerExecuted 跳过

import type { RequestScope } from '../scope';

import { terminalToolFailureFeature } from '../terminalToolFailureFeature';

// info 构建测试用 RequestScope
function makeScope(): RequestScope {
  return {
    request: {},
    signal: undefined,
    model: {},
    provider: {},
    assistant: undefined,
    capabilities: undefined,
    sdkConfig: {
      providerId: 'openai',
      providerSettings: {},
      modelId: 'm1',
    },
    endpointType: undefined,
    aiSdkProviderId: 'openai-compatible',
    mcpToolIds: new Set(),
  } as RequestScope;
}

// info 构建模拟 StepResult
function makeStep(toolResults: unknown[]): unknown {
  return { toolResults };
}

describe('terminalToolFailureFeature', () => {
  // info 标识符
  it('name 应为 terminal-tool-failure', () => {
    expect(terminalToolFailureFeature.name).toBe('terminal-tool-failure');
  });

  // info 无 applies 门控（始终激活）
  it('无 applies 门控（始终激活）', () => {
    expect(terminalToolFailureFeature.applies).toBeUndefined();
  });

  // info 贡献单个停止条件
  it('贡献单个停止条件', () => {
    const conditions = terminalToolFailureFeature.contributeStopConditions?.(
      makeScope(),
    );
    expect(conditions).toHaveLength(1);
  });

  // info 无步骤时返回 false
  it('无步骤时返回 false', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const result = await condition({ steps: [] } as never);
    expect(result).toBe(false);
  });

  // info 最后一步无 toolResults 时返回 false
  it('最后一步无 toolResults 时返回 false', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const result = await condition({ steps: [makeStep([])] } as never);
    expect(result).toBe(false);
  });

  // info toolResults 非数组时返回 false
  it('toolResults 非数组时返回 false', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const result = await condition({
      steps: [{ toolResults: 'not-array' }],
    } as never);
    expect(result).toBe(false);
  });

  // info 工具结果包含 terminal 失败时返回 true
  it('工具结果包含 terminal 失败时返回 true', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const steps = [
      makeStep([
        { providerExecuted: false, output: { terminal: true, error: 'boom' } },
      ]),
    ];
    const result = await condition({ steps } as never);
    expect(result).toBe(true);
  });

  // info providerExecuted 为 true 时跳过
  it('providerExecuted 为 true 时跳过', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const steps = [
      makeStep([{ providerExecuted: true, output: { terminal: true } }]),
    ];
    const result = await condition({ steps } as never);
    expect(result).toBe(false);
  });

  // info 非 terminal 失败不触发
  it('非 terminal 失败不触发', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const steps = [
      makeStep([{ providerExecuted: false, output: { error: 'retryable' } }]),
    ];
    const result = await condition({ steps } as never);
    expect(result).toBe(false);
  });

  // info output 为 null 时不触发
  it('output 为 null 时不触发', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const steps = [
      makeStep([{ providerExecuted: false, output: null }]),
    ];
    const result = await condition({ steps } as never);
    expect(result).toBe(false);
  });

  // info output 为原始类型时不触发
  it('output 为原始类型时不触发', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const steps = [
      makeStep([{ providerExecuted: false, output: 'string-error' }]),
    ];
    const result = await condition({ steps } as never);
    expect(result).toBe(false);
  });

  // info 多个结果中任一 terminal 失败即触发
  it('多个结果中任一 terminal 失败即触发', async () => {
    const [condition] = terminalToolFailureFeature.contributeStopConditions!(
      makeScope(),
    );
    const steps = [
      makeStep([
        { providerExecuted: false, output: { error: 'retryable' } },
        { providerExecuted: false, output: { terminal: true } },
      ]),
    ];
    const result = await condition({ steps } as never);
    expect(result).toBe(true);
  });
});
