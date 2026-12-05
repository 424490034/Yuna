/**
 * 人设卡资源契约测试
 *
 * 覆盖：persona 目录可被扫描加载、pragmatic/friendly 两张卡片存在、
 * 英文正文保留各自语气定位、正文不含引擎专属标识。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  getBuiltinPrompt,
  scanBuiltinPromptCatalogFromDir,
} from '../builtinPromptCatalog';

/** 定位仓库内置提示词资源目录 */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位');
}

/** 引擎专属 token 清单（人设卡正文不得出现） */
const FORBIDDEN_TOKENS = ['omp://', 'Oh My Pi', 'hub', 'xd://propose', 'typed yield', 'workpool'];

describe('persona 人设卡资源契约', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('pragmatic / friendly 两个 key 均可扫描到且归属 persona 分类', () => {
    for (const key of ['persona.pragmatic', 'persona.friendly']) {
      const def = getBuiltinPrompt(key);
      expect(def).not.toBeNull();
      expect(def?.category).toBe('persona');
    }
  });

  it('pragmatic 正文为英文并保留直接务实语气', () => {
    const text = getBuiltinPrompt('persona.pragmatic')?.defaultText ?? '';
    for (const word of ['Pragmatic', 'tradeoff', 'Rigor', 'Concise']) {
      expect(text).toContain(word);
    }
    expect(text).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('friendly 正文为英文并保留温和友好语气', () => {
    const text = getBuiltinPrompt('persona.friendly')?.defaultText ?? '';
    for (const word of ['Warm', 'Empathy', 'encouraging', 'Collaboration']) {
      expect(text).toContain(word);
    }
    expect(text).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('两张人设卡正文不含引擎专属 token', () => {
    for (const key of ['persona.pragmatic', 'persona.friendly']) {
      const text = getBuiltinPrompt(key)?.defaultText ?? '';
      for (const token of FORBIDDEN_TOKENS) {
        expect(text).not.toContain(token);
      }
    }
  });
});
