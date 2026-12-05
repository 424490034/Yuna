/**
 * 网络工具与 GitHub CLI 提示词目录单测：新 key 可解析、版本正确、内容要点齐备
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  getBuiltinPrompt,
  scanBuiltinPromptCatalogFromDir,
} from '../builtinPromptCatalog';

// info 仓库内真实资源根（测试运行时定位 repo/resources/builtin-prompts）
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

// info 扫描真实资源目录，供各用例按 key 读取目录条目
beforeAll(() => {
  scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
});

describe('网络工具提示词条目', () => {
  it('webSearch 版本为 3 且包含操作符、首选来源与引用要求', () => {
    const def = getBuiltinPrompt('tool.webSearch');
    expect(def).not.toBeNull();
    expect(def?.version).toBe(3);
    expect(def?.category).toBe('tool');
    expect(def?.defaultText).toContain('site:');
    expect(def?.defaultText).toContain('after:');
    expect(def?.defaultText).toContain('web__fetch');
    expect(def?.defaultText).toContain('MUST cite');
  });

  it('webFetch 版本为 3 且包含重定向与回退搜索要求', () => {
    const def = getBuiltinPrompt('tool.webFetch');
    expect(def).not.toBeNull();
    expect(def?.version).toBe(3);
    expect(def?.defaultText).toContain('Redirects are followed automatically');
    expect(def?.defaultText).toContain('web__search');
    expect(def?.defaultText).toContain('cite the source URLs');
  });

  it('webScrape 版本为 2 且包含精选站点与抓取回退', () => {
    const def = getBuiltinPrompt('tool.webScrape');
    expect(def).not.toBeNull();
    expect(def?.version).toBe(2);
    expect(def?.category).toBe('tool');
    expect(def?.defaultText).toContain('arXiv');
    expect(def?.defaultText).toContain('web__fetch');
  });

  it('githubCli 版本为 2 且包含仓库标识与认证提示', () => {
    const def = getBuiltinPrompt('tool.githubCli');
    expect(def).not.toBeNull();
    expect(def?.version).toBe(2);
    expect(def?.category).toBe('tool');
    expect(def?.defaultText).toContain('owner/repo');
    expect(def?.defaultText).toContain('gh auth login');
  });

  it('read.sources 版本为 2 且涵盖多来源选择器', () => {
    const def = getBuiltinPrompt('tool.read.sources');
    expect(def).not.toBeNull();
    expect(def?.version).toBe(2);
    expect(def?.category).toBe('tool');
    expect(def?.defaultText).toContain('SQLite');
    expect(def?.defaultText).toContain('?q=<jq filter>');
    expect(def?.defaultText).toContain(':conflicts');
  });
});

describe('网络研究系统提示条目', () => {
  it('webResearch 为新增 key 且版本为 1', () => {
    const def = getBuiltinPrompt('agent.webResearch');
    expect(def).not.toBeNull();
    expect(def?.version).toBe(1);
    expect(def?.category).toBe('agent');
    expect(def?.defaultText).toContain('Accuracy over speed');
    expect(def?.defaultText).toContain('Cite sources inline');
  });

  it('新增提示词不含来源项目名与溯源表述', () => {
    const keys = [
      'tool.webSearch',
      'tool.webFetch',
      'tool.webScrape',
      'tool.githubCli',
      'tool.read.sources',
      'agent.webResearch',
    ];
    const banned = ['oh-my-pi', 'cherry', 'clawx', '同步自', '移植自', '原版'];
    // info 逐条比对正文，任一命中即视为溯源污染
    for (const key of keys) {
      const text = (getBuiltinPrompt(key)?.defaultText ?? '').toLowerCase();
      // info 同一正文内逐个禁用词断言
      for (const word of banned) {
        expect(text).not.toContain(word.toLowerCase());
      }
    }
  });
});
