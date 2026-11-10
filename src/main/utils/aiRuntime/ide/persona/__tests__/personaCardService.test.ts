/**
 * personaCardService 单测：导入、导出、预览与卡模式切换。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AgentBehavior } from '../../prompts/agentBehaviorCore';
import {
  convertCardToManual,
  exportCard,
  importCard,
  readCardPreview,
  type PersonaCardServiceDeps,
} from '../personaCardService';
import { ensurePersonaRegistry } from '../personaMigration';
import { PersonaStore } from '../personaStore';
import { resetPersonaServiceCache, type PersonaServiceDeps } from '../personaService';

/** 默认旧行为档位 */
function legacyBehavior(): AgentBehavior {
  return {
    personality: 'default',
    delegationBias: 'gated',
    customIdentity: '',
    customPersona: '',
    agentName: '',
    userNickname: '',
    personalityNote: '',
  };
}

/** 构造测试卡 JSON */
function cardJson(name = '卡角色'): string {
  return JSON.stringify({
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name,
      description: '卡描述',
      personality: '冷静',
      scenario: '测试场景',
      first_mes: '你好，{{user}}。',
      mes_example: '{{char}}: 示例。',
      system_prompt: '保持简洁。',
      post_history_instructions: '',
      alternate_greetings: ['备选'],
      group_only_greetings: [],
      tags: ['测试'],
      creator: 'tester',
      character_version: '1.0',
      extensions: {},
      character_book: { entries: [{ keys: ['测试'], content: '世界' }] },
    },
  });
}

/** 构造临时依赖 */
async function makeDeps(): Promise<{
  deps: PersonaCardServiceDeps;
  cleanup: () => Promise<void>;
}> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-persona-card-'));
  const root = path.join(base, 'personas');
  const legacyRoot = path.join(base, 'personality');
  await fs.mkdir(legacyRoot, { recursive: true });
  const store = new PersonaStore({ root, legacyRoot });
  const personaDeps: PersonaServiceDeps = {
    store,
    ensureRegistry: () =>
      ensurePersonaRegistry({ store, readLegacyBehavior: legacyBehavior, now: () => 1000 }),
    notifyChanged: async () => undefined,
  };
  return {
    deps: { store, personaDeps, now: () => 2000 },
    cleanup: async () => {
      await fs.rm(base, { recursive: true, force: true });
    },
  };
}

beforeEach(() => {
  resetPersonaServiceCache();
});

describe('importCard', () => {
  it('导入 JSON 卡并写入卡文件、世界书与人格文件', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      const result = await importCard(
        {
          fileName: 'card.json',
          bytes: new TextEncoder().encode(cardJson()),
        },
        deps,
      );
      expect(result.persona.source).toBe('card');
      expect(result.persona.libraryId).toBe('tavern');
      expect(result.persona.name).toBe('卡角色');
      expect(result.card.worldBookEntries).toBe(1);
      expect(result.warnings).toContain('card-world-book-stored');

      const card = (await deps.store.readCard(result.persona.id)) as { data: { name: string } };
      expect(card.data.name).toBe('卡角色');
      const original = await deps.store.readOriginalCard(result.persona.id);
      expect(original?.ext).toBe('json');
      const config = (await deps.store.readConfigRaw(result.persona.id)) as {
        cardMode?: { container: string; originalFile: string };
      };
      expect(config.cardMode?.container).toBe('json');
      expect(config.cardMode?.originalFile).toBe('card.json');
      const files = await deps.store.readFiles(result.persona.id);
      expect(files.SOUL).toContain('卡描述');
      expect(files.SOUL).toContain('示例');
    } finally {
      await cleanup();
    }
  });

  it('非法卡抛出错误', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      await expect(
        importCard({ fileName: 'bad.txt', bytes: new TextEncoder().encode('bad') }, deps),
      ).rejects.toThrow('invalid-character-card');
    } finally {
      await cleanup();
    }
  });
});

describe('exportCard', () => {
  it('优先导出原始 JSON 容器', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      const raw = cardJson('导出角色');
      const imported = await importCard(
        { fileName: 'export.json', bytes: new TextEncoder().encode(raw) },
        deps,
      );
      const exported = await exportCard({ id: imported.persona.id, format: 'original' }, deps);
      expect(exported.fileName).toBe('导出角色.json');
      const text = Buffer.from(exported.bytesBase64, 'base64').toString('utf8');
      expect(JSON.parse(text).data.name).toBe('导出角色');
    } finally {
      await cleanup();
    }
  });

  it('导出归一 JSON 卡', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      const imported = await importCard(
        { fileName: 'card.json', bytes: new TextEncoder().encode(cardJson('JSON 导出')) },
        deps,
      );
      const exported = await exportCard({ id: imported.persona.id, format: 'json' }, deps);
      const card = JSON.parse(Buffer.from(exported.bytesBase64, 'base64').toString('utf8'));
      expect(card.spec).toBe('chara_card_v2');
      expect(card.data.name).toBe('JSON 导出');
    } finally {
      await cleanup();
    }
  });
});

describe('readCardPreview / convertCardToManual', () => {
  it('读取预览并切换为手动模式', async () => {
    const { deps, cleanup } = await makeDeps();
    try {
      const imported = await importCard(
        { fileName: 'card.json', bytes: new TextEncoder().encode(cardJson('预览角色')) },
        deps,
      );
      const preview = await readCardPreview(imported.persona.id, deps);
      expect(preview?.summary.name).toBe('预览角色');
      expect(preview?.summary.greetingCount).toBe(2);

      const manual = await convertCardToManual(imported.persona.id, deps);
      expect(manual.source).toBe('manual');
      // info 卡文件仍保留，可继续导出
      expect(await deps.store.readCard(imported.persona.id)).not.toBeNull();
    } finally {
      await cleanup();
    }
  });
});
