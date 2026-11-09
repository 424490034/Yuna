/**
 * builtinAgents.test — IDE 内置子代理定义与合并优先级测试
 * 校验：reviewer 常驻可用且只读；同名用户/磁盘定义优先；工具目录可见。
 */

import { IDE_BUILTIN_SUBAGENTS } from './builtinAgents';
import {
  buildSubagentsToolCatalog,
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
  it('内置 reviewer 默认启用且不含写入工具', () => {
    const reviewer = getReviewer();
    expect(reviewer.enabled).toBe(true);
    expect(reviewer.origin).toBe('builtin');
    expect(reviewer.tools).toContain('grep');
    expect(reviewer.tools).toContain('read');
    expect(reviewer.tools).not.toContain('edit');
    expect(reviewer.tools).not.toContain('write');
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
    const merged = mergeDefinitionSources(
      [userOverride],
      [otherDisk, ...IDE_BUILTIN_SUBAGENTS],
    );
    const reviewers = merged.filter((def) => def.name === 'reviewer');
    expect(reviewers).toHaveLength(1);
    expect(reviewers[0]!.description).toBe('用户自定义审查');
  });

  it('TaskCreate 工具目录包含 reviewer', () => {
    expect(buildSubagentsToolCatalog(IDE_BUILTIN_SUBAGENTS)).toContain('reviewer');
  });
});
