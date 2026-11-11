/**
 * personaCardService — 角色卡导入、导出、预览与人设模式切换。
 */
import path from 'node:path';
import {
  cardToJsonText,
  compileCard,
  normalizeCardObject,
  parseCardFile,
  sanitizeCardFileName,
  summarizeCard,
  type SillyTavernCard,
} from './personaCardCodec';
import {
  createPersona,
  getPersonaState,
  updatePersona,
  type PersonaServiceDeps,
} from './personaService';
import { normalizePersonaConfig } from './personaCore';
import { defaultPersonaStore, type PersonaStore } from './personaStore';
import type { PersonaCardSummary, PersonaSummary } from './personaTypes';

/** 卡服务依赖 */
export interface PersonaCardServiceDeps {
  /** 人设存储 */
  store: PersonaStore;
  /** 人设服务依赖（测试注入） */
  personaDeps?: PersonaServiceDeps;
  /** 当前时间 */
  now: () => number;
}

/** 导入参数 */
export interface ImportCardInput {
  /** 文件名 */
  fileName: string;
  /** 原始字节 */
  bytes: Uint8Array;
  /** 目标人设（缺省新建） */
  personaId?: string;
  /** 覆盖名称（缺省用卡名） */
  name?: string;
}

/** 导入结果 */
export interface ImportCardResult {
  /** 人设摘要 */
  persona: PersonaSummary;
  /** 卡摘要 */
  card: PersonaCardSummary;
  /** 编译警告 */
  warnings: string[];
}

/** 导出结果 */
export interface ExportCardResult {
  /** 文件名 */
  fileName: string;
  /** base64 字节 */
  bytesBase64: string;
}

/** 卡预览 */
export interface CardPreview {
  /** 归一卡 */
  card: SillyTavernCard;
  /** 卡摘要 */
  summary: PersonaCardSummary;
}

/** 默认卡服务依赖 */
function defaultCardDeps(): PersonaCardServiceDeps {
  return {
    store: defaultPersonaStore,
    now: Date.now,
  };
}

/**
 * 导入角色卡（JSON/PNG）到新人设或指定人设
 * @param input 导入参数
 * @param deps 卡服务依赖
 * @returns 导入结果
 */
export async function importCard(
  input: ImportCardInput,
  deps: PersonaCardServiceDeps = defaultCardDeps(),
): Promise<ImportCardResult> {
  const parsed = parseCardFile(input.fileName, input.bytes);
  if (!parsed) {
    throw new Error('invalid-character-card');
  }
  const existing = input.personaId
    ? await getPersonaState(input.personaId, deps.personaDeps)
    : null;
  const cardName = input.name?.trim() || parsed.card.data.name;
  const persona = existing
    ? existing.summary
    : await createPersona(
        { name: cardName, source: 'card', libraryId: 'tavern' },
        deps.personaDeps,
      );

  const compiled = compileCard(parsed.card);
  const baseConfig = existing
    ? existing.config
    : normalizePersonaConfig(compiled.config);
  const config = normalizePersonaConfig({
    ...baseConfig,
    cardMode: {
      container: parsed.container,
      spec: parsed.card.spec,
      importedAt: deps.now(),
      originalFile: path.basename(input.fileName),
    },
  });

  await deps.store.writeCard(persona.id, parsed.card);
  await deps.store.writeOriginalCard(
    persona.id,
    parsed.container === 'png' ? 'png' : 'json',
    parsed.originalBytes,
  );
  if (parsed.card.data.character_book) {
    await deps.store.writeLorebook(persona.id, parsed.card.data.character_book);
  }
  await deps.store.writeConfig(persona.id, config);
  await deps.store.writeFiles(persona.id, compiled.files);

  const updated = await updatePersona(
    { id: persona.id, name: cardName, source: 'card' },
    deps.personaDeps,
  );
  return {
    persona: updated,
    card: summarizeCard(parsed.card, parsed.container),
    warnings: compiled.warnings,
  };
}

/**
 * 导出角色卡（原始容器或归一 JSON）
 * @param input 导出参数
 * @param deps 卡服务依赖
 * @returns 导出结果
 */
export async function exportCard(
  input: { id: string; format: 'original' | 'json' },
  deps: PersonaCardServiceDeps = defaultCardDeps(),
): Promise<ExportCardResult> {
  const state = await getPersonaState(input.id, deps.personaDeps);
  if (input.format === 'original') {
    const original = await deps.store.readOriginalCard(input.id);
    if (original) {
      return {
        fileName: `${sanitizeCardFileName(state.summary.name)}.${original.ext}`,
        bytesBase64: Buffer.from(original.bytes).toString('base64'),
      };
    }
  }
  const raw = await deps.store.readCard(input.id);
  const card = normalizeCardObject(raw);
  if (!card) {
    throw new Error('card-not-found');
  }
  return {
    fileName: `${sanitizeCardFileName(state.summary.name)}.json`,
    bytesBase64: Buffer.from(cardToJsonText(card), 'utf8').toString('base64'),
  };
}

/**
 * 读取角色卡预览
 * @param id 人设标识
 * @param deps 卡服务依赖
 * @returns 预览；非卡模式返回 null
 */
export async function readCardPreview(
  id: string,
  deps: PersonaCardServiceDeps = defaultCardDeps(),
): Promise<CardPreview | null> {
  const raw = await deps.store.readCard(id);
  const card = normalizeCardObject(raw);
  if (!card) {
    return null;
  }
  const state = await getPersonaState(id, deps.personaDeps);
  return {
    card,
    summary: summarizeCard(card, state.config.cardMode?.container ?? 'json'),
  };
}

/**
 * 将卡模式人设转为手动模式（保留卡文件供导出）
 * @param id 人设标识
 * @param deps 卡服务依赖
 * @returns 更新后的摘要
 */
export async function convertCardToManual(
  id: string,
  deps: PersonaCardServiceDeps = defaultCardDeps(),
): Promise<PersonaSummary> {
  return updatePersona({ id, source: 'manual' }, deps.personaDeps);
}
