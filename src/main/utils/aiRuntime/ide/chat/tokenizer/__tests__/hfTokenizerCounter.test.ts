/**
 * 国产四族本地精确计数后端单测
 *
 * 覆盖「词表就绪时精确计数」与「词表缺失时判定不可用并抛出可识别错误」两条主链路；
 * 全部用例离线可跑，词表夹具在测试内临时生成，不依赖任何网络下载。
 *
 * @jest-environment node
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hfTokenizerCounter } from '../hfTokenizerCounter';
import { clearTokenizerTableCache } from '../tokenizerTableCore';
import type { TokenCountContext } from '../tokenizerTypes';

/** 最小可用的 BPE 词表夹具：ignore_merges 使整词直接命中词表，词元数量可预期 */
const MINI_TOKENIZER_JSON = {
  version: '1.0',
  added_tokens: [],
  normalizer: null,
  pre_tokenizer: { type: 'Whitespace' },
  post_processor: null,
  decoder: null,
  model: {
    type: 'BPE',
    dropout: null,
    unk_token: null,
    continuing_subword_prefix: null,
    end_of_word_suffix: null,
    fuse_unk: false,
    byte_fallback: false,
    ignore_merges: true,
    vocab: { hello: 0, world: 1, '你好': 2 },
    merges: [],
  },
};

/** 词表目录环境变量名 */
const TABLE_DIR_ENV = 'YUAN_TOKENIZER_TABLE_DIR';

/** 词表缓存目录（测试内临时生成） */
let tableDir = '';

/** 进入测试前的环境变量值 */
let previousTableDir: string | undefined;

/** 构造计数上下文 */
function makeContext(modelId: string, vendorId?: string): TokenCountContext {
  return vendorId ? { modelId, vendorId } : { modelId };
}

beforeAll(() => {
  tableDir = mkdtempSync(path.join(tmpdir(), 'yuan-tokenizer-tables-'));
  writeFileSync(
    path.join(tableDir, 'kimi-tokenizer.json'),
    JSON.stringify(MINI_TOKENIZER_JSON),
    'utf-8',
  );
  previousTableDir = process.env[TABLE_DIR_ENV];
  process.env[TABLE_DIR_ENV] = tableDir;
});

afterAll(() => {
  if (previousTableDir === undefined) {
    delete process.env[TABLE_DIR_ENV];
  } else {
    process.env[TABLE_DIR_ENV] = previousTableDir;
  }
  clearTokenizerTableCache();
  rmSync(tableDir, { recursive: true, force: true });
});

beforeEach(() => {
  clearTokenizerTableCache();
});

describe('hfTokenizerCounter · 后端契约', () => {
  it('后端标识、可服务族与计量层级固定', () => {
    expect(hfTokenizerCounter.id).toBe('hf-tokenizers');
    expect(hfTokenizerCounter.level).toBe('local-hf-exact');
    expect(hfTokenizerCounter.families).toEqual(['qwen', 'deepseek', 'kimi', 'glm']);
  });
});

describe('hfTokenizerCounter · 词表就绪', () => {
  it('目标族词表就绪时判定为可用', () => {
    expect(hfTokenizerCounter.isAvailable(makeContext('kimi-k2'))).toBe(true);
    expect(hfTokenizerCounter.isAvailable(makeContext('kimi-k2', 'moonshot'))).toBe(true);
  });

  it('整段文本按一段输入计数', () => {
    const tokens = hfTokenizerCounter.count(['hello world'], makeContext('kimi-k2'));
    expect(tokens).toBe(2);
  });

  it('中英文混合文本同样按词元计数', () => {
    const tokens = hfTokenizerCounter.count(['你好 world'], makeContext('kimi-k2'));
    expect(tokens).toBe(2);
  });

  it('多段计数等于各段计数之和', () => {
    const texts = ['hello', 'world', '你好'];
    const expected = 1 + 1 + 1;
    expect(hfTokenizerCounter.count(texts, makeContext('kimi-k2'))).toBe(expected);
  });

  it('空数组返回 0', () => {
    expect(hfTokenizerCounter.count([], makeContext('kimi-k2'))).toBe(0);
  });

  it('同一路径的词表只加载一次（缓存命中）', () => {
    const first = hfTokenizerCounter.count(['hello world'], makeContext('kimi-k2'));
    const second = hfTokenizerCounter.count(['hello world'], makeContext('kimi-k2'));
    expect(second).toBe(first);
  });
});

describe('hfTokenizerCounter · 词表缺失降级', () => {
  it('缺少目标族词表时判定为不可用', () => {
    expect(hfTokenizerCounter.isAvailable(makeContext('deepseek-chat'))).toBe(false);
    expect(hfTokenizerCounter.isAvailable(makeContext('glm-4.9'))).toBe(false);
  });

  it('缺少目标族词表时计数抛出可识别错误', () => {
    expect(() => hfTokenizerCounter.count(['hello'], makeContext('deepseek-chat'))).toThrow(
      /词表缺失/,
    );
  });

  it('错误信息包含族名与安装指引', () => {
    let message = '';
    try {
      hfTokenizerCounter.count(['hello'], makeContext('glm-4.9'));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('glm');
    expect(message).toContain('build-tokenizer-tables.mjs');
  });

  it('已登记摘要的词表被篡改时拒绝加载', () => {
    writeFileSync(
      path.join(tableDir, 'qwen-tokenizer.json'),
      JSON.stringify(MINI_TOKENIZER_JSON),
      'utf-8',
    );
    expect(() => hfTokenizerCounter.count(['hello'], makeContext('qwen3-8b'))).toThrow(
      /完整性校验失败/,
    );
  });

  it('未知族同样判定为不可用并抛错', () => {
    expect(hfTokenizerCounter.isAvailable(makeContext('totally-unknown-model'))).toBe(false);
    expect(() => hfTokenizerCounter.count(['hello'], makeContext('totally-unknown-model'))).toThrow(
      /词表缺失/,
    );
  });
});
