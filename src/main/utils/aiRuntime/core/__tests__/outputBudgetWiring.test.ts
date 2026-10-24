/**
 * @jest-environment node
 */
// info 输出预算接线：运行时事实 → 拟合结果（超窗下调 / 未超窗不变 / 无窗口原样）
import { fitRuntimeOutputTokens, toolDefinitionFragments } from '../outputBudgetWiring';

// info 构造长文本消息（保证 prompt 计数大于 0）
function userMessage(chars: number): { role: 'user'; content: string } {
  return { role: 'user', content: 'x'.repeat(chars) };
}

describe('toolDefinitionFragments', () => {
  it('把工具映射转为含名称/描述/参数的片段数组', () => {
    const fragments = toolDefinitionFragments({
      read_file: { description: '读取文件', inputSchema: { type: 'object' } },
      list_dir: { description: '列目录', parameters: { type: 'object' } },
    });
    expect(fragments).toHaveLength(2);
    expect(fragments[0]).toEqual({
      name: 'read_file',
      description: '读取文件',
      parameters: { type: 'object' },
    });
    expect(fragments[1]).toEqual({
      name: 'list_dir',
      description: '列目录',
      parameters: { type: 'object' },
    });
  });

  it('非对象输入返回空数组', () => {
    expect(toolDefinitionFragments(undefined)).toEqual([]);
    expect(toolDefinitionFragments('nope')).toEqual([]);
  });
});

describe('fitRuntimeOutputTokens', () => {
  it('prompt + max_tokens 超窗时下调输出上限', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 8000,
      maxOutputTokens: 8000,
      vendorId: 'deepseek',
      messages: [userMessage(400)],
      maxTokens: 8000,
    });
    expect(typeof fitted).toBe('number');
    expect(fitted).toBeLessThan(8000);
    expect(fitted).toBeGreaterThanOrEqual(1024);
  });

  it('prompt 远超窗口时压到下限 1024', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 8000,
      maxOutputTokens: 8000,
      vendorId: 'deepseek',
      messages: [userMessage(200_000)],
      maxTokens: 8000,
    });
    expect(fitted).toBe(1024);
  });

  it('未超窗时保持原输出上限', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 200_000,
      maxOutputTokens: 32_000,
      vendorId: 'deepseek',
      messages: [userMessage(20)],
      maxTokens: 4096,
    });
    expect(fitted).toBe(4096);
  });

  it('无上下文窗口事实时原样返回', () => {
    const fitted = fitRuntimeOutputTokens({
      vendorId: 'deepseek',
      messages: [userMessage(200_000)],
      maxTokens: 4096,
    });
    expect(fitted).toBe(4096);
  });

  it('OpenRouter 且未显式给上限时保持省略', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 200_000,
      vendorId: 'openrouter',
      messages: [userMessage(400)],
    });
    expect(fitted).toBeUndefined();
  });

  it('非 OpenRouter 且未显式给上限、超窗时给出拟合值', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 8000,
      maxOutputTokens: 8000,
      vendorId: 'deepseek',
      messages: [userMessage(400)],
    });
    expect(typeof fitted).toBe('number');
    expect(fitted).toBeGreaterThanOrEqual(1024);
  });
  it('usage 锚命中时仅计尾部，不全量重算', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 1000,
      maxOutputTokens: 4096,
      vendorId: 'deepseek',
      messages: [userMessage(200_000)],
      maxTokens: 4096,
      usageAnchor: { index: -1, tokens: 100 },
    });
    expect(fitted).toBe(1024);
  });

  it('stopsOutputAtContextWindow 时不拟合', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 800,
      maxOutputTokens: 4096,
      vendorId: 'deepseek',
      messages: [userMessage(200_000)],
      maxTokens: 4096,
      stopsOutputAtContextWindow: true,
    });
    expect(fitted).toBe(4096);
  });

  it('alwaysSendMaxTokens 时 OpenRouter 不省略 cap', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 200_000,
      maxOutputTokens: 4096,
      vendorId: 'openrouter',
      messages: [userMessage(400)],
      alwaysSendMaxTokens: true,
    });
    expect(fitted).toBe(4096);
  });
});
