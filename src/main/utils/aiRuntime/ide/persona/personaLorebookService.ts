/**
 * personaLorebookService — 生效人设世界书读取、扫描与轮次注入编排。
 *
 * 仅当 SillyTavern 总开关开启时注入；命中内容进入轮次上下文块，
 * atDepth 且角色为 user/assistant 的条目插入历史深度。
 */
import {
  createEmptyLorebookThreadState,
  matchLorebook,
  normalizeLorebook,
  summarizeLorebook,
} from './personaLorebookCore';
import { normalizeCardObject } from './personaCardCodec';
import { readLorebookThreadState, saveLorebookThreadState } from './personaLorebookState';
import { defaultPersonaStore, type PersonaStore } from './personaStore';
import {
  getPersonaState,
  resolveEffectivePersonaState,
} from './personaService';
import type { EffectivePersona } from './personaTypes';
import type {
  LorebookDepthEntry,
  LorebookGlobalScanData,
  LorebookMatchedEntry,
  LorebookScanResult,
  LorebookSummary,
  LorebookThreadState,
} from './personaLorebookTypes';

/** 预览默认上下文窗口 */
const PREVIEW_CONTEXT_TOKENS = 128_000;

/** 预览轮次（跳过 delay/cooldown 区间） */
const PREVIEW_TURN = 1_000_000;

/** 世界书服务依赖 */
export interface PersonaLorebookServiceDeps {
  /** 人设存储 */
  store: PersonaStore;
  /** 解析生效人设 */
  resolveEffective: (workspaceKey?: string, threadId?: string) => Promise<EffectivePersona>;
  /** 读取指定人设状态 */
  readPersonaState: (id: string) => Promise<{
    summary: EffectivePersona['summary'];
    config: EffectivePersona['config'];
    files: EffectivePersona['files'];
  }>;
  /** 读取线程状态 */
  readThreadState: (personaId: string, threadId: string) => Promise<LorebookThreadState>;
  /** 保存线程状态 */
  saveThreadState: (
    personaId: string,
    threadId: string,
    state: LorebookThreadState,
  ) => Promise<void>;
}

/** 默认依赖 */
function defaultDeps(): PersonaLorebookServiceDeps {
  return {
    store: defaultPersonaStore,
    resolveEffective: (workspaceKey, threadId) =>
      resolveEffectivePersonaState(workspaceKey, threadId),
    readPersonaState: (id) => getPersonaState(id),
    readThreadState: (personaId, threadId) =>
      readLorebookThreadState(personaId, threadId, defaultPersonaStore),
    saveThreadState: (personaId, threadId, state) =>
      saveLorebookThreadState(personaId, threadId, state, defaultPersonaStore),
  };
}

/** 轮次世界书注入结果 */
export interface EffectiveLorebookTurn {
  /** 人设标识 */
  personaId: string;
  /** 轮次上下文块 */
  blockText: string | null;
  /** 历史深度条目 */
  depthEntries: LorebookDepthEntry[];
  /** 命中条目 */
  matched: LorebookMatchedEntry[];
  /** 是否预算溢出 */
  overflowed: boolean;
}

/** 预览结果 */
export interface LorebookPreviewResult {
  /** 世界书摘要 */
  summary: LorebookSummary;
  /** 命中条目 */
  matched: LorebookMatchedEntry[];
}

/**
 * 构造全局扫描数据
 * @param state 生效人设
 * @param card 归一角色卡
 * @returns 扫描数据
 */
function buildGlobalScanData(
  state: EffectivePersona,
  card: ReturnType<typeof normalizeCardObject>,
): LorebookGlobalScanData {
  if (card) {
    return {
      personaDescription: state.files.USER,
      characterDescription: card.data.description,
      characterPersonality: card.data.personality,
      characterDepthPrompt: card.data.system_prompt,
      scenario: card.data.scenario,
      creatorNotes: card.data.creator_notes,
    };
  }
  return {
    personaDescription: state.files.USER,
    characterDescription: state.files.SOUL,
    characterPersonality: state.config.personality === 'default' ? '' : state.config.personality,
    characterDepthPrompt: state.files.AGENTS,
    scenario: '',
    creatorNotes: '',
  };
}

