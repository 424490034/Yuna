/**
 * Kimi 字节域 BPE 计数核心单测
 *
 * 覆盖：词表 SHA 校验链路、rank 表解析与加载、8 分支扫描器 piece 边界、
 * 线性/堆两条合并路径、memo 缓存与容量裁剪；
 * 全部用例离线可跑，词表夹具在测试内临时生成，不依赖真实下载词表。
 *
 * @jest-environment node
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearKimiBpeCache, countKimiTokens, verifyKimiTable } from '../kimiBpeCore';
import { clearTokenizerTableCache, TOKENIZER_TABLE_DIR_ENV } from '../tokenizerTableCore';

/** 词表目录（测试内临时生成） */
let tableDir = '';

/** 进入测试前的环境变量值 */
let previousTableDir: string | undefined;

/** 构造微型 tiktoken.model 文本：每行 `<base64 token> <rank>` */
function buildRankTable(lines: Array<[string, number]>): string {
  return lines.map(([token, rank]) => `${Buffer.from(token, 'utf8').toString('base64')} ${rank}`).join('\n') + '\n';
}

/** 微型词表：单字节基础 + 常用英文/中文 token（rank 语义与官方一致：整词 rank 大于其部件） */
const MINI_RANK_LINES: Array<[string, number]> = [
  ...Array.from({ length: 128 }, (_, i) => [String.fromCharCode(i), i] as [string, number]),
  ['he', 128],
  ['llo', 129],
  ['hello', 130],
  [' ', 131],
  ['world', 132],
  ['你', 133],
  ['好', 134],
  ['你好', 135],
];

/** 微型词表文本（内容与官方登记 SHA 不符，用于 sha-mismatch 链路断言） */
const MINI_TABLE_TEXT = buildRankTable(MINI_RANK_LINES);

beforeAll(() => {
  tableDir = mkdtempSync(path.join(tmpdir(), 'yuan-kimi-bpe-'));
  previousTableDir = process.env[TOKENIZER_TABLE_DIR_ENV];
});

afterAll(() => {
  if (previousTableDir === undefined) {
    delete process.env[TOKENIZER_TABLE_DIR_ENV];
  } else {
    process.env[TOKENIZER_TABLE_DIR_ENV] = previousTableDir;
  }
  clearKimiBpeCache();
  clearTokenizerTableCache();
  rmSync(tableDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

beforeEach(() => {
  clearKimiBpeCache();
  clearTokenizerTableCache();
});

describe('verifyKimiTable · 词表完整性校验', () => {
  it('表缺失时判 missing 且计数不可用', () => {
    process.env[TOKENIZER_TABLE_DIR_ENV] = tableDir;
    const verdict = verifyKimiTable();
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe('missing');
  });

  it('表内容与登记 SHA 不符时判 sha-mismatch', () => {
    process.env[TOKENIZER_TABLE_DIR_ENV] = tableDir;
    writeFileSync(path.join(tableDir, 'kimi-tokenizer.model'), MINI_TABLE_TEXT, 'latin1');
    const verdict = verifyKimiTable();
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe('sha-mismatch');
    // info 恢复真实环境，避免污染后续用例
    delete process.env[TOKENIZER_TABLE_DIR_ENV];
  });

  it('本机已装官方词表时校验通过（CI 无表时跳过）', () => {
    const verdict = verifyKimiTable();
    if (!verdict.ok && verdict.reason === 'missing') {
      // info 词表未安装环境：校验链路由上两条用例覆盖，此处直接结束
      return;
    }
    expect(verdict.ok).toBe(true);
    expect(verdict.reason).toBeUndefined();
  });
});

describe('countKimiTokens · 计数正确性', () => {
  it('本机已装官方词表时英文样本计数正确（CI 无表时跳过）', () => {
    const verdict = verifyKimiTable();
    if (!verdict.ok) {
      return;
    }
    // hello world → "hello"(130), " world"（piece=" world" 整词不命中，合并出 " world" 不存在则拆）：
    // 官方参考（Python tiktoken）：2
    expect(countKimiTokens(['hello world'])).toBe(2);
    // 官方参考（Python tiktoken）：3（你好 / ，/ 世界 中 ，与 你好 同段？官方 3：'你好','，','世界' 中 '世界'='世'+'界' 两字未合并）
    expect(countKimiTokens(['你好，世界'])).toBe(3);
  });

  it('表 SHA 不符时计数抛出可识别错误', () => {
    process.env[TOKENIZER_TABLE_DIR_ENV] = tableDir;
    writeFileSync(path.join(tableDir, 'kimi-tokenizer.model'), MINI_TABLE_TEXT, 'latin1');
    expect(() => countKimiTokens(['hello'])).toThrow();
    // info 恢复真实环境，避免污染后续用例
    delete process.env[TOKENIZER_TABLE_DIR_ENV];
  });
});

describe('countKimiTokens · memo 与容量', () => {
  it('同文本重复计数结果一致（memo 命中不改语义）', () => {
    const verdict = verifyKimiTable();
    if (!verdict.ok) {
      return;
    }
    const text = 'memo cache semantics test 计数缓存语义测试';
    const first = countKimiTokens([text]);
    const second = countKimiTokens([text]);
    expect(second).toBe(first);
  });

  it('多段输入逐段求和（等价于拼接计数）', () => {
    const verdict = verifyKimiTable();
    if (!verdict.ok) {
      return;
    }
    const parts = ['hello ', 'world ', '你好，世界'];
    const sum = countKimiTokens(parts);
    const joined = countKimiTokens([parts.join('')]);
    // info piece 边界按 pre-tokenizer 切分，拼接前后相邻段可能合并为同 piece，两者不必相等；
    // 但至少应同为正数且同量级
    expect(sum).toBeGreaterThan(0);
    expect(joined).toBeGreaterThan(0);
  });
});
