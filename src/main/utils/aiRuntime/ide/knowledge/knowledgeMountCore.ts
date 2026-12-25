/**
 * knowledgeMountCore — 知识库挂载解析与校验纯函数层
 *
 * 职责：项目路径规范化与比较键、挂载草稿校验、项目→会话覆盖/禁用、显式 @ 临时挂载合并。
 * 不直接访问数据库，由 knowledgeMountService 注入存储读取结果，便于单测。
 */
import { normalizeProjectPath, projectPathKey } from './knowledgeProjectPathCore';
import type {
  AIKnowledgeModel,
  AIKnowledgeMount,
  KnowledgeMountTargetKind,
  KnowledgeWriteMode,
} from '../../../nodeServer/types/ai/knowledgeType';

// info 合法的挂载目标类型
export const KNOWLEDGE_MOUNT_TARGET_KINDS: readonly KnowledgeMountTargetKind[] = ['project', 'session'];
// info 合法的写入模式
export const KNOWLEDGE_WRITE_MODES: readonly KnowledgeWriteMode[] = ['none', 'audit', 'direct'];
// info 回写补充要求最大长度
export const MOUNT_EXTRACTION_INSTRUCTIONS_MAX_CHARS = 4000;

// info 挂载草稿（新增/编辑入参）
export interface KnowledgeMountDraftInput {
  id?: string;
  targetKind: KnowledgeMountTargetKind;
  targetId: string;
  knowledgeBaseId: number;
  enabled: boolean;
  recallEnabled: boolean;
  writeMode: KnowledgeWriteMode;
  extractionInstructions?: string;
}

// info 有效挂载（解析后的运行时视图）
export interface EffectiveKnowledgeMount {
  /** 知识库 ID */
  knowledgeBaseId: number;
  /** 知识库名称 */
  name: string;
  /** 知识库描述 */
  description: string;
  /** 生效来源：项目/会话/本轮显式临时 */
  source: 'project' | 'session' | 'explicit';
  /** 生效目标 ID（显式临时为空串） */
  targetId: string;
  /** 挂载总开关 */
  enabled: boolean;
  /** 是否参与挂载地图与自动召回 */
  recallEnabled: boolean;
  /** 写入模式 */
  writeMode: KnowledgeWriteMode;
  /** 回写补充要求 */
  extractionInstructions: string;
  /** 会话继承自项目时的来源标记 */
  inheritedFrom?: 'project';
}

// info 解析挂载的输入
export interface ResolveMountsInput {
  /** 全部知识库 */
  bases: readonly AIKnowledgeModel[];
  /** 全部挂载行 */
  mounts: readonly AIKnowledgeMount[];
  /** 当前会话 ID */
  threadId: string;
  /** 当前工作区根路径（可空） */
  workspaceRoot?: string;
  /** 本轮显式 @ 选择的知识库 ID */
  explicitBaseIds?: readonly number[];
}

// info 路径工具从拆分模块转出，保持既有导入路径可用
export { normalizeProjectPath, projectPathKey } from './knowledgeProjectPathCore';

/**
 * 归一并校验挂载草稿
 * @param input 挂载入参
 * @returns 归一后的挂载草稿（含规范化 targetId 与默认值）
 * @throws 参数非法时抛出中文错误
 */
export function normalizeMountDraft(input: KnowledgeMountDraftInput): KnowledgeMountDraftInput {
  // info 校验目标类型
  if (!KNOWLEDGE_MOUNT_TARGET_KINDS.includes(input.targetKind)) {
    throw new Error('挂载目标类型非法，仅支持 project 或 session');
  }
  // info 校验写入模式
  if (!KNOWLEDGE_WRITE_MODES.includes(input.writeMode)) {
    throw new Error('写入模式非法，仅支持 none、audit 或 direct');
  }
  // info 校验知识库 ID
  if (!Number.isInteger(input.knowledgeBaseId) || input.knowledgeBaseId <= 0) {
    throw new Error('知识库 ID 必须为正整数');
  }
  // info 目标 ID 规范化与校验
  let targetId = '';
  if (input.targetKind === 'project') {
    targetId = normalizeProjectPath(input.targetId);
    if (!targetId) {
      throw new Error('项目挂载需要有效的绝对路径');
    }
  } else {
    targetId = (input.targetId ?? '').trim();
    if (!targetId) {
      throw new Error('会话挂载需要有效的会话 ID');
    }
  }
  // info 归一补充要求并校验长度
  const extractionInstructions = (input.extractionInstructions ?? '').trim();
  if (extractionInstructions.length > MOUNT_EXTRACTION_INSTRUCTIONS_MAX_CHARS) {
    throw new Error(`回写补充要求不能超过 ${MOUNT_EXTRACTION_INSTRUCTIONS_MAX_CHARS} 个字符`);
  }
  return {
    ...(input.id ? { id: input.id.trim() } : {}),
    targetKind: input.targetKind,
    targetId,
    knowledgeBaseId: input.knowledgeBaseId,
    enabled: input.enabled !== false,
    recallEnabled: input.recallEnabled !== false,
    writeMode: input.writeMode,
    extractionInstructions,
  };
}

