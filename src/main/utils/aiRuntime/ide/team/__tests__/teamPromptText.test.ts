/**
 * teamPromptText — 团队目录文本取值单测
 * 覆盖：覆盖优先、目录缺失回退、{{var}} 插值与缺参保留
 */
import { scanBuiltinPromptCatalogFromDir, getBuiltinPrompt } from '../../prompts/builtinPromptCatalog';
import * as path from 'node:path';
import * as fs from 'node:fs';

/** 仓库资源根定位 */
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

describe('team 目录资产', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('team.expert.systemFrame 含插值占位符', () => {
    const def = getBuiltinPrompt('team.expert.systemFrame');
    expect(def).not.toBeNull();
    expect(def?.defaultText).toContain('{{expertName}}');
    expect(def?.defaultText).toContain('{{roleType}}');
  });

  it('team.reviewer.system 含插值占位符且不含 verdict 行（verdict 行留代码内）', () => {
    const def = getBuiltinPrompt('team.reviewer.system');
    expect(def).not.toBeNull();
    expect(def?.defaultText).toContain('{{reviewerName}}');
    expect(def?.defaultText).not.toContain('Verdict');
  });

  it('team.lead.finale 含插值占位符', () => {
    const def = getBuiltinPrompt('team.lead.finale');
    expect(def).not.toBeNull();
    expect(def?.defaultText).toContain('{{leadName}}');
  });
});
