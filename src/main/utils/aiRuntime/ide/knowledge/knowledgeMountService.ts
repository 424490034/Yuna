/**
 * knowledgeMountService — 知识库挂载业务服务
 *
 * 职责：挂载行增删改查（带知识库存在性/重复键校验）与有效挂载解析（读取存储后交给纯函数）。
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { KnowledgeMountStore } from '../../../nodeServer/store/ai/knowledgeMountStore';
import type { AIKnowledgeMount } from '../../../nodeServer/types/ai/knowledgeType';
import {
  normalizeMountDraft,
  projectPathKey,
  resolveEffectiveMountsCore,
  type EffectiveKnowledgeMount,
  type KnowledgeMountDraftInput,
} from './knowledgeMountCore';

// info 保存挂载入参（新增或编辑）
export type SaveKnowledgeMountInput = KnowledgeMountDraftInput;

/**
 * 列出全部挂载行
 * @returns 挂载列表
 */
export async function listKnowledgeMounts(): Promise<AIKnowledgeMount[]> {
  return await KnowledgeMountStore.listKnowledgeMounts();
}

/**
 * 保存挂载（无 id 新增；有 id 编辑），校验知识库存在与同目标同库唯一
 * @param input 挂载草稿
 * @returns 保存后的挂载实体
 */
export async function saveKnowledgeMount(input: SaveKnowledgeMountInput): Promise<AIKnowledgeMount> {
  // info 归一与参数校验
  const draft = normalizeMountDraft(input);
  // info 校验目标知识库存在
  const base = await AIKnowledgeStore.getKnowledgeDetail(draft.knowledgeBaseId);
  if (!base) {
    throw new Error(`知识库不存在: ${draft.knowledgeBaseId}`);
  }
  // info 读取全部挂载以做唯一键与编辑校验
  const all = await KnowledgeMountStore.listKnowledgeMounts();
  const targetKey =
    draft.targetKind === 'project' ? projectPathKey(draft.targetId) : draft.targetId;
  const duplicate = all.find(
    (row) =>
      row.id !== draft.id &&
      row.knowledgeBaseId === draft.knowledgeBaseId &&
      row.targetKind === draft.targetKind &&
      (row.targetKind === 'project'
        ? projectPathKey(row.targetId) === targetKey
        : row.targetId === targetKey),
  );
  if (duplicate) {
    throw new Error('该目标已存在相同知识库的挂载');
  }
  // info 编辑路径：必须存在原记录
  const now = +new Date();
  if (draft.id) {
    const existing = all.find((row) => row.id === draft.id);
    if (!existing) {
      throw new Error(`挂载不存在: ${draft.id}`);
    }
    await KnowledgeMountStore.updateKnowledgeMount(draft.id, {
      targetKind: draft.targetKind,
      targetId: draft.targetId,
      knowledgeBaseId: draft.knowledgeBaseId,
      enabled: draft.enabled,
      recallEnabled: draft.recallEnabled,
      writeMode: draft.writeMode,
      extractionInstructions: draft.extractionInstructions ?? '',
    });
    return {
      ...existing,
      targetKind: draft.targetKind,
      targetId: draft.targetId,
      knowledgeBaseId: draft.knowledgeBaseId,
      enabled: draft.enabled,
      recallEnabled: draft.recallEnabled,
      writeMode: draft.writeMode,
      extractionInstructions: draft.extractionInstructions ?? '',
      updatedAt: now,
    };
  }
  // info 新增路径
  const mount: AIKnowledgeMount = {
    id: KnowledgeMountStore.getId(),
    targetKind: draft.targetKind,
    targetId: draft.targetId,
    knowledgeBaseId: draft.knowledgeBaseId,
    enabled: draft.enabled,
    recallEnabled: draft.recallEnabled,
    writeMode: draft.writeMode,
    extractionInstructions: draft.extractionInstructions ?? '',
    createdAt: now,
    updatedAt: now,
  };
  await KnowledgeMountStore.createKnowledgeMount(mount);
  return mount;
}

/**
 * 删除挂载
 * @param id 挂载 ID
 */
export async function deleteKnowledgeMount(id: string): Promise<void> {
  const trimmed = typeof id === 'string' ? id.trim() : '';
  if (!trimmed) {
    throw new Error('挂载 ID 不能为空');
  }
  await KnowledgeMountStore.deleteKnowledgeMount(trimmed);
}

/**
 * 解析本轮有效挂载集合（实时读取知识库与挂载行）
 * @param params 线程、工作区根与本轮显式 @ 选择
 * @returns 有效挂载列表
 */
export async function resolveEffectiveMounts(params: {
  threadId: string;
  workspaceRoot?: string;
  explicitBaseIds?: readonly number[];
}): Promise<EffectiveKnowledgeMount[]> {
  // info 读取全部知识库（分页上限 5000）
  const basesResult = await AIKnowledgeStore.getKnowledgeList(1, 5000);
  // info 读取全部挂载行
  const mounts = await KnowledgeMountStore.listKnowledgeMounts();
  return resolveEffectiveMountsCore({
    bases: basesResult.list,
    mounts,
    threadId: params.threadId,
    workspaceRoot: params.workspaceRoot,
    explicitBaseIds: params.explicitBaseIds,
  });
}
