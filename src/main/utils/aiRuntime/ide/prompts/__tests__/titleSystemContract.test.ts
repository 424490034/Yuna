/**
 * aux.title.system 提示词资源契约测试
 *
 * 覆盖：会话标题生成纪律（仅依据用户消息、简短可作标题、不解释）、
 * 目录扫描可加载、正文不含不可用内部标识
 */
import { join } from 'node:path';

import { scanBuiltinPromptCatalogFromDir } from '../builtinPromptCatalog';

/** 仓库内置提示词资源目录 */
const RESOURCES_ROOT = join(__dirname, '../../../../../../../resources/builtin-prompts');

/** 扫描真实资源目录并取标题 system 提示词正文 */
function readTitleSystemText(): string {
  const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
  return catalog.prompts.find((prompt) => prompt.key === 'aux.title.system')?.defaultText ?? '';
}

describe('aux.title.system 会话标题生成纪律', () => {
  it('目录扫描可加载该条目且分类为 aux', () => {
    const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
    const entry = catalog.prompts.find((prompt) => prompt.key === 'aux.title.system');
    expect(entry).toBeDefined();
    expect(entry?.category).toBe('aux');
    expect(entry?.version).toBeGreaterThanOrEqual(2);
  });

  it('正文含会话标题生成关键句与长度占位符', () => {
    const text = readTitleSystemText();
    expect(text).toContain('Write a ~5 word title using only the task described in the next user message.');
    expect(text).toContain('You MUST ONLY answer with the title');
    expect(text).toContain('{{maxChars}}');
    expect(text).toContain('只输出标题本身');
  });

  it('正文不含不可用内部标识', () => {
    const text = readTitleSystemText();
    expect(text).not.toContain('omp://');
    expect(text).not.toContain('Oh My Pi');
    expect(text).not.toContain('xd://propose');
    expect(text).not.toContain('workpool');
  });
});
