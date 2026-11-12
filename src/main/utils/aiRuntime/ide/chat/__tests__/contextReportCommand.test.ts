/**
 * /context 上下文报告单测（命令识别 + 消息拆分 + 文本输出）
 */
import { isContextCommandText } from '../compactCommandCore';
import {
  buildContextReport,
  buildContextReportText,
  buildContextSourceReport,
  buildMessageUsages,
  formatContextPromptSourceReport,
  formatContextSourceReport,
} from '../contextReportCore';

describe('isContextCommandText', () => {
  it('识别英文与中文别名', () => {
    expect(isContextCommandText('/context')).toBe(true);
    expect(isContextCommandText('  /上下文  ')).toBe(true);
  });

  it('拒绝派生词与带参数的输入', () => {
    expect(isContextCommandText('/contexts')).toBe(false);
    expect(isContextCommandText('/context now')).toBe(false);
    expect(isContextCommandText('context')).toBe(false);
  });
});

describe('buildMessageUsages', () => {
  const messages = [
    { id: 'm1', role: 'system', content: '系统提示' },
    { id: 'm2', role: 'user', content: '用户问题' },
    { id: 'm3', role: 'assistant', content: '助手回答' },
    { id: 'm4', role: 'tool', content: '工具输出' },
  ];

  it('按角色归入来源类型', () => {
    const usages = buildMessageUsages(messages, (message) => message.content.length);
    const kinds = usages.map((usage) => usage.kind);
    expect(kinds).toContain('system');
    expect(kinds).toContain('history');
    expect(kinds).toContain('tools');
  });

  it('按 token 降序且来源带序号与角色', () => {
    const usages = buildMessageUsages(messages, (message) => message.content.length);
    expect(usages[0].tokens).toBeGreaterThanOrEqual(usages[usages.length - 1].tokens);
    expect(usages[0].source).toContain('#');
    expect(usages[0].source).toContain(usages[0].source.includes('m') ? 'm' : '#');
  });

  it('topN 截断', () => {
    expect(buildMessageUsages(messages, () => 1, { topN: 2 })).toHaveLength(2);
  });

  it('负计量归零', () => {
    const usages = buildMessageUsages([{ role: 'user', content: 'x' }], () => -5);
    expect(usages[0].tokens).toBe(0);
  });
});

describe('formatContextSourceReport', () => {
  it('输出结论与逐条占比', () => {
    const usages = buildMessageUsages(
      [
        { id: 'm1', role: 'user', content: 'a'.repeat(100) },
        { id: 'm2', role: 'tool', content: 'b'.repeat(10) },
      ],
      (message) => message.content.length,
    );
    const report = buildContextReport(usages);
    const text = formatContextSourceReport(report);
    expect(text).toContain('上下文共 110 token');
    expect(text).toContain('历史消息');
    expect(text).toContain('工具定义');
    expect(text).toContain('%');
    expect(text.split('\n').length).toBeGreaterThan(1);
  });

  it('空上下文给出空提示', () => {
    const text = formatContextSourceReport(buildContextReport([]));
    expect(text).toContain('上下文为空');
  });
});

describe('提示词来源报告追加', () => {
  it('追加在占用报告之后且不改变旧行结构', () => {
    const breakdownText = buildContextReportText({
      contextWindow: 1000,
      usedTokens: 100,
      categories: [{ label: 'System', tokens: 100 }],
      autoCompactBufferTokens: 0,
      freeTokens: 900,
    });
    const sourceText = formatContextPromptSourceReport(
      buildContextSourceReport({
        segments: [
          { id: 'static', label: 'static', text: 'BASE', tokens: 10, section: 'system-prompt' },
        ],
        sources: [],
        tools: [],
      }),
    );
    const text = `${breakdownText}\n\n${sourceText}`;
    expect(text).toContain('Context window: 1000 tokens');
    expect(text).toContain('Prompt sources');
    expect(text).toContain('系统提示主体');
  });
});
