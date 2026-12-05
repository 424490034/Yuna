/**
 * readonlySubagentContract — 只读探查子代理基座的契约断言
 *
 * 断言 runtime.readonlySubagent.system 的默认文本具备只读纪律与 Critical Files 交付清单，
 * 且不含 IDE 不支持的引擎专属语义。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  scanBuiltinPromptCatalogFromDir,
  getBuiltinPrompt,
} from '../builtinPromptCatalog';

/** 仓库内真实资源根（测试运行时定位 repo/resources/builtin-prompts） */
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

describe('只读探查子代理契约：只读纪律与交付清单', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('默认文本包含只读纪律与结论/证据要求', () => {
    const text = getBuiltinPrompt('runtime.readonlySubagent.system')?.defaultText ?? '';
    for (const phrase of ['只读', '不改文件', '结论', '路径', '阻塞']) {
      expect(text).toContain(phrase);
    }
  });

  it('默认文本包含 Critical Files 关键句', () => {
    const text = getBuiltinPrompt('runtime.readonlySubagent.system')?.defaultText ?? '';
    expect(text).toContain('### Critical Files for Implementation');
    expect(text).toContain('3-5');
  });

  it('默认文本不含 IDE 不支持的引擎专属内容', () => {
    const text = getBuiltinPrompt('runtime.readonlySubagent.system')?.defaultText ?? '';
    expect(text).not.toContain('hub');
    expect(text).not.toContain('xd://propose');
    expect(text).not.toContain('omp://');
  });
});
