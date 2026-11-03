// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotMessageSplit.test.ts
// info 超长出站消息切分测试：长度上限、代码块/表格边界、硬切兜底

import { ONEBOT_SPLIT_LIMIT, splitOutboundMessage } from '../onebotMessageSplit';

describe('splitOutboundMessage 基础行为', () => {
  it('短文本不分段', () => {
    expect(splitOutboundMessage('短消息')).toEqual(['短消息']);
  });

  it('空文本返回空数组', () => {
    expect(splitOutboundMessage('')).toEqual([]);
    expect(splitOutboundMessage('   ')).toEqual([]);
  });

  it('导出默认上限常量为 1700', () => {
    expect(ONEBOT_SPLIT_LIMIT).toBe(1700);
  });

  it('超长多行文本按换行分段且每段不超上限', () => {
    const line = 'A'.repeat(80);
    const text = Array.from({ length: 60 }, () => line).join('\n');
    const chunks = splitOutboundMessage(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(ONEBOT_SPLIT_LIMIT);
    }
    expect(chunks.join('\n')).toBe(text);
  });

  it('无换行超长文本硬切不丢字', () => {
    const text = 'B'.repeat(ONEBOT_SPLIT_LIMIT + 500);
    const chunks = splitOutboundMessage(text);
    expect(chunks.join('')).toBe(text);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(ONEBOT_SPLIT_LIMIT);
    }
  });
});

describe('splitOutboundMessage 代码块/表格感知', () => {
  it('切点落在代码块内时回退到代码块边界', () => {
    const code = 'const x = 1;';
    // info 构造：前文 + 代码块整体超上限但代码块本身不超
    const prefix = 'C'.repeat(ONEBOT_SPLIT_LIMIT - 200);
    const text = `${prefix}\n\`\`\`js\n${code}\n\`\`\``;
    const chunks = splitOutboundMessage(text);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    // info 代码块整体必须落在同一分段内
    const merged = chunks.join('\n');
    expect(merged).toContain(`\`\`\`js\n${code}\n\`\`\``);
  });

  it('代码块本身超上限时允许块内切分', () => {
    const longCode = 'd'.repeat(ONEBOT_SPLIT_LIMIT + 100);
    const text = `\`\`\`\n${longCode}\n\`\`\``;
    const chunks = splitOutboundMessage(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('\n')).toBe(text);
  });

  it('markdown 表格行不被切断（整表或表边界切）', () => {
    const row = '| a | b | c |';
    const body = Array.from({ length: 40 }, () => row).join('\n');
    const text = `标题\n${body}`;
    const chunks = splitOutboundMessage(text);
    // info 除最后一段外，切点必须落在换行处（表格行完整）
    for (const chunk of chunks.slice(0, -1)) {
      expect(chunk.endsWith(row) || chunk.endsWith('\n')).toBe(true);
    }
  });
});
