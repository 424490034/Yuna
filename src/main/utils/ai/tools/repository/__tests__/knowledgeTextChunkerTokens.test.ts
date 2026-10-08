/**
 * TextChunker token 语义回归测试
 *
 * 背景：chunkSize / chunkOverlap 的配置口径是 token（与本地 embedding 的 token 上限一致），
 * 但实现曾按「字符数」比较，导致中英文分块粒度严重偏离配置意图
 * （英文每块只用到约 1/4 容量，中文则贴近甚至超出模型上限）。
 *
 * 本套件用「块内容字符数」这一可观测特征锁定 token 语义：
 * 同样配置 100 token，英文块应达数百字符，而中文块应小于 100 字符。
 */

import { chunkText } from '../TextChunker';

// info 英文样例：50 句，约 2250 字符（约 4 字符/token）
const englishText = 'The quick brown fox jumps over the lazy dog. '.repeat(50);
// info 中文样例：50 句，约 850 字符（约 0.6 字符/token）
const chineseText = '知识库检索需要准确召回相关内容。'.repeat(50);

describe('TextChunker token 语义', () => {
  it('英文文本按 token 预算分块：100 token 对应的块远超 100 字符', () => {
    const chunks = chunkText(englishText, 100, 0, 'delimiter', '. ');

    expect(chunks.length).toBeGreaterThan(1);
    // info 若按字符预算分块，每块不会超过 100 字符
    expect(chunks[0].content.length).toBeGreaterThan(200);
  });

  it('中文文本按 token 预算分块：100 token 对应的块小于 100 字符', () => {
    const chunks = chunkText(chineseText, 100, 0, 'delimiter', '。');

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].content.length).toBeLessThan(100);
  });

  it('增大 token 预算应减少分块数量', () => {
    const smallBudget = chunkText(englishText, 100, 0, 'delimiter', '. ').length;
    const largeBudget = chunkText(englishText, 400, 0, 'delimiter', '. ').length;

    expect(largeBudget).toBeLessThan(smallBudget);
  });

  it('每块的实际估算 token 不超过预算的合理上界', () => {
    const chunks = chunkText(englishText, 100, 0, 'delimiter', '. ');

    for (const chunk of chunks) {
      expect(chunk.estimatedTokens).toBeLessThan(200);
    }
  });

  it('分块重叠大于分块大小时被限制，不会死循环', () => {
    const chunks = chunkText(englishText, 50, 500, 'delimiter', '. ');

    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.length).toBeLessThanOrEqual(60);
  });

  it('structure 策略同样按 token 预算分块并保持章节不混装', () => {
    const markdown = `# 第一章
${'第一章的内容。'.repeat(60)}

# 第二章
${'第二章的内容。'.repeat(60)}`;

    const chunks = chunkText(markdown, 100, 0, 'structured');

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      const hasFirst = chunk.content.includes('第一章');
      const hasSecond = chunk.content.includes('第二章');
      expect(hasFirst && hasSecond).toBe(false);
    }
  });

  it('空内容返回空分块数组', () => {
    expect(chunkText('', 1024, 200, 'structured')).toHaveLength(0);
    expect(chunkText('   ', 1024, 200, 'delimiter', '\n\n')).toHaveLength(0);
  });
});
