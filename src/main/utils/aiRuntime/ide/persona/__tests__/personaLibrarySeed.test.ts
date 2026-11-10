/**
 * personaLibrarySeed 单测：内置库人设幂等落盘。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildDefaultRegistry } from '../personaCore';
import { ensureLibraryPersonas } from '../personaLibrarySeed';
import { PersonaStore } from '../personaStore';

/** 构造测试存储 */
async function makeStore(): Promise<{ store: PersonaStore; cleanup: () => Promise<void> }> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-persona-library-'));
  return {
    store: new PersonaStore({
      root: path.join(base, 'personas'),
      legacyRoot: path.join(base, 'personality'),
    }),
    cleanup: async () => {
      await fs.rm(base, { recursive: true, force: true });
    },
  };
}

it('补齐人格管理内置只读人设', async () => {
  const { store, cleanup } = await makeStore();
  try {
    const registry = buildDefaultRegistry(1);
    const seeded = await ensureLibraryPersonas(registry, store);
    const builtins = seeded.personas.filter((item) => item.readOnly);
    expect(builtins.map((item) => item.id)).toEqual(['lib_persona_manager']);
    expect(builtins[0].enabled).toBe(true);
    expect(builtins[0].libraryId).toBe('persona-manager');

    const managerFiles = await store.readFiles('lib_persona_manager');
    expect(managerFiles.SOUL).toContain('本鲸');
  } finally {
    await cleanup();
  }
});

it('重复执行不新增条目', async () => {
  const { store, cleanup } = await makeStore();
  try {
    const first = await ensureLibraryPersonas(buildDefaultRegistry(1), store);
    const second = await ensureLibraryPersonas(first, store);
    expect(second.personas).toHaveLength(first.personas.length);
    expect(second.revision).toBe(first.revision);
  } finally {
    await cleanup();
  }
});
