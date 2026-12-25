/**
 * knowledgeMountCore 单测：路径规范化、挂载草稿校验、项目→会话覆盖与显式临时挂载合并。
 */
import path from 'node:path';
import {
  normalizeMountDraft,
  normalizeProjectPath,
  projectPathKey,
  resolveEffectiveMountsCore,
  selectRecallMounts,
  selectWritableMounts,
} from '../knowledgeMountCore';
import type {
  AIKnowledgeModel,
  AIKnowledgeMount,
} from '../../../../../nodeServer/types/ai/knowledgeType';

// info 构造知识库
function makeBase(id: number, overrides: Partial<AIKnowledgeModel> = {}): AIKnowledgeModel {
  return {
    id,
    name: `库-${id}`,
    description: `描述-${id}`,
    rootPath: `D:/kb/${id}`,
    createTime: 1,
    updateTime: 1,
    chunkSize: 1024,
    chunkOverlap: 200,
    threshold: 0,
    documentCount: 10,
    searchMode: 'hybrid',
    hybridAlpha: 0.7,
    status: 'completed',
    ...overrides,
  };
}

// info 构造挂载行
function makeMount(overrides: Partial<AIKnowledgeMount>): AIKnowledgeMount {
  return {
    id: `m-${Math.random().toString(36).slice(2)}`,
    targetKind: 'project',
    targetId: 'D:/proj',
    knowledgeBaseId: 1,
    enabled: true,
    recallEnabled: true,
    writeMode: 'audit',
    extractionInstructions: '',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('路径规范化', () => {
  it('绝对路径统一正斜杠并去除末尾分隔符', () => {
    const raw = `${path.resolve('D:/proj')}${path.sep}${path.sep}`;
    expect(normalizeProjectPath(raw)).toBe(path.resolve('D:/proj').replace(/\\/gu, '/'));
    // info 根路径保留末尾斜杠（Windows 为盘符根，POSIX 为 /）
    expect(normalizeProjectPath('/')).toBe(path.resolve('/').replace(/\\/gu, '/'));
  });

  it('相对路径与空值返回空串', () => {
    expect(normalizeProjectPath('')).toBe('');
    expect(normalizeProjectPath('relative/path')).toBe('');
  });

  it('比较键在 Windows 忽略大小写', () => {
    const normalized = normalizeProjectPath('D:/Project');
    if (process.platform === 'win32') {
      expect(projectPathKey('d:/project')).toBe(normalized.toLowerCase());
    } else {
      expect(projectPathKey(normalized)).toBe(normalized);
    }
  });
});

describe('normalizeMountDraft', () => {
  it('项目挂载规范化目标路径并补默认值', () => {
    const draft = normalizeMountDraft({
      targetKind: 'project',
      targetId: 'D:/proj/',
      knowledgeBaseId: 3,
      enabled: true,
      recallEnabled: true,
      writeMode: 'audit',
      extractionInstructions: '  只收长期结论  ',
    });
    expect(draft.targetId.replace(/\\/gu, '/')).toBe(
      path.resolve('D:/proj').replace(/\\/gu, '/'),
    );
    expect(draft.extractionInstructions).toBe('只收长期结论');
  });

  it('会话挂载保留 threadId；空目标被拒绝', () => {
    expect(
      normalizeMountDraft({
        targetKind: 'session',
        targetId: ' thread-1 ',
        knowledgeBaseId: 1,
        enabled: true,
        recallEnabled: false,
        writeMode: 'none',
      }).targetId,
    ).toBe('thread-1');
    expect(() =>
      normalizeMountDraft({
        targetKind: 'session',
        targetId: '  ',
        knowledgeBaseId: 1,
        enabled: true,
        recallEnabled: true,
        writeMode: 'audit',
      }),
    ).toThrow(/会话 ID/);
  });

  it('非法目标类型、写入模式、知识库 ID、超长要求均报错', () => {
    const base = {
      targetKind: 'project' as const,
      targetId: 'D:/proj',
      knowledgeBaseId: 1,
      enabled: true,
      recallEnabled: true,
      writeMode: 'audit' as const,
    };
    expect(() => normalizeMountDraft({ ...base, targetKind: 'team' as never })).toThrow(/目标类型/);
    expect(() => normalizeMountDraft({ ...base, writeMode: 'write' as never })).toThrow(/写入模式/);
    expect(() => normalizeMountDraft({ ...base, knowledgeBaseId: 0 })).toThrow(/知识库 ID/);
    expect(() =>
      normalizeMountDraft({ ...base, extractionInstructions: 'a'.repeat(4001) }),
    ).toThrow(/4000/);
  });
});

describe('resolveEffectiveMountsCore', () => {
  it('项目挂载被会话覆盖/禁用，显式 @ 库以临时召回挂载并入', () => {
    const bases = [makeBase(1), makeBase(2), makeBase(3, { status: 'failed' }), makeBase(4)];
    const mounts = [
      makeMount({ targetId: 'D:/proj', knowledgeBaseId: 1, recallEnabled: true, writeMode: 'audit' }),
      makeMount({ targetId: 'D:/proj', knowledgeBaseId: 2, writeMode: 'direct' }),
      makeMount({ targetId: 'D:/proj', knowledgeBaseId: 4, enabled: false }),
      makeMount({
        targetKind: 'session',
        targetId: 'thread-1',
        knowledgeBaseId: 1,
        recallEnabled: false,
        writeMode: 'none',
        extractionInstructions: '会话覆盖',
      }),
      makeMount({ targetKind: 'session', targetId: 'thread-1', knowledgeBaseId: 2, enabled: false }),
      makeMount({ targetKind: 'session', targetId: 'thread-1', knowledgeBaseId: 4, writeMode: 'none' }),
    ];
    const effective = resolveEffectiveMountsCore({
      bases,
      mounts,
      threadId: 'thread-1',
      workspaceRoot: 'D:/proj/',
      explicitBaseIds: [1, 2, 3, 5],
    });
    expect(effective.map((m) => m.knowledgeBaseId)).toEqual([1, 2, 4]);
    const first = effective.find((m) => m.knowledgeBaseId === 1);
    expect(first).toMatchObject({
      source: 'session',
      recallEnabled: true,
      writeMode: 'none',
      extractionInstructions: '会话覆盖',
    });
    const second = effective.find((m) => m.knowledgeBaseId === 2);
    expect(second).toMatchObject({
      source: 'explicit',
      targetId: '',
      writeMode: 'none',
      recallEnabled: true,
    });
    expect(effective.find((m) => m.knowledgeBaseId === 4)?.source).toBe('session');
    expect(effective.some((m) => m.knowledgeBaseId === 3)).toBe(false);
    expect(effective.some((m) => m.knowledgeBaseId === 5)).toBe(false);
  });

  it('无工作区时项目挂载不生效，仅会话与显式生效', () => {
    const bases = [makeBase(1), makeBase(2)];
    const mounts = [
      makeMount({ targetId: 'D:/proj', knowledgeBaseId: 1 }),
      makeMount({ targetKind: 'session', targetId: 't2', knowledgeBaseId: 2 }),
    ];
    const effective = resolveEffectiveMountsCore({ bases, mounts, threadId: 't2' });
    expect(effective.map((m) => [m.knowledgeBaseId, m.source])).toEqual([[2, 'session']]);
  });

  it('按可召回/可写筛选', () => {
    const bases = [makeBase(1), makeBase(2)];
    const mounts = [
      makeMount({ knowledgeBaseId: 1, recallEnabled: true, writeMode: 'none' }),
      makeMount({ knowledgeBaseId: 2, recallEnabled: false, writeMode: 'direct' }),
    ];
    const effective = resolveEffectiveMountsCore({
      bases,
      mounts,
      threadId: 'thread-1',
      workspaceRoot: 'D:/proj',
    });
    expect(selectRecallMounts(effective).map((m) => m.knowledgeBaseId)).toEqual([1]);
    expect(selectWritableMounts(effective).map((m) => m.knowledgeBaseId)).toEqual([2]);
  });
});
