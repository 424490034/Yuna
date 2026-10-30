/**
 * 无头轮次纯函数单测：工具门包装放行/拒绝、系统提示覆盖取值。
 */

import { applyHeadlessToolGate, resolveHeadlessSystemPrompt } from '../headlessTurnCore';

type ExecutableTool = {
  description: string;
  execute: (input: unknown, options: Record<string, unknown>) => Promise<unknown>;
};

/** 构造可执行工具（execute 记录调用） */
function makeTool(): ExecutableTool & { execute: jest.Mock } {
  return {
    description: '测试工具',
    execute: jest.fn(async () => 'original-result'),
  };
}

describe('applyHeadlessToolGate', () => {
  it('门拒绝时不执行原工具并返回拒绝文案', async () => {
    const tool = makeTool();
    const gated = applyHeadlessToolGate(
      { run_command: tool } as unknown as Record<string, unknown>,
      () => ({ proceed: false, rejectionMessage: '无头模式拒绝该工具' }),
    ) as unknown as Record<string, ExecutableTool>;

    const result = await gated.run_command.execute({ command: 'rm -rf tmp' }, {});

    expect(result).toBe('无头模式拒绝该工具');
    expect(tool.execute).not.toHaveBeenCalled();
  });

  it('门放行时调用原工具并透传结果', async () => {
    const tool = makeTool();
    const gated = applyHeadlessToolGate(
      { read_file: tool } as unknown as Record<string, unknown>,
      () => ({ proceed: true }),
    ) as unknown as Record<string, ExecutableTool>;

    const result = await gated.read_file.execute({ path: 'a.ts' }, { abortSignal: undefined });

    expect(result).toBe('original-result');
    expect(tool.execute).toHaveBeenCalledWith({ path: 'a.ts' }, { abortSignal: undefined });
  });

  it('未提供门时原样返回工具集（零行为变化）', () => {
    const tools = { read_file: makeTool() };
    expect(applyHeadlessToolGate(tools as unknown as Record<string, unknown>)).toBe(tools);
  });
});

describe('resolveHeadlessSystemPrompt', () => {
  it('覆盖值非空时替换基座提示词', () => {
    expect(resolveHeadlessSystemPrompt('IDE 基座提示', '  渠道专用提示  ')).toBe(
      '渠道专用提示',
    );
  });

  it('覆盖值缺失或空白时沿用基座提示词', () => {
    expect(resolveHeadlessSystemPrompt('IDE 基座提示')).toBe('IDE 基座提示');
    expect(resolveHeadlessSystemPrompt('IDE 基座提示', '   ')).toBe('IDE 基座提示');
  });
});
