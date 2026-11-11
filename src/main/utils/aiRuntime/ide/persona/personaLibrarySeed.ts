/**
 * personaLibrarySeed — 开源库内置只读人设的幂等落盘。
 *
 * 仅补齐缺失条目；已存在的条目（含用户复制件）不会被覆盖。
 */
import { nextPersonaOrder, normalizePersonaConfig } from './personaCore';
import { BUILTIN_LIBRARY_PERSONAS } from './personaLibraryData';
import { defaultPersonaStore, type PersonaStore } from './personaStore';
import type { PersonaRegistry, PersonaSummary } from './personaTypes';

/**
 * 确保内置库人设存在
 * @param registry 当前注册表
 * @param store 人设存储
 * @returns 补齐后的注册表
 */
export async function ensureLibraryPersonas(
  registry: PersonaRegistry,
  store: PersonaStore = defaultPersonaStore,
): Promise<PersonaRegistry> {
  const next = structuredClone(registry);
  const existing = new Set(next.personas.map((item) => item.id));
  let changed = false;
  for (const seed of BUILTIN_LIBRARY_PERSONAS) {
    if (existing.has(seed.id)) {
      continue;
    }
    const now = Date.now();
    const summary: PersonaSummary = {
      id: seed.id,
      name: seed.name,
      enabled: true,
      source: 'manual',
      order: nextPersonaOrder(next),
      targets: [],
      createdAt: now,
      updatedAt: now,
      libraryId: seed.libraryId,
      readOnly: true,
      libraryPresetId: seed.libraryPresetId,
    };
    await store.ensurePersonaDir(seed.id);
    await store.writeConfig(
      seed.id,
      normalizePersonaConfig({
        agentName: seed.agentName,
        userNickname: seed.userNickname,
        injectionMode: 'append',
      }),
    );
    await store.writeFiles(seed.id, seed.files);
    next.personas.push(summary);
    existing.add(seed.id);
    changed = true;
  }
  if (changed) {
    next.revision += 1;
    await store.writeRegistry(next);
  }
  return next;
}
