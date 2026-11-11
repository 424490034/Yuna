/**
 * personaStore / personaMigration 单测：目录隔离、迁移与幂等。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AgentBehavior } from '../../prompts/agentBehaviorCore';
import { DEFAULT_PERSONA_ID } from '../personaCore';
import { ensurePersonaRegistry, type PersonaMigrationDeps } from '../personaMigration';
import { PersonaStore } from '../personaStore';

/** 构造测试用旧行为档位 */
function legacyBehavior(): AgentBehavior {
  return {
    personality: 'sweet',
    delegationBias: 'eager',
    customIdentity: '旧身份',
    customPersona: '旧的自定义人设内容',
    agentName: '旧助手',
    userNickname: '旧称呼',
    personalityNote: '旧补充',
  };
}

/** 创建临时目录 */
async function makeTempRoot(): Promise<{ root: string; legacyRoot: string; cleanup: () => Promise<void> }> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-persona-'));
  const root = path.join(base, 'personas');
  const legacyRoot = path.join(base, 'personality');
  await fs.mkdir(legacyRoot, { recursive: true });
  return {
    root,
    legacyRoot,
    cleanup: async () => {
      await fs.rm(base, { recursive: true, force: true });
    },
  };
}

/** 构造迁移依赖 */
function makeDeps(root: string, legacyRoot: string): PersonaMigrationDeps {
  return {
    store: new PersonaStore({ root, legacyRoot }),
    readLegacyBehavior: legacyBehavior,
    now: () => 1000,
  };
}

describe('PersonaStore', () => {
  it('拒绝非法人设标识', () => {
    const store = new PersonaStore({ root: 'C:/tmp/personas', legacyRoot: 'C:/tmp/personality' });
    expect(() => store.personaDir('../evil')).toThrow('invalid-persona-id');
    expect(() => store.personaDir('a/b')).toThrow('invalid-persona-id');
  });

  it('读写配置与 Markdown 文件', async () => {
    const temp = await makeTempRoot();
    try {
      const store = new PersonaStore({ root: temp.root, legacyRoot: temp.legacyRoot });
      await store.writeConfig('p_test', { version: 1, agentName: '甲' });
      await store.writeFile('p_test', 'SOUL', '灵魂');
      expect(await store.readConfigRaw('p_test')).toEqual({ version: 1, agentName: '甲' });
      expect((await store.readFiles('p_test')).SOUL).toBe('灵魂');
      expect(await store.listPersonaIds()).toEqual(['p_test']);
      await store.deletePersonaDir('p_test');
      expect(await store.listPersonaIds()).toEqual([]);
    } finally {
      await temp.cleanup();
    }
  });
});

describe('ensurePersonaRegistry', () => {
  it('首次迁移复制旧文件并写入默认人设配置', async () => {
    const temp = await makeTempRoot();
    try {
      await fs.writeFile(path.join(temp.legacyRoot, 'SOUL.md'), '旧灵魂', 'utf8');
      await fs.writeFile(path.join(temp.legacyRoot, 'USER.md'), '旧用户', 'utf8');
      const deps = makeDeps(temp.root, temp.legacyRoot);
      const registry = await ensurePersonaRegistry(deps);
      expect(registry.activePersonaId).toBe(DEFAULT_PERSONA_ID);
      expect(registry.personas.find((item) => item.id === DEFAULT_PERSONA_ID)?.enabled).toBe(true);
      const files = await deps.store.readFiles(DEFAULT_PERSONA_ID);
      expect(files.SOUL).toBe('旧灵魂');
      expect(files.USER).toBe('旧用户');
      const config = (await deps.store.readConfigRaw(DEFAULT_PERSONA_ID)) as Record<string, unknown>;
      expect(config.personality).toBe('sweet');
      expect(config.agentName).toBe('旧助手');
    } finally {
      await temp.cleanup();
    }
  });

  it('重复调用保持幂等', async () => {
    const temp = await makeTempRoot();
    try {
      const deps = makeDeps(temp.root, temp.legacyRoot);
      const first = await ensurePersonaRegistry(deps);
      const second = await ensurePersonaRegistry(deps);
      expect(second.personas.map((item) => item.id)).toEqual(first.personas.map((item) => item.id));
    } finally {
      await temp.cleanup();
    }
  });

  it('注册表损坏时备份并重建', async () => {
    const temp = await makeTempRoot();
    try {
      await fs.mkdir(temp.root, { recursive: true });
      await fs.writeFile(path.join(temp.root, 'registry.json'), '{ broken', 'utf8');
      const deps = makeDeps(temp.root, temp.legacyRoot);
      const registry = await ensurePersonaRegistry(deps);
      expect(registry.activePersonaId).toBe(DEFAULT_PERSONA_ID);
      const files = await fs.readdir(temp.root);
      expect(files.some((name) => name.startsWith('registry.json.bak-'))).toBe(true);
    } finally {
      await temp.cleanup();
    }
  });

  it('已有注册表缺少目录时自动补齐', async () => {
    const temp = await makeTempRoot();
    try {
      const deps = makeDeps(temp.root, temp.legacyRoot);
      await fs.mkdir(temp.root, { recursive: true });
      await fs.writeFile(
        path.join(temp.root, 'registry.json'),
        JSON.stringify({
          version: 1,
          activePersonaId: 'p_missing',
          personas: [
            { id: 'p_missing', name: '缺失', enabled: true, source: 'manual', order: 1, targets: [] },
          ],
        }),
        'utf8',
      );
      const registry = await ensurePersonaRegistry(deps);
      expect(registry.personas.map((item) => item.id)).toContain('p_missing');
      expect(await deps.store.personaDirExists('p_missing')).toBe(true);
      const config = (await deps.store.readConfigRaw('p_missing')) as Record<string, unknown>;
      expect(config.personality).toBe('default');
    } finally {
      await temp.cleanup();
    }
  });
});
