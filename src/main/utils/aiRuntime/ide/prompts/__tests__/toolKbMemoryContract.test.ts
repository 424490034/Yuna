/**
 * toolKbMemoryContract — 知识库与记忆工具描述契约
 *
 * 扫描真实内置提示词目录，断言 kb 与 memory 工具条目存在、
 * 分类为 tool、版本符合预期，且正文不含品牌与溯源表述。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  getBuiltinPrompt,
  scanBuiltinPromptCatalogFromDir,
} from '../builtinPromptCatalog';

/** 定位仓库内置提示词资源根（repo/resources/builtin-prompts） */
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

/** 每个工具 key 的期望版本（记忆类改写递增到 2，知识库未改保持 1） */
const EXPECTED_VERSIONS: Record<string, number> = {
  'tool.kbList': 1,
  'tool.kbRead': 1,
  'tool.kbSearch': 1,
  'tool.kbGrep': 1,
  'tool.kbManage': 1,
  'tool.memoryList': 2,
  'tool.memoryRead': 2,
  'tool.memorySave': 2,
  'tool.memoryDelete': 2,
  'tool.memorySearch': 2,
};

/** 品牌与溯源禁用词（大小写不敏感；正文出现即视为资产污染） */
const BANNED_LITERALS = [
  'oh-my-pi',
  'oh my pi',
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

/** 需按整词匹配的品牌缩写（避免命中 complete 等普通单词） */
const BANNED_WORD_REGEXES = [/\bomp\b/i, /\bcherry\b/i, /\bclawx\b/i];

/** 全部受检 key（与期望版本表一致） */
const KEYS = Object.keys(EXPECTED_VERSIONS);

describe('知识库与记忆工具描述契约', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('每个工具 key 均存在、分类为 tool 且版本符合预期', () => {
    for (const key of KEYS) {
      const def = getBuiltinPrompt(key);
      expect(def).not.toBeNull();
      expect(def?.category).toBe('tool');
      expect(def?.version).toBe(EXPECTED_VERSIONS[key]);
    }
  });

  it('正文均不含品牌与溯源表述（大小写不敏感）', () => {
    for (const key of KEYS) {
      const text = (getBuiltinPrompt(key)?.defaultText ?? '').toLowerCase();
      for (const word of BANNED_LITERALS) {
        expect(text).not.toContain(word.toLowerCase());
      }
      for (const regex of BANNED_WORD_REGEXES) {
        expect(text).not.toMatch(regex);
      }
    }
  });
});
