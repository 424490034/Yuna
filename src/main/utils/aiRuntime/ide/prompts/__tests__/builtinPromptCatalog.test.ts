/**
 * builtinPromptCatalog 单测：frontmatter 解析 / 目录扫描兜底 / 覆盖解析链
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  getBuiltinPrompt,
  listBuiltinPrompts,
  resolvePromptText,
  scanBuiltinPromptCatalogFromDir,
} from '../builtinPromptCatalog';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'prompt-catalog-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writePrompt(relPath: string, content: string): void {
  const abs = join(root, relPath);
  mkdirSync(join(abs, '..'), { recursive: true });
  writeFileSync(abs, content, 'utf8');
}

describe('scanBuiltinPromptCatalogFromDir', () => {
  it('解析合法 frontmatter 条目并读取正文', () => {
    writePrompt(
      'agent/system-base.md',
      [
        '---',
        'key: agent.system.base',
        'title: 基础系统提示词',
        'category: agent',
        'version: 1',
        'description: 基础提示词',
        'readonly: false',
        '---',
        '',
        '你是 IDE 智能助手。',
      ].join('\n'),
    );
    const catalog = scanBuiltinPromptCatalogFromDir(root);
    expect(catalog.error).toBeNull();
    expect(catalog.prompts).toHaveLength(1);
    const def = getBuiltinPrompt('agent.system.base');
    expect(def?.title).toBe('基础系统提示词');
    expect(def?.defaultText).toContain('你是 IDE 智能助手。');
    expect(def?.readonly).toBe(false);
  });

  it('缺 key 或非法 version 的文件跳过', () => {
    writePrompt('a/bad1.md', '---\ntitle: no-key\nversion: 1\n---\nbody');
    writePrompt('a/bad2.md', '---\nkey: a.bad2\ntitle: bad-version\nversion: abc\n---\nbody');
    writePrompt('a/good.md', '---\nkey: a.good\ntitle: good\ncategory: agent\nversion: 2\n---\nbody');
    const catalog = scanBuiltinPromptCatalogFromDir(root);
    expect(catalog.prompts.map((p) => p.key)).toEqual(['a.good']);
    expect(catalog.prompts[0]?.version).toBe(2);
  });

  it('目录缺失时空注册表且不抛错', () => {
    const catalog = scanBuiltinPromptCatalogFromDir(join(root, 'not-exist'));
    expect(catalog.prompts).toEqual([]);
    expect(catalog.error).toBeNull();
    expect(listBuiltinPrompts()).toEqual([]);
  });
});

describe('resolvePromptText', () => {
  beforeEach(() => {
    writePrompt(
      'agent/base.md',
      '---\nkey: agent.base\ntitle: base\ncategory: agent\nversion: 3\n---\nDEFAULT',
    );
    scanBuiltinPromptCatalogFromDir(root);
  });

  it('无覆盖回退内置默认', () => {
    const r = resolvePromptText('agent.base', {});
    expect(r?.text).toBe('DEFAULT');
    expect(r?.overridden).toBe(false);
    expect(r?.stale).toBe(false);
  });

  it('存在覆盖时优先覆盖，baseVersion 不一致标记 stale', () => {
    const r = resolvePromptText('agent.base', {
      'agent.base': { text: 'OVERRIDE', baseVersion: 2, updatedAt: 1 },
    });
    expect(r?.text).toBe('OVERRIDE');
    expect(r?.overridden).toBe(true);
    expect(r?.stale).toBe(true);
  });

  it('baseVersion 一致则非 stale；未知 key 返回 null', () => {
    const ok = resolvePromptText('agent.base', {
      'agent.base': { text: 'OVERRIDE', baseVersion: 3, updatedAt: 1 },
    });
    expect(ok?.stale).toBe(false);
    expect(resolvePromptText('missing.key', {})).toBeNull();
  });
});
