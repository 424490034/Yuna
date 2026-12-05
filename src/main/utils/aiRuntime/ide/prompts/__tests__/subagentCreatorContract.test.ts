/**
 * subagentCreatorContract — 子代理创建向导提示词的行为契约断言
 *
 * 扫描内置提示词资源目录后，断言 agent.subagent.creator 的默认文本
 * 保留落盘契约并包含创建纪律关键句，且不含 IDE 不存在的引擎专属内容。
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

describe('子代理创建向导契约', () => {
  /** 创建向导默认文本（断言共用） */
  let defaultText = '';

  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    defaultText = getBuiltinPrompt('agent.subagent.creator')?.defaultText ?? '';
  });

  it('注册表存在子代理创建向导条目', () => {
    expect(getBuiltinPrompt('agent.subagent.creator')).not.toBeNull();
  });

  it('保留 IDE 落盘契约', () => {
    expect(defaultText).toContain('.yuna/agent.json');
    expect(defaultText).toContain('subagents');
    expect(defaultText).toContain('name');
    expect(defaultText).toContain('description');
  });

  it('包含创建纪律英文关键句', () => {
    expect(defaultText).toContain('You are the subagent creation guide');
    expect(defaultText).toContain('Use this subagent when');
    expect(defaultText).toContain('instructions');
  });

  it('不含 IDE 不存在的引擎专属内容', () => {
    for (const token of ['hub', 'xd://propose', 'workpool', 'omp://', 'Oh My Pi']) {
      expect(defaultText).not.toContain(token);
    }
  });
});
