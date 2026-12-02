import { join } from 'node:path';
import { scanBuiltinPromptCatalogFromDir } from '../builtinPromptCatalog';

const RESOURCES_ROOT = join(
  __dirname,
  '../../../../../../../resources/builtin-prompts',
);

/** 扫描资源目录并读取指定条目的默认文本 */
function readPromptText(key: string): string {
  const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
  return catalog.prompts.find((prompt) => prompt.key === key)?.defaultText ?? '';
}

describe('能力工具提示词', () => {
  it.each([
    'tool.transcribe',
    'tool.speak',
    'tool.ocr',
    'tool.semantic_search',
  ])('%s 条目存在且非空', (key) => {
    expect(readPromptText(key).length).toBeGreaterThan(0);
  });
});