/**
 * 解析人设名与用户称呼
 * @param state 生效人设
 * @param card 归一角色卡
 * @returns 角色名与用户称呼
 */
function resolveNames(
  state: EffectivePersona,
  card: ReturnType<typeof normalizeCardObject>,
): { charName: string; userName: string } {
  return {
    charName: card?.data.name || state.config.agentName || state.summary.name,
    userName: state.config.userNickname || '用户',
  };
}

/**
 * 读取人设世界书摘要（设置页只读展示）
 * @param id 人设标识
 * @param store 人设存储
 * @returns 摘要或 null
 */
export async function readPersonaLorebookSummary(
  id: string,
  store: PersonaStore = defaultPersonaStore,
): Promise<LorebookSummary | null> {
  const raw = await store.readLorebook(id);
  if (!raw) {
    return null;
  }
  const lorebook = normalizeLorebook(raw);
  return lorebook.entries.length > 0 ? summarizeLorebook(lorebook) : null;
}

/**
 * 预览世界书命中（忽略概率与计时效果）
 * @param input 预览输入
 * @param store 人设存储
 * @returns 预览结果或 null
 */
export async function previewPersonaLorebookMatch(
  input: { id: string; text: string; maxContextTokens?: number },
  deps: PersonaLorebookServiceDeps = defaultDeps(),
): Promise<LorebookPreviewResult | null> {
  const raw = await deps.store.readLorebook(input.id);
  if (!raw) {
    return null;
  }
  const lorebook = normalizeLorebook(raw);
  if (lorebook.entries.length === 0) {
    return null;
  }
  const persona = await deps.readPersonaState(input.id);
  const card = normalizeCardObject(await deps.store.readCard(input.id));
  const state: EffectivePersona = {
    personaId: persona.summary.id,
    revision: 0,
    summary: persona.summary,
    config: persona.config,
    files: persona.files,
    matchedBy: 'global',
    stCompatEnabled: true,
  };
  const names = resolveNames(state, card);
  const scan = matchLorebook({
    lorebook,
    messages: [input.text],
    globalScanData: buildGlobalScanData(state, card),
    charName: names.charName,
    userName: names.userName,
    turn: PREVIEW_TURN,
    maxContextTokens: input.maxContextTokens ?? PREVIEW_CONTEXT_TOKENS,
    state: createEmptyLorebookThreadState(PREVIEW_TURN),
    rng: () => 0,
  });
  return { summary: summarizeLorebook(lorebook), matched: scan.matched };
}

/**
 * 构造生效人设的本轮世界书注入
 * @param input 注入输入
 * @param deps 服务依赖
 * @returns 注入结果或 null
 */
export async function buildEffectivePersonaLorebookTurn(
  input: {
    workspaceKey?: string;
    threadId?: string;
    messages: string[];
    turn: number;
    maxContextTokens: number;
  },
  deps: PersonaLorebookServiceDeps = defaultDeps(),
): Promise<EffectiveLorebookTurn | null> {
  const state = await deps.resolveEffective(input.workspaceKey, input.threadId);
  if (!state.stCompatEnabled) {
    return null;
  }
  const raw = await deps.store.readLorebook(state.personaId);
  if (!raw) {
    return null;
  }
  const lorebook = normalizeLorebook(raw);
  if (lorebook.entries.length === 0) {
    return null;
  }
  const card = normalizeCardObject(await deps.store.readCard(state.personaId));
  const names = resolveNames(state, card);
  const threadState = input.threadId
    ? await deps.readThreadState(state.personaId, input.threadId)
    : createEmptyLorebookThreadState(input.turn);
  const scan: LorebookScanResult = matchLorebook({
    lorebook,
    messages: input.messages,
    globalScanData: buildGlobalScanData(state, card),
    charName: names.charName,
    userName: names.userName,
    turn: input.turn,
    maxContextTokens: input.maxContextTokens,
    state: threadState,
  });
  if (input.threadId) {
    await deps.saveThreadState(state.personaId, input.threadId, scan.state);
  }
  return {
    personaId: state.personaId,
    blockText: scan.blockText,
    depthEntries: scan.depthEntries,
    matched: scan.matched,
    overflowed: scan.overflowed,
  };
}
