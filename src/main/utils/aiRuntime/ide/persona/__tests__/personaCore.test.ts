/**
 * personaCore 单测：注册表归一、工作区匹配与生效解析。
 */
import {
  DEFAULT_PERSONA_ID,
  buildDefaultRegistry,
  createPersonaId,
  isValidPersonaId,
  matchWorkspaceTarget,
  normalizeApplyScopes,
  normalizePersonaConfig,
  normalizeRegistry,
  normalizeTargets,
  resolveEffectivePersona,
} from '../personaCore';
import type { PersonaRegistry } from '../personaTypes';

/** 构造测试用注册表 */
function makeRegistry(personas: PersonaRegistry['personas'], active = 'a'): PersonaRegistry {
  return {
    version: 1,
    activePersonaId: active,
    applyScopes: { ide: true, harness: true, runtimes: false },
    stCompatEnabled: false,
    revision: 0,
    personas,
    threadOverrides: {},
  };
}

/** 构造测试用人设摘要 */
function persona(
  id: string,
  overrides: Partial<PersonaRegistry['personas'][number]> = {},
): PersonaRegistry['personas'][number] {
  return {
    id,
    name: id,
    enabled: true,
    source: 'manual',
    order: 0,
    targets: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('isValidPersonaId', () => {
  it('只接受字母数字下划线与短横线', () => {
    expect(isValidPersonaId('default')).toBe(true);
    expect(isValidPersonaId('p_abc-123')).toBe(true);
    expect(isValidPersonaId('../evil')).toBe(false);
    expect(isValidPersonaId('a/b')).toBe(false);
    expect(isValidPersonaId('')).toBe(false);
  });
});

describe('createPersonaId', () => {
  it('生成不重复的合法标识', () => {
    const existing = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const id = createPersonaId(existing);
      expect(isValidPersonaId(id)).toBe(true);
      expect(existing.has(id)).toBe(false);
      existing.add(id);
    }
  });
});

describe('normalizeTargets', () => {
  it('丢弃非法匹配方式、空值与非法正则', () => {
    expect(
      normalizeTargets([
        { match: 'exact', value: 'D:/work' },
        { match: 'bogus', value: 'x' },
        { match: 'prefix', value: '  ' },
        { match: 'regex', value: '[' },
      ]),
    ).toEqual([{ match: 'exact', value: 'D:/work' }]);
  });
});

describe('normalizeRegistry', () => {
  it('缺失注册表时回退默认', () => {
    const registry = normalizeRegistry(undefined);
    expect(registry.activePersonaId).toBe(DEFAULT_PERSONA_ID);
    expect(registry.personas).toHaveLength(1);
    expect(registry.personas[0].enabled).toBe(true);
  });

  it('去重并补齐默认人设', () => {
    const registry = normalizeRegistry({
      activePersonaId: 'a',
      personas: [persona('a'), persona('a'), persona('b' as string)],
    });
    expect(registry.personas.map((item) => item.id)).toEqual(['a', 'b', DEFAULT_PERSONA_ID]);
  });

  it('清理已移除库遗留的无归属只读条目', () => {
    const registry = normalizeRegistry({
      personas: [persona('orphan', { readOnly: true }), persona('kept')],
    });
    expect(registry.personas.map((item) => item.id)).toEqual(['kept', DEFAULT_PERSONA_ID]);
  });

  it('生效人设被停用时回落默认', () => {
    const registry = normalizeRegistry({
      activePersonaId: 'a',
      personas: [persona('a', { enabled: false })],
    });
    expect(registry.activePersonaId).toBe(DEFAULT_PERSONA_ID);
  });

  it('强制默认人设启用', () => {
    const registry = normalizeRegistry({
      activePersonaId: DEFAULT_PERSONA_ID,
      personas: [persona(DEFAULT_PERSONA_ID, { enabled: false })],
    });
    expect(registry.personas.find((item) => item.id === DEFAULT_PERSONA_ID)?.enabled).toBe(true);
  });

  it('保留开关与修订号', () => {
    const registry = normalizeRegistry({
      applyScopes: { ide: true, harness: false, runtimes: true },
      stCompatEnabled: true,
      revision: 7,
      personas: [],
    });
    expect(registry.applyScopes).toEqual({ ide: true, harness: false, runtimes: true });
    expect(registry.stCompatEnabled).toBe(true);
    expect(registry.revision).toBe(7);
  });
});

describe('normalizeApplyScopes', () => {
  it('存量 followOtherRuntimes=true 时三项全开', () => {
    expect(normalizeApplyScopes(undefined, true)).toEqual({
      ide: true,
      harness: true,
      runtimes: true,
    });
  });

  it('无存量标记时回落默认（ide+harness 开，runtimes 关）', () => {
    expect(normalizeApplyScopes(undefined, false)).toEqual({
      ide: true,
      harness: true,
      runtimes: false,
    });
  });

  it('显式传入时按值归一，缺省键补默认', () => {
    expect(normalizeApplyScopes({ ide: false, harness: true }, false)).toEqual({
      ide: false,
      harness: true,
      runtimes: false,
    });
  });

  it('非法输入回落默认', () => {
    expect(normalizeApplyScopes('bogus', false)).toEqual({
      ide: true,
      harness: true,
      runtimes: false,
    });
  });
});

describe('matchWorkspaceTarget', () => {
  it('按匹配方式返回优先级', () => {
    expect(matchWorkspaceTarget({ match: 'exact', value: 'D:/work' }, 'D:\\work')).toBe(0);
    expect(matchWorkspaceTarget({ match: 'prefix', value: 'd:/wo' }, 'D:/work/app')).toBe(1);
    expect(matchWorkspaceTarget({ match: 'contains', value: 'work' }, 'D:/my-work/app')).toBe(2);
    expect(matchWorkspaceTarget({ match: 'regex', value: 'work$' }, 'D:/work')).toBe(3);
  });

  it('空工作区或空规则不匹配', () => {
    expect(matchWorkspaceTarget({ match: 'prefix', value: 'd:/' }, '')).toBe(-1);
    expect(matchWorkspaceTarget({ match: 'prefix', value: '' }, 'D:/work')).toBe(-1);
  });

  it('非法正则不匹配且不抛错', () => {
    expect(matchWorkspaceTarget({ match: 'regex', value: '[' }, 'D:/work')).toBe(-1);
  });
});

describe('resolveEffectivePersona', () => {
  it('工作区命中优先于全局生效', () => {
    const registry = makeRegistry(
      [
        persona('a', { order: 1 }),
        persona('b', { order: 2, targets: [{ match: 'exact', value: 'D:/work' }] }),
      ],
      'a',
    );
    expect(resolveEffectivePersona(registry, 'D:/work')).toEqual({
      personaId: 'b',
      matchedBy: 'workspace',
    });
  });

  it('精确优先于前缀、包含与正则', () => {
    const registry = makeRegistry([
      persona('regex', { order: 0, targets: [{ match: 'regex', value: 'work' }] }),
      persona('contains', { order: 1, targets: [{ match: 'contains', value: 'work' }] }),
      persona('prefix', { order: 2, targets: [{ match: 'prefix', value: 'D:/work' }] }),
      persona('exact', { order: 3, targets: [{ match: 'exact', value: 'D:/work' }] }),
    ]);
    expect(resolveEffectivePersona(registry, 'D:/work').personaId).toBe('exact');
  });

  it('同具体度按 order 再按列表顺序', () => {
    const registry = makeRegistry([
      persona('first', { order: 5, targets: [{ match: 'prefix', value: 'D:/' }] }),
      persona('second', { order: 1, targets: [{ match: 'prefix', value: 'D:/' }] }),
    ]);
    expect(resolveEffectivePersona(registry, 'D:/work').personaId).toBe('second');
  });

  it('停用人设不参与匹配', () => {
    const registry = makeRegistry([
      persona('a', { enabled: true }),
      persona('b', { enabled: false, targets: [{ match: 'exact', value: 'D:/work' }] }),
    ]);
    expect(resolveEffectivePersona(registry, 'D:/work')).toEqual({
      personaId: 'a',
      matchedBy: 'global',
    });
  });

  it('酒馆条目不参与人设生效解析', () => {
    const registry = makeRegistry(
      [
        persona('base'),
        persona('tavern-card', {
          libraryId: 'tavern',
          targets: [{ match: 'prefix', value: 'D:/' }],
        }),
      ],
      'tavern-card',
    );
    expect(resolveEffectivePersona(registry, 'D:/work').personaId).toBe(DEFAULT_PERSONA_ID);
    registry.threadOverrides['t1'] = 'tavern-card';
    expect(resolveEffectivePersona(registry, 'D:/work', 't1').personaId).toBe(
      DEFAULT_PERSONA_ID,
    );
  });

  it('线程覆盖优先于工作区规则与全局', () => {
    const registry = makeRegistry(
      [
        persona('a'),
        persona('b', { targets: [{ match: 'prefix', value: 'D:/work' }] }),
        persona('thread-only'),
      ],
      'a',
    );
    registry.threadOverrides['t1'] = 'thread-only';
    expect(resolveEffectivePersona(registry, 'D:/work', 't1')).toEqual({
      personaId: 'thread-only',
      matchedBy: 'thread',
    });
    expect(resolveEffectivePersona(registry, 'D:/work', 't2').personaId).toBe('b');
  });

  it('未命中回落全局，再回落默认', () => {
    const registry = makeRegistry([persona('a')], 'a');
    expect(resolveEffectivePersona(registry, 'D:/other')).toEqual({
      personaId: 'a',
      matchedBy: 'global',
    });
    const fallback = makeRegistry([persona('a', { enabled: false })], 'a');
    expect(resolveEffectivePersona(fallback, 'D:/other').personaId).toBe(DEFAULT_PERSONA_ID);
  });
});

describe('normalizePersonaConfig', () => {
  it('复用 agentBehavior 归一', () => {
    const config = normalizePersonaConfig({ personality: 'sweet', customPersona: '太短' });
    expect(config.version).toBe(1);
    expect(config.personality).toBe('sweet');
    expect(config.customPersona).toBe('');
    expect(config.delegationBias).toBe('gated');
  });
});

describe('buildDefaultRegistry', () => {
  it('默认人设启用且全局生效', () => {
    const registry = buildDefaultRegistry(10);
    expect(registry.activePersonaId).toBe(DEFAULT_PERSONA_ID);
    expect(registry.personas[0].enabled).toBe(true);
    expect(registry.personas[0].createdAt).toBe(10);
  });
});
