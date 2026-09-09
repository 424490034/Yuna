/**
 * memoryTypesCore.test — 记忆五类类型体系测试
 * 基准：原版 memoryTypes（user/feedback/project/reference/session + parseMemoryType 强校验）
 */

import {
  MEMORY_TYPES,
  parseMemoryType,
  MEMORY_TYPE_SECTION_TITLES,
} from './memoryTypesCore';

describe('MEMORY_TYPES', () => {
  it('五类固定顺序', () => {
    expect(MEMORY_TYPES).toEqual([
      'user',
      'feedback',
      'project',
      'reference',
      'session',
    ]);
  });
});

describe('parseMemoryType', () => {
  it('五类合法值直接通过', () => {
    for (const t of MEMORY_TYPES) {
      expect(parseMemoryType(t)).toBe(t);
    }
  });

  it('大小写不敏感', () => {
    expect(parseMemoryType('USER')).toBe('user');
    expect(parseMemoryType('Feedback')).toBe('feedback');
  });

  it('非法值回退 project', () => {
    expect(parseMemoryType('hobby')).toBe('project');
    expect(parseMemoryType('')).toBe('project');
    expect(parseMemoryType(undefined)).toBe('project');
    expect(parseMemoryType(null)).toBe('project');
    expect(parseMemoryType(42)).toBe('project');
  });
});

describe('MEMORY_TYPE_SECTION_TITLES', () => {
  it('每类有分节标题', () => {
    expect(MEMORY_TYPE_SECTION_TITLES.user).toBe('用户偏好');
    expect(MEMORY_TYPE_SECTION_TITLES.feedback).toBe('反馈纠正');
    expect(MEMORY_TYPE_SECTION_TITLES.project).toBe('项目知识');
    expect(MEMORY_TYPE_SECTION_TITLES.reference).toBe('参考资料');
    expect(MEMORY_TYPE_SECTION_TITLES.session).toBe('会话结论');
  });
});
