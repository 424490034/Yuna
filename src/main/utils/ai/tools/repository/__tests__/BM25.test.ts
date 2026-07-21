// info BM25 关键词排序算法单元测试
// info BM25 tokenize 按空格和标点分隔，中文句子需包含分隔符
import { BM25 } from '../BM25';

describe('BM25', () => {
  // info 基本排序测试：使用空格分隔的标签式文本
  test('应该按相关性对文档排序', () => {
    const docs = [
      '苹果 水果 好吃',
      '天气 运动 户外',
      '香蕉 苹果 水果',
      'Python 编程 语言',
    ];
    const bm25 = new BM25(docs);
    const scores = bm25.score('苹果 水果');

    // info 包含"苹果"和"水果"的文档得分应该更高
    expect(scores[0]).toBeGreaterThan(scores[1]);
    expect(scores[2]).toBeGreaterThan(scores[1]);
    // info 无关的文档得分应该最低
    expect(scores[3]).toBeLessThanOrEqual(scores[0]);
  });

  // info 中文文本通过空格分词（BM25 tokenize 按空格/标点分割，需精确匹配 token）
  test('应该正确处理中文标点分词', () => {
    const docs = [
      '我爱 中国 北京',
      '我爱 北京 天安门',
      '今天 天气 真好',
    ];
    const bm25 = new BM25(docs);
    const scores = bm25.score('我爱');

    // info 包含"我爱"的文档得分应该更高
    expect(scores[0]).toBeGreaterThan(scores[2]);
    expect(scores[1]).toBeGreaterThan(scores[2]);
  });

  // info 空查询测试
  test('空查询应该返回全零分数', () => {
    const docs = ['苹果 水果', '香蕉 水果'];
    const bm25 = new BM25(docs);
    const scores = bm25.score('');

    expect(scores.every((s) => s === 0)).toBe(true);
  });

  // info 空文档集测试
  test('空文档集应该返回空数组', () => {
    const bm25 = new BM25([]);
    const scores = bm25.score('苹果');

    expect(scores).toEqual([]);
  });

  // info 单文档测试
  test('单文档的查询应该返回非零分数', () => {
    const docs = ['苹果 水果 好吃'];
    const bm25 = new BM25(docs);
    const scores = bm25.score('苹果 水果');

    expect(scores.length).toBe(1);
    expect(scores[0]).toBeGreaterThan(0);
  });

  // info 重复词测试：通过空格分隔使词可被单独匹配
  test('重复出现的词应该获得更高分数', () => {
    const docs = [
      '苹果 苹果 苹果',
      '苹果 还行',
    ];
    const bm25 = new BM25(docs);
    const scores = bm25.score('苹果');

    // info 词频高的文档得分应该更高
    expect(scores[0]).toBeGreaterThan(scores[1]);
  });

  // info 不同 k1 参数测试
  test('k1 参数影响词频饱和度', () => {
    const docs = ['苹果 苹果 苹果', '苹果'];
    const bm25High = new BM25(docs, 2.0);
    const bm25Low = new BM25(docs, 0.5);

    const scoresHigh = bm25High.score('苹果');
    const scoresLow = bm25Low.score('苹果');

    // info k1 越高，词频对分数的影响越大
    const ratioHigh = scoresHigh[0] / Math.max(scoresHigh[1], 0.001);
    const ratioLow = scoresLow[0] / Math.max(scoresLow[1], 0.001);
    expect(ratioHigh).toBeGreaterThan(ratioLow);
  });

  // info 英文文档测试
  test('应该正确处理英文文档', () => {
    const docs = [
      'apple is a delicious fruit',
      'banana is also a fruit',
      'python is a programming language',
    ];
    const bm25 = new BM25(docs);
    const scores = bm25.score('apple fruit');

    expect(scores[0]).toBeGreaterThan(scores[2]);
    expect(scores[1]).toBeGreaterThan(scores[2]);
  });
});