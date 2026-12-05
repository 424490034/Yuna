/**
 * 媒体与控制类工具提示词契约测试：校验目录条目、版本、分类与脱敏禁词
 *
 * 覆盖：browser / computer / askUserQuestion / speak / listDir 的正文契约升级，
 * 以及 ocr / transcribe / semantic_search 的稳定版本与分类。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  scanBuiltinPromptCatalogFromDir,
  type BuiltinPromptDef,
} from '../builtinPromptCatalog';

/** 向上定位仓库内置提示词资源目录 */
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

/** 期望的条目版本表（仅正文变化时才递增） */
const EXPECTED_VERSIONS: Record<string, number> = {
  'tool.browser': 5,
  'tool.computer': 3,
  'tool.askUserQuestion': 2,
  'tool.speak': 2,
  'tool.listDir': 2,
  'tool.ocr': 1,
  'tool.transcribe': 1,
  'tool.semantic_search': 1,
};

/** 禁用的来源项目标识与溯源表述（大小写敏感，避免误伤普通英文单词） */
const BANNED_LITERALS = [
  'oh-my-pi',
  'Oh My Pi',
  'cherry',
  'clawx',
  'omp://',
  '~/.omp',
  '同步自',
  '移植自',
  '照搬',
  '摘自',
  '参照',
  '对标',
  '对齐',
  '基准',
  '原版',
  '参考实现',
];

/** 按 key 索引扫描结果 */
function indexByKey(prompts: BuiltinPromptDef[]): Map<string, BuiltinPromptDef> {
  return new Map(prompts.map((prompt) => [prompt.key, prompt]));
}

describe('媒体与控制类工具提示词契约', () => {
  let byKey: Map<string, BuiltinPromptDef>;

  beforeAll(() => {
    const catalog = scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    byKey = indexByKey(catalog.prompts);
  });

  it.each(Object.entries(EXPECTED_VERSIONS))(
    '%s 条目为 tool 分类、版本为 %i 且正文非空',
    (key: string, version: number) => {
      const entry = byKey.get(key);
      expect(entry).toBeDefined();
      expect(entry?.category).toBe('tool');
      expect(entry?.version).toBe(version);
      expect((entry?.defaultText ?? '').length).toBeGreaterThan(0);
    },
  );

  it('浏览器与电脑条目保留关键动作与安全词', () => {
    const browserText = byKey.get('tool.browser')?.defaultText ?? '';
    const computerText = byKey.get('tool.computer')?.defaultText ?? '';
    expect(browserText).toContain('open');
    expect(browserText).toContain('Fail closed');
    expect(computerText).toContain('takeover');
    expect(computerText).toContain('untrusted');
  });

  it('askUserQuestion 明确用于澄清问题且默认先行动', () => {
    const text = (byKey.get('tool.askUserQuestion')?.defaultText ?? '').toLowerCase();
    expect(text).toContain('clarify');
    expect(text).toContain('default to action');
  });

  it('条目正文不含来源项目标识与溯源表述', () => {
    for (const key of Object.keys(EXPECTED_VERSIONS)) {
      const text = byKey.get(key)?.defaultText ?? '';
      for (const word of BANNED_LITERALS) {
        expect(text).not.toContain(word);
      }
      // OMP 仅在作为独立大写标识出现时命中，避免误伤 prompt 等普通单词
      expect(text).not.toMatch(/\bOMP\b/);
    }
  });
});
