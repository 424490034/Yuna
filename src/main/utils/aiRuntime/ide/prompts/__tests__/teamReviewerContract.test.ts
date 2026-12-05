/**
 * teamReviewerContract — 团队交付评审人提示词的契约断言
 *
 * 扫描仓库内置提示词目录，断言 team.reviewer.system 存在，正文覆盖批判性评审纪律
 * （证据、路径、评审、只读等英文关键要求），且不含 IDE 不支持的引擎专属语义。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  scanBuiltinPromptCatalogFromDir,
  getBuiltinPrompt,
} from '../builtinPromptCatalog';

/** 仓库内真实资源根（定位 repo/resources/builtin-prompts） */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位到');
}

describe('团队交付评审契约：评审纪律与证据要求', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('资源目录中存在 team.reviewer.system 且正文非空', () => {
    const def = getBuiltinPrompt('team.reviewer.system');
    expect(def).not.toBeNull();
    expect((def?.defaultText ?? '').trim().length).toBeGreaterThan(0);
  });

  it('正文覆盖评审、证据、路径、只读等英文关键要求（至少两处）', () => {
    const text = (getBuiltinPrompt('team.reviewer.system')?.defaultText ?? '').toLowerCase();
    const keywords = ['evidence', 'paths', 'review', 'read-only'];
    const matched = keywords.filter((word) => text.includes(word));
    expect(matched.length).toBeGreaterThanOrEqual(2);
    expect(text).toContain('evidence');
    expect(text).toContain('paths');
    expect(text).toContain('read-only');
  });

  it('正文不含 IDE 不支持的引擎专属标识与协议', () => {
    const text = getBuiltinPrompt('team.reviewer.system')?.defaultText ?? '';
    for (const token of ['hub', 'xd://propose', 'local://', 'workpool', 'omp://', 'Oh My Pi']) {
      expect(text).not.toContain(token);
    }
  });
});
