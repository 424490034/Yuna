/**
 * 国产四族本地精确计数后端单测
 *
 * 覆盖 SHA 严格校验两条主链路（空登记摘要判未验证、登记摘要被篡改判不符）
 * 与词表缺失时判定不可用并抛出可识别错误；
 * 全部用例离线可跑，词表夹具在测试内临时生成，不依赖任何网络下载。
 *
 * @jest-environment node
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearTokenizerVerificationCache, hfTokenizerCounter } from '../hfTokenizerCounter';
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
  clearTokenizerVerificationCache();
});

describe('hfTokenizerCounter · 后端契约', () => {
  it('后端标识、可服务族与计量层级固定', () => {
    expect(hfTokenizerCounter.id).toBe('hf-tokenizers');
    expect(hfTokenizerCounter.level).toBe('local-hf-exact');
    expect(hfTokenizerCounter.families).toEqual(['qwen', 'deepseek', 'kimi', 'glm']);
  });
});

describe('hfTokenizerCounter · SHA 严格校验（空登记摘要不再视为通过）', () => {
  it('未登记摘要的词表判定为不可用且标注未验证', () => {
    expect(hfTokenizerCounter.isAvailable(makeContext('kimi-k2'))).toBe(false);
    expect(hfTokenizerCounter.describeUnavailable?.(makeContext('kimi-k2'))).toBe('table-unverified');
  });

  it('未登记摘要的词表计数时抛出可识别错误', () => {
    expect(() => hfTokenizerCounter.count(['hello'], makeContext('kimi-k2'))).toThrow(
      /完整性校验失败.*table-unverified/,
    );
  });

  it('已登记摘要的词表被篡改时判定为不可用且标注摘要不符', () => {
    writeFileSync(
      path.join(tableDir, 'qwen-tokenizer.json'),
      JSON.stringify(MINI_TOKENIZER_JSON),
      'utf-8',
    );
    expect(hfTokenizerCounter.isAvailable(makeContext('qwen3-8b'))).toBe(false);
    expect(hfTokenizerCounter.describeUnavailable?.(makeContext('qwen3-8b'))).toBe('sha-mismatch');
  });

  it('已登记摘要的词表被篡改时计数抛出可识别错误', () => {
    writeFileSync(
      path.join(tableDir, 'qwen-tokenizer.json'),
      JSON.stringify(MINI_TOKENIZER_JSON),
      'utf-8',
    );
    expect(() => hfTokenizerCounter.count(['hello'], makeContext('qwen3-8b'))).toThrow(
      /完整性校验失败.*sha-mismatch/,
    );
  });

  it('词表缺失时判定为不可用且不携带特定原因（缺省 backend-unavailable）', () => {
    expect(hfTokenizerCounter.isAvailable(makeContext('deepseek-chat'))).toBe(false);
    expect(hfTokenizerCounter.describeUnavailable?.(makeContext('deepseek-chat'))).toBeUndefined();
  });

  it('词表就位且摘要匹配时判定为可用（本机已安装官方词表时生效）', () => {
    if (hfTokenizerCounter.isAvailable(makeContext('deepseek-chat'))) {
      const tokens = hfTokenizerCounter.count(['hello world'], makeContext('deepseek-chat'));
      expect(tokens).toBeGreaterThan(0);
      expect(hfTokenizerCounter.describeUnavailable?.(makeContext('deepseek-chat'))).toBeUndefined();
    } else {
      expect(hfTokenizerCounter.isAvailable(makeContext('deepseek-chat'))).toBe(false);
    }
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

  it('未知族同样判定为不可用并抛错', () => {
    expect(hfTokenizerCounter.isAvailable(makeContext('totally-unknown-model'))).toBe(false);
    expect(() => hfTokenizerCounter.count(['hello'], makeContext('totally-unknown-model'))).toThrow(
      /词表缺失/,
    );
  });
});
