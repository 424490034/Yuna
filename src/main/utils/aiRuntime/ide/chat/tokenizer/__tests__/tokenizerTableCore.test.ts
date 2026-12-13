/**
 * 词表资源核心单测
 *
 * 覆盖词表目录解析、表清单、摘要校验、加载缓存与模型族判定；
 * 另校验构建脚本与运行时表清单保持一致，避免两处清单漂移。
 *
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  clearTokenizerTableCache,
  computeFileSha256,
  findTokenizerTableEntryByTableId,
  isTokenizerTableProvidedForTableId,
  listTokenizerTableEntries,
  readCachedTokenizerTable,
  resolveTokenizerFamily,
  resolveTokenizerTableDir,
  resolveTokenizerTablePath,
  verifyTokenizerTable,
  writeCachedTokenizerTable,
} from '../tokenizerTableCore';

/** 词表目录环境变量名 */
const TABLE_DIR_ENV = 'YUAN_TOKENIZER_TABLE_DIR';

/** 仓库根目录（自测试目录向上 8 级） */
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..', '..', '..', '..');

/** 构建脚本路径 */
const BUILD_SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'build-tokenizer-tables.mjs');

/** 临时工作目录 */
let workDir = '';

/** 进入测试前的词表目录环境变量值 */
let previousTableDir: string | undefined;

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), 'yuan-tokenizer-core-'));
  previousTableDir = process.env[TABLE_DIR_ENV];
});

afterAll(() => {
  if (previousTableDir === undefined) {
    delete process.env[TABLE_DIR_ENV];
  } else {
    process.env[TABLE_DIR_ENV] = previousTableDir;
  }
  clearTokenizerTableCache();
  rmSync(workDir, { recursive: true, force: true });
});

describe('resolveTokenizerTableDir · 缓存目录解析', () => {
  it('环境变量优先', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    expect(resolveTokenizerTableDir()).toBe(path.resolve(workDir));
  });

  it('缺省落在仓库内 node_modules 缓存目录', () => {
    delete process.env[TABLE_DIR_ENV];
    const dir = resolveTokenizerTableDir();
    expect(dir.endsWith(path.join('node_modules', '.cache', 'yuna', 'tokenizer-tables'))).toBe(true);
    expect(dir.startsWith(REPO_ROOT)).toBe(true);
  });

  it('空白环境变量视为未设置', () => {
    process.env[TABLE_DIR_ENV] = '   ';
    expect(resolveTokenizerTableDir()).not.toBe(path.resolve(''));
    expect(resolveTokenizerTableDir().endsWith('tokenizer-tables')).toBe(true);
  });
});

describe('listTokenizerTableEntries · 表清单', () => {
  it('国产四族各登记一条', () => {
    const entries = listTokenizerTableEntries();
    expect(entries.map((entry) => entry.family)).toEqual([
      'qwen',
      'deepseek',
      'kimi',
      'glm',
    ]);
  });

  it('每条表项都带下载地址与文件名（kimi 为 tiktoken.model，其余为 tokenizer.json）', () => {
    for (const entry of listTokenizerTableEntries()) {
      expect(entry.url.startsWith('https://huggingface.co/')).toBe(true);
      expect(entry.fileName).toContain(entry.family);
      if (entry.family === 'kimi') {
        expect(entry.url.endsWith('/tiktoken.model')).toBe(true);
        expect(entry.fileName).toBe('kimi-tokenizer.model');
      } else {
        expect(entry.url.endsWith('/tokenizer.json')).toBe(true);
        expect(entry.fileName.endsWith('-tokenizer.json')).toBe(true);
      }
    }
  });

  it('构建脚本从词表资源核心解析表清单（单一事实来源）', () => {
    const script = readFileSync(BUILD_SCRIPT_PATH, 'utf-8');
    expect(script).toContain('tokenizerTableRegistryCore.ts');
    expect(script).toContain('parseTokenizerTableEntriesFromSource');
  });
});

describe('resolveTokenizerTablePath · 表路径解析', () => {
  it('已登记族返回缓存目录内的绝对路径', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    expect(resolveTokenizerTablePath('qwen')).toBe(path.join(path.resolve(workDir), 'qwen-tokenizer.json'));
    expect(resolveTokenizerTablePath('deepseek')).toBe(path.join(path.resolve(workDir), 'deepseek-tokenizer.json'));
    expect(resolveTokenizerTablePath('kimi')).toBe(path.join(path.resolve(workDir), 'kimi-tokenizer.model'));
    expect(resolveTokenizerTablePath('glm')).toBe(path.join(path.resolve(workDir), 'glm-tokenizer.json'));
  });

  it('未登记族返回 null', () => {
    expect(resolveTokenizerTablePath('openai')).toBeNull();
    expect(resolveTokenizerTablePath('anthropic')).toBeNull();
    expect(resolveTokenizerTablePath('unknown')).toBeNull();
  });
});

describe('computeFileSha256 · 摘要计算', () => {
  it('与标准库摘要一致', () => {
    const filePath = path.join(workDir, 'sample.txt');
    writeFileSync(filePath, 'hello', 'utf-8');
    expect(computeFileSha256(filePath)).toBe(
      createHash('sha256').update('hello').digest('hex'),
    );
  });

  it('文件内容变化时摘要随之变化', () => {
    const filePath = path.join(workDir, 'mutable.txt');
    writeFileSync(filePath, 'a', 'utf-8');
    const first = computeFileSha256(filePath);
    writeFileSync(filePath, 'b', 'utf-8');
    expect(computeFileSha256(filePath)).not.toBe(first);
  });
});

