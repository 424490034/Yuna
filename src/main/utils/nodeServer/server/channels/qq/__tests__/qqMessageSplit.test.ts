// info QQ 出站消息结构感知切分测试：长度上限、代码块/表格边界、硬切兜底
// info 覆盖 Task 5 的核心契约：代码块整块不切断、表格行完整、超长硬切不丢字

import { QQ_SPLIT_LIMIT, splitQqMessage } from '../qqMessageSplit';

describe('splitQqMessage 基础行为', () => {
  it('短文本不分段', () => {
    expect(splitQqMessage('短消息')).toEqual(['短消息']);
  });

  it('空文本返回空数组', () => {
    expect(splitQqMessage('')).toEqual([]);
    expect(splitQqMessage('   ')).toEqual([]);
  });

  it('默认上限为 4000', () => {
    expect(QQ_SPLIT_LIMIT).toBe(4000);
  });

  it('超长多行文本按换行分段且每段不超上限', () => {
    const line = 'A'.repeat(80);
    const text = Array.from({ length: 120 }, () => line).join('\n');
    const chunks = splitQqMessage(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(QQ_SPLIT_LIMIT);
    }
    expect(chunks.join('\n')).toBe(text);
  });

  it('无换行超长文本硬切不丢字', () => {
    const text = 'B'.repeat(QQ_SPLIT_LIMIT + 500);
    const chunks = splitQqMessage(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(QQ_SPLIT_LIMIT);
    }
  });

  it('代理对字符硬切不产生乱码', () => {
    // info 前缀让切点落在低代理项上，验证会回退一位保持代理对完整
    const text = `a${'😀'.repeat(QQ_SPLIT_LIMIT)}`;
    const chunks = splitQqMessage(text);
    expect(chunks.join('')).toBe(text);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(QQ_SPLIT_LIMIT);
      expect(chunk).not.toContain('\uFFFD');
    }
  });
});

describe('splitQqMessage 代码块感知', () => {
  it('切点落在代码块内时回退，代码块整块保留', () => {
    const codeBlock = '```js\nconst x = 1;\n```';
    const prefix = 'C'.repeat(QQ_SPLIT_LIMIT - 10);
    const text = `${prefix}\n${codeBlock}`;
    const chunks = splitQqMessage(text);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    // info 代码块必须完整落在同一分段内
    expect(chunks).toContain(codeBlock);
  });

  it('代码块本身超上限时允许块内硬切且不丢字', () => {
    const longCode = 'd'.repeat(QQ_SPLIT_LIMIT + 100);
    const text = `\`\`\`\n${longCode}\n\`\`\``;
    const chunks = splitQqMessage(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(QQ_SPLIT_LIMIT);
    }
  });
});

describe('splitQqMessage 表格感知', () => {
  it('超长表格按行切分，表格行保持完整', () => {
    const row = '| a | b | c | d | e |';
    const text = Array.from({ length: 400 }, () => row).join('\n');
    const chunks = splitQqMessage(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // info 每个分段内的每一行都必须是完整表格行
      expect(chunk.split('\n').every((line) => line === row)).toBe(true);
      expect(chunk.length).toBeLessThanOrEqual(QQ_SPLIT_LIMIT);
    }
    expect(chunks.join('\n')).toBe(text);
  });

  it('标题与表格混合时不切断表格行', () => {
    const title = '数据表';
    const row = '| 名称 | 数值 |';
    const text = `${title}\n${Array.from({ length: 500 }, () => row).join('\n')}`;
    const chunks = splitQqMessage(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      for (const line of chunk.split('\n')) {
        expect(line === title || line === row).toBe(true);
      }
      expect(chunk.length).toBeLessThanOrEqual(QQ_SPLIT_LIMIT);
    }
    expect(chunks.join('\n')).toBe(text);
  });
});
