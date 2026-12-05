/**
 * execSubagentContract — 执行子代理基座提示词的完成纪律契约断言
 *
 * 扫描内置提示词资源目录后，断言 runtime.execSubagent.system 的默认文本
 * 包含终端交付与状态标记等完成契约，且不含 IDE 不存在的引擎专属内容。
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

describe('执行子代理基座契约', () => {
  /** 执行子代理基座默认文本（断言共用） */
  let defaultText = '';

  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    defaultText = getBuiltinPrompt('runtime.execSubagent.system')?.defaultText ?? '';
  });

  it('注册表存在执行子代理基座条目', () => {
    expect(getBuiltinPrompt('runtime.execSubagent.system')).not.toBeNull();
  });

  it('包含终端交付与三态状态标记契约', () => {
    expect(defaultText).toContain('yield(result');
    expect(defaultText).toContain('[status:');
    expect(defaultText).toContain('done');
    expect(defaultText).toContain('partial');
    expect(defaultText).toContain('blocked');
  });

  it('包含继续执行与验证边界纪律', () => {
    expect(defaultText).toContain('继续调用工具');
    expect(defaultText).toContain('主代理');
    expect(defaultText).toContain('scoped');
  });

  it('不含 IDE 不存在的引擎专属内容', () => {
    expect(defaultText).not.toContain('hub');
    expect(defaultText).not.toContain('xd://propose');
    expect(defaultText).not.toContain('omp://');
    expect(defaultText).not.toContain('yield {');
  });
});
