// src/main/utils/aiRuntime/ide/__tests__/chatContextCore.test.ts
import { applyTurnToolResultBudget } from '../chat/chatContextCore';
import {
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
  type AgentAssistantPayload,
} from '../chat/structuredAssistantCore';

/** 构建带超长工具结果的结构化助手消息字符串 */
function structuredContent(resultLen: number, text = '轮1'): string {
  const payload: AgentAssistantPayload = {
    _asyncAssistant: 1,
    v: 1,
    parts: [
      { type: 'text', text },
      { type: 'tool', toolUseId: 'c1', name: 'read_file', args: {}, result: 'x'.repeat(resultLen), success: true },
    ],
  };
  return stringifyAgentAssistantPayload(payload);
}

/** chatContextCore 双格式工具结果预算 */
describe('chatContextCore applyTurnToolResultBudget', () => {
  it('结构化消息：超预算裁剪 tool result 并保留 truncated 标记', () => {
    const raw = structuredContent(600);
    const out = applyTurnToolResultBudget(raw, 100);
    const p = parseAgentAssistantPayload(out)!;
    // info 结果被裁到 100 字符 + truncated 标记
    expect(p.parts[1]).toMatchObject({
      type: 'tool',
      result: 'x'.repeat(100) + '\n... (truncated for context budget)',
    });
    // info 文本块保持不变
    expect(p.parts[0]).toMatchObject({ type: 'text', text: '轮1' });
  });

  it('结构化消息：预算内原样返回', () => {
    const raw = structuredContent(10);
    expect(applyTurnToolResultBudget(raw, 40000)).toBe(raw);
  });

  it('结构化消息：预算为 0 不限制直接返回', () => {
    const raw = structuredContent(600);
    expect(applyTurnToolResultBudget(raw, 0)).toBe(raw);
  });

  it('旧 XML 消息：超预算走 XML 正则区间替换为占位摘要', () => {
    const old = 'x'.repeat(600);
    const content =
      `<tool_result tool="old" success="true">${old}</tool_result>\n` +
      `<tool_result tool="new" success="true">keep</tool_result>\n`;
    const out = applyTurnToolResultBudget(content, 100);
    // info XML 回退路径：早期结果替换为占位摘要，最新结果保留
    expect(out).toContain('budget-trimmed');
    expect(out).toContain('>keep<');
  });

  it('畸形 JSON 结构化判定失败时回退 XML 路径且不误伤', () => {
    const raw = '不是 JSON 也不是 XML';
    expect(applyTurnToolResultBudget(raw, 10)).toBe(raw);
  });
});
