// info 知识库分组 CRUD API handler
import { LogicFuncProps } from '../../../router';
import { KnowledgeGroupStore } from '../../../store/ai/knowledgeGroup';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';

// info 分组模型
interface KnowledgeGroup {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

// info 创建分组
type GroupCreateProps = LogicFuncProps<KnowledgeGroup, { name: string }>;
export async function createGroup(requestData: GroupCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return KnowledgeGroupStore.createGroup(body.name);
}

// info 分组列表
type GroupListProps = LogicFuncProps<KnowledgeGroup[], void>;
export async function listGroup(_requestData: GroupListProps) {
  return KnowledgeGroupStore.getGroupList();
}

// info 重命名分组
type GroupRenameProps = LogicFuncProps<void, { id: string; name: string }>;
export async function renameGroup(requestData: GroupRenameProps) {
  const {
    requestBody: { body },
  } = requestData;

  await KnowledgeGroupStore.renameGroup(body.id, body.name);
}

// info 删除分组
type GroupDeleteProps = LogicFuncProps<void, { id: string }>;
export async function deleteGroup(requestData: GroupDeleteProps) {
  const {
    requestBody: { body },
  } = requestData;

  // info 检查分组下是否有知识库
  const bases = await AIKnowledgeStore.getKnowledgeBasesByGroupId(body.id);
  if (bases.length > 0) {
    throw new Error(
      `分组下存在 ${bases.length} 个知识库，请先移动或删除知识库`,
    );
  }

  await KnowledgeGroupStore.deleteGroup(body.id);
}