describe('verifyTokenizerTable · 表校验', () => {
  it('文件缺失判定为 missing', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    const entry = listTokenizerTableEntries()[0];
    expect(verifyTokenizerTable(entry)).toEqual({ ok: false, reason: 'missing' });
  });

  it('摘要不匹配判定为 sha-mismatch', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    const entry = listTokenizerTableEntries()[0];
    writeFileSync(
      path.join(workDir, entry.fileName),
      'broken-content',
      'utf-8',
    );
    expect(verifyTokenizerTable(entry)).toEqual({ ok: false, reason: 'sha-mismatch' });
  });

  it('未登记摘要时判定为未验证（不再视为校验通过）', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    const entry = { ...listTokenizerTableEntries()[0], sha256: '' };
    writeFileSync(path.join(workDir, entry.fileName), 'any-content', 'utf-8');
    expect(verifyTokenizerTable(entry)).toEqual({ ok: false, reason: 'table-unverified' });
  });

  it('摘要一致时校验通过', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    const filePath = path.join(workDir, 'hashed.txt');
    writeFileSync(filePath, 'hello', 'utf-8');
    const entry = {
      ...listTokenizerTableEntries()[0],
      sha256: createHash('sha256').update('hello').digest('hex'),
    };
    writeFileSync(path.join(workDir, entry.fileName), 'hello', 'utf-8');
    expect(verifyTokenizerTable(entry)).toEqual({ ok: true });
    expect(filePath).toContain('hashed.txt');
  });
});

describe('findTokenizerTableEntryByTableId · 按表 id 查找表项', () => {
  it('未显式声明 tableId 的族级表以族名作为表 id', () => {
    expect(findTokenizerTableEntryByTableId('qwen')?.family).toBe('qwen');
    expect(findTokenizerTableEntryByTableId('deepseek')?.family).toBe('deepseek');
  });

  it('未登记的表 id 返回 null', () => {
    expect(findTokenizerTableEntryByTableId('anthropic-claude3')).toBeNull();
    expect(findTokenizerTableEntryByTableId('anthropic-claude4')).toBeNull();
    expect(findTokenizerTableEntryByTableId('no-such-table')).toBeNull();
  });
});

describe('isTokenizerTableProvidedForTableId · 表 id 就位判定', () => {
  it('族级表文件就位时判定为已提供', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    const entry = listTokenizerTableEntries()[0];
    writeFileSync(path.join(workDir, entry.fileName), 'content', 'utf-8');
    expect(isTokenizerTableProvidedForTableId(entry.family)).toBe(true);
  });

  it('族级表文件缺失时判定为未提供', () => {
    process.env[TABLE_DIR_ENV] = workDir;
    const entry = listTokenizerTableEntries()[1];
    rmSync(path.join(workDir, entry.fileName), { force: true });
    expect(isTokenizerTableProvidedForTableId(entry.family)).toBe(false);
  });

  it('版本级表未登记本地表项时判定为未提供（目录声明与实际提供的差异可观测）', () => {
    expect(isTokenizerTableProvidedForTableId('anthropic-claude3')).toBe(false);
    expect(isTokenizerTableProvidedForTableId('anthropic-claude4')).toBe(false);
  });
});

describe('词表加载缓存', () => {
  it('同一路径只缓存一份加载结果', () => {
    clearTokenizerTableCache();
    expect(readCachedTokenizerTable('a.json')).toBeUndefined();
    writeCachedTokenizerTable('a.json', { loaded: true });
    expect(readCachedTokenizerTable('a.json')).toEqual({ loaded: true });
    expect(readCachedTokenizerTable<{ loaded: boolean }>('a.json')).toEqual({ loaded: true });
  });

  it('清空缓存后读取不到旧结果', () => {
    writeCachedTokenizerTable('b.json', { loaded: true });
    clearTokenizerTableCache();
    expect(readCachedTokenizerTable('b.json')).toBeUndefined();
  });
});

describe('resolveTokenizerFamily · 族判定', () => {
  it('按模型 id 关键字判定国产四族', () => {
    expect(resolveTokenizerFamily('qwen3-8b')).toBe('qwen');
    expect(resolveTokenizerFamily('deepseek-chat')).toBe('deepseek');
    expect(resolveTokenizerFamily('kimi-k2-instruct')).toBe('kimi');
    expect(resolveTokenizerFamily('glm-4.9')).toBe('glm');
  });

  it('厂商 id 优先于模型 id 关键字', () => {
    expect(resolveTokenizerFamily('moonshot-v1-8k', 'moonshot')).toBe('kimi');
    expect(resolveTokenizerFamily('some-model', 'zhipu')).toBe('glm');
  });

  it('MiniMax 按模型关键字与厂商识别', () => {
    expect(resolveTokenizerFamily('minimax-m3')).toBe('minimax');
    expect(resolveTokenizerFamily('some-model', 'minimax-portal-cn')).toBe('minimax');
  });

  it('OpenAI 与 Anthropic 族可被识别', () => {
    expect(resolveTokenizerFamily('gpt-4o')).toBe('openai');
    expect(resolveTokenizerFamily('claude-opus-4-6')).toBe('anthropic');
  });

  it('无法判定时归为 unknown', () => {
    expect(resolveTokenizerFamily('totally-unknown-model')).toBe('unknown');
  });
});
