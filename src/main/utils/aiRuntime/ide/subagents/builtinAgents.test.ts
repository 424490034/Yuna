/**
 * builtinAgents.test — IDE 内置子代理定义与合并优先级测试
 * 校验：reviewer 常驻可用且只读；同名用户/磁盘定义优先；工具目录可见。
 */

import { IDE_BUILTIN_SUBAGENTS } from './builtinAgents';
import {
  buildSubagentsToolCatalog,
  matchSubagentByType,
  mergeDefinitionSources,
  type RuntimeSubagentDefinition,
} from './subagentProfileCore';

/** 取内置 reviewer */
function getReviewer(): RuntimeSubagentDefinition {
  const reviewer = IDE_BUILTIN_SUBAGENTS.find((def) => def.name === 'reviewer');
  if (!reviewer) {
    throw new Error('内置 reviewer 缺失');
  }
  return reviewer;
}

describe('IDE 内置子代理', () => {
  it('内置 reviewer 默认启用、只读命令且可派生 scout', () => {
    const reviewer = getReviewer();
    expect(reviewer.enabled).toBe(true);
    expect(reviewer.origin).toBe('builtin');
    const reviewerTools = reviewer.tools ?? [];
    expect(reviewerTools).toContain('grep');
    expect(reviewerTools).toContain('read');
    expect(reviewerTools).toContain('ast_grep');
    expect(reviewerTools).toContain('run_command');
    expect(reviewerTools).not.toContain('edit');
    expect(reviewerTools).not.toContain('write');
    expect(reviewer.spawns).toBe('scout');
    expect(reviewer.model).toBe('@slow');
    expect(reviewer.output).toBeTruthy();
    expect(reviewer.instructions).toContain('overall_correctness');
  });

  it('内置安全审查与探索代理存在且不派生', () => {
    const security = IDE_BUILTIN_SUBAGENTS.find((def) => def.name === 'security-reviewer');
    const scout = IDE_BUILTIN_SUBAGENTS.find((def) => def.name === 'scout');
    expect(security?.tools).not.toContain('run_command');
    expect(security?.spawns).toBe(false);
    expect(scout?.tools).toContain('grep');
    expect(scout?.spawns).toBe(false);
    expect(scout?.model).toBe('@smol');
  });

  it('同名用户/磁盘定义优先于内置', () => {
    const userOverride: RuntimeSubagentDefinition = {
      ...getReviewer(),
      id: 'user-reviewer',
      origin: 'user',
      description: '用户自定义审查',
    };
    const otherDisk: RuntimeSubagentDefinition = {
      ...getReviewer(),
      id: 'disk-explore',
      name: 'explore-disk',
      origin: 'disk',
    };
    const merged = mergeDefinitionSources([userOverride], [otherDisk, ...IDE_BUILTIN_SUBAGENTS]);
    const reviewers = merged.filter((def) => def.name === 'reviewer');
    expect(reviewers).toHaveLength(1);
    expect(reviewers[0]!.description).toBe('用户自定义审查');
  });

  it('TaskCreate 工具目录包含 reviewer', () => {
    expect(buildSubagentsToolCatalog(IDE_BUILTIN_SUBAGENTS)).toContain('reviewer');
  });

  it('按名称匹配且大小写不敏感', () => {
    expect(matchSubagentByType(IDE_BUILTIN_SUBAGENTS, 'REVIEWER')?.name).toBe('reviewer');
  });

  it('内置 init 代理存在、可写 AGENTS.md 且可派生 scout', () => {
    const init = IDE_BUILTIN_SUBAGENTS.find((def) => def.name === 'init');
    expect(init?.enabled).toBe(true);
    expect(init?.origin).toBe('builtin');
    expect(init?.tools).toContain('write');
    expect(init?.tools).toContain('grep');
    expect(init?.spawns).toBe('scout');
    expect(init?.instructions).toContain('AGENTS.md');
  });

  it('内置 cua 桌面代理默认启用、继承主能力、不派生且缺省全量工具', () => {
    const cua = IDE_BUILTIN_SUBAGENTS.find((def) => def.name === 'cua');
    expect(cua).toBeDefined();
    expect(cua?.enabled).toBe(true);
    expect(cua?.origin).toBe('builtin');
    expect(cua?.memoryScope).toBe('none');
    expect(cua?.model).toBe('');
    expect(cua?.inheritMainCapabilities).toBe(true);
    expect(cua?.spawns).toBe(false);
    expect(cua?.tools).toBeUndefined();
    // info 指令为新 13 工具结构化流程（禁原生面），描述标明 GUI 预设会话
    expect(cua?.instructions).toContain('gui_observe');
    expect(cua?.description).toContain('GUI 预设会话');
    expect(cua?.instructions).toContain('禁止派生');
  });

  it('TaskCreate 工具目录与按名匹配均包含内置 cua', () => {
    expect(buildSubagentsToolCatalog(IDE_BUILTIN_SUBAGENTS)).toContain('`cua`');
    expect(matchSubagentByType(IDE_BUILTIN_SUBAGENTS, 'cua')?.name).toBe('cua');
  });
});
