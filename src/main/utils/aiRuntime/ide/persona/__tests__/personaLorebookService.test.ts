/**
 * personaLorebookService 单测：生效人设世界书注入、开关门禁与匹配预览。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizePersonaConfig } from '../personaCore';
import { PersonaStore } from '../personaStore';
import {
  buildEffectivePersonaLorebookTurn,
  previewPersonaLorebookMatch,
  readPersonaLorebookSummary,
  type PersonaLorebookServiceDeps,
} from '../personaLorebookService';
import { readLorebookThreadState, saveLorebookThreadState } from '../personaLorebookState';
import type { EffectivePersona, PersonaSummary } from '../personaTypes';

/** 构造测试依赖 */
async function makeDeps(stCompatEnabled = true): Promise<{
  deps: PersonaLorebookServiceDeps;
  persona: EffectivePersona;
  cleanup: () => Promise<void>;
}> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-persona-lorebook-service-'));
  const store = new PersonaStore({
    root: path.join(base, 'personas'),
    legacyRoot: path.join(base, 'personality'),
  });
  const summary: PersonaSummary = {
    id: 'p1',
    name: '测试人设',
    enabled: true,
    source: 'card',
    order: 0,
    targets: [],
    createdAt: 1,
    updatedAt: 1,
  };
  const config = normalizePersonaConfig({ agentName: '卡角色', userNickname: '旅人' });
  const files = { IDENTITY: '', SOUL: '灵魂', AGENTS: '', USER: '用户设定' };
  await store.writeConfig('p1', config);
  await store.writeFiles('p1', files);
  await store.writeLorebook('p1', {
    name: '测试世界书',
    entries: [
      { keys: ['alpha'], content: '世界内容' },
      { keys: ['alpha'], content: '深度内容', extensions: { position: 4, depth: 2, role: 1 } },
    ],
  });
  const persona: EffectivePersona = {
    personaId: 'p1',
    revision: 1,
    summary,
    config,
    files,
    matchedBy: 'global',
    stCompatEnabled,
  };
  const deps: PersonaLorebookServiceDeps = {
    store,
    resolveEffective: async () => persona,
    readPersonaState: async () => ({ summary, config, files }),
    readThreadState: (personaId, threadId) => readLorebookThreadState(personaId, threadId, store),
    saveThreadState: (personaId, threadId, state) =>
      saveLorebookThreadState(personaId, threadId, state, store),
  };
  return {
    deps,
    persona,
    cleanup: async () => {
      await fs.rm(base, { recursive: true, force: true });
    },
  };
}

describe('buildEffectivePersonaLorebookTurn', () => {
  it('总开关关闭时不注入', async () => {
    const { deps, cleanup } = await makeDeps(false);
    try {
      const result = await buildEffectivePersonaLorebookTurn(
        { threadId: 't1', messages: ['alpha'], turn: 1, maxContextTokens: 128_000 },
        deps,
      );
      expect(result).toBeNull();
    } finally {
      await cleanup();
    }
  });

  it('命中条目进入轮次块并拆分深度条目', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      const result = await buildEffectivePersonaLorebookTurn(
        { threadId: 't1', messages: ['alpha'], turn: 1, maxContextTokens: 128_000 },
        deps,
      );
      expect(result?.blockText).toContain('世界内容');
      expect(result?.blockText).not.toContain('深度内容');
      expect(result?.depthEntries).toEqual([{ depth: 2, role: 'user', content: '深度内容' }]);
      const state = await readLorebookThreadState('p1', 't1', deps.store);
      expect(state.turn).toBe(1);
    } finally {
      await cleanup();
    }
  });

  it('无世界书时返回 null', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      await deps.store.deletePersonaDir('p1');
      const result = await buildEffectivePersonaLorebookTurn(
        { threadId: 't1', messages: ['alpha'], turn: 1, maxContextTokens: 128_000 },
        deps,
      );
      expect(result).toBeNull();
    } finally {
      await cleanup();
    }
  });
});

describe('readPersonaLorebookSummary / previewPersonaLorebookMatch', () => {
  it('读取摘要并预览匹配', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      const summary = await readPersonaLorebookSummary('p1', deps.store);
      expect(summary?.entryCount).toBe(2);
      expect(summary?.enabledCount).toBe(2);

      const preview = await previewPersonaLorebookMatch(
        { id: 'p1', text: 'alpha' },
        deps,
      );
      expect(preview?.matched.map((entry) => entry.content)).toEqual(['世界内容', '深度内容']);
      const miss = await previewPersonaLorebookMatch({ id: 'p1', text: '无关' }, deps);
      expect(miss?.matched).toHaveLength(0);
    } finally {
      await cleanup();
    }
  });

  it('无世界书返回 null', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      expect(await readPersonaLorebookSummary('missing', deps.store)).toBeNull();
      expect(
        await previewPersonaLorebookMatch({ id: 'missing', text: 'alpha' }, deps),
      ).toBeNull();
    } finally {
      await cleanup();
    }
  });
});
