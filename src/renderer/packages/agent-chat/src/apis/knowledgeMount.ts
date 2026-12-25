// info 知识库挂载管理 API（nodeServer POST 通道）
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

// info 挂载目标类型（项目 / 会话）
export type KnowledgeMountTargetKind = 'project' | 'session';
// info 挂载写入模式（仅召回 / 审核写入 / 直接写入）
export type KnowledgeWriteMode = 'none' | 'audit' | 'direct';

// info 挂载记录
export interface KnowledgeMountRecord {
  /** 挂载 ID */
  id: string;
  /** 项目或会话 */
  targetKind: KnowledgeMountTargetKind;
  /** 目标路径或 threadId */
  targetId: string;
  /** 知识库 ID */
  knowledgeBaseId: number;
  /** 挂载总开关 */
  enabled: boolean;
  /** 是否参与自动召回 */
  recallEnabled: boolean;
  /** 写入模式 */
  writeMode: KnowledgeWriteMode;
  /** 挂载级回写补充要求 */
  extractionInstructions: string;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

// info 保存挂载入参
export interface KnowledgeMountDraft {
  /** 编辑时携带 */
  id?: string;
  targetKind: KnowledgeMountTargetKind;
  targetId: string;
  knowledgeBaseId: number;
  enabled: boolean;
  recallEnabled: boolean;
  writeMode: KnowledgeWriteMode;
  extractionInstructions?: string;
}

// info 有效挂载视图（会话/项目解析结果）
export interface EffectiveKnowledgeMountView {
  knowledgeBaseId: number;
  name: string;
  description: string;
  source: 'project' | 'session' | 'explicit';
  targetId: string;
  enabled: boolean;
  recallEnabled: boolean;
  writeMode: KnowledgeWriteMode;
  extractionInstructions: string;
}

// info 挂载列表响应
export interface KnowledgeMountListResp {
  mounts: KnowledgeMountRecord[];
  effective?: EffectiveKnowledgeMountView[];
}

/** 拉取挂载列表与当前有效挂载（手动触发） */
export const useKnowledgeMountList = () =>
  useRequest<KnowledgeMountListResp, { threadId?: string; workspaceRoot?: string }>(
    { url: NodeIPCServerUrl.AIKnowledgeMountList, method: 'post' },
    { manual: true },
  );

/** 新增/编辑挂载 */
export const useKnowledgeMountSave = () =>
  useRequest<{ mount: KnowledgeMountRecord }, { mount: KnowledgeMountDraft }>(
    { url: NodeIPCServerUrl.AIKnowledgeMountSave, method: 'post' },
    { manual: true },
  );

/** 删除挂载 */
export const useKnowledgeMountDelete = () =>
  useRequest<Record<string, never>, { id: string }>(
    { url: NodeIPCServerUrl.AIKnowledgeMountDelete, method: 'post' },
    { manual: true },
  );