/**
 * 解析本轮有效挂载集合（项目挂载 ← 会话覆盖 ∪ 显式 @ 临时挂载）
 * @param input 解析输入
 * @returns 按知识库 ID 升序的有效挂载列表
 */
export function resolveEffectiveMountsCore(input: ResolveMountsInput): EffectiveKnowledgeMount[] {
  // info 只保留可用知识库（失败库不参与）
  const baseMap = new Map<number, AIKnowledgeModel>();
  for (const base of input.bases) {
    if (base.status === 'failed') {
      continue;
    }
    baseMap.set(base.id, base);
  }
  const effective = new Map<number, EffectiveKnowledgeMount>();
  const projectKey = projectPathKey(input.workspaceRoot);
  // info 第一层：项目挂载（enabled=true 才生效）
  for (const row of input.mounts) {
    if (
      row.targetKind !== 'project' ||
      !projectKey ||
      projectPathKey(row.targetId) !== projectKey ||
      !row.enabled
    ) {
      continue;
    }
    const base = baseMap.get(row.knowledgeBaseId);
    if (!base) {
      continue;
    }
    effective.set(base.id, {
      knowledgeBaseId: base.id,
      name: base.name,
      description: base.description ?? '',
      source: 'project',
      targetId: row.targetId,
      enabled: true,
      recallEnabled: row.recallEnabled,
      writeMode: row.writeMode,
      extractionInstructions: row.extractionInstructions ?? '',
    });
  }
  // info 第二层：会话覆盖（enabled=false 阻断项目继承）
  for (const row of input.mounts) {
    if (row.targetKind !== 'session' || row.targetId !== input.threadId) {
      continue;
    }
    const base = baseMap.get(row.knowledgeBaseId);
    if (!base) {
      continue;
    }
    if (!row.enabled) {
      effective.delete(base.id);
      continue;
    }
    effective.set(base.id, {
      knowledgeBaseId: base.id,
      name: base.name,
      description: base.description ?? '',
      source: 'session',
      targetId: row.targetId,
      enabled: true,
      recallEnabled: row.recallEnabled,
      writeMode: row.writeMode,
      extractionInstructions: row.extractionInstructions ?? '',
    });
  }
  // info 第三层：本轮显式 @ 选库 → 临时可召回挂载（不写系统地图、不写回）
  for (const rawId of input.explicitBaseIds ?? []) {
    const base = baseMap.get(rawId);
    if (!base) {
      continue;
    }
    const existing = effective.get(base.id);
    if (existing) {
      existing.recallEnabled = true;
      continue;
    }
    effective.set(base.id, {
      knowledgeBaseId: base.id,
      name: base.name,
      description: base.description ?? '',
      source: 'explicit',
      targetId: '',
      enabled: true,
      recallEnabled: true,
      writeMode: 'none',
      extractionInstructions: '',
    });
  }
  // info 输出按知识库 ID 升序，保证稳定
  return [...effective.values()].sort((left, right) => left.knowledgeBaseId - right.knowledgeBaseId);
}

/**
 * 从有效挂载中筛出可召回项
 * @param mounts 有效挂载集合
 * @returns 可召回挂载
 */
export function selectRecallMounts(mounts: readonly EffectiveKnowledgeMount[]): EffectiveKnowledgeMount[] {
  return mounts.filter((mount) => mount.enabled && mount.recallEnabled);
}

/**
 * 从有效挂载中筛出可写项
 * @param mounts 有效挂载集合
 * @returns 可写挂载
 */
export function selectWritableMounts(mounts: readonly EffectiveKnowledgeMount[]): EffectiveKnowledgeMount[] {
  return mounts.filter((mount) => mount.enabled && mount.writeMode !== 'none');
}
