// info 知识库恢复 API handler
import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import type { AIKnowledgeModel } from '../../../types/ai/knowledgeType';
import { reindexBase } from '../../../../ai/tools/repository/ReindexService';
import { aiLogger } from '../../../../logger';
import * as path from 'path';
import * as fs from 'fs';

type AIKnowledgeRestoreProps = LogicFuncProps<
  AIKnowledgeModel,
  { sourceBaseId: number; name?: string }
>;

// info 恢复知识库：复制源知识库配置和内容，创建新知识库
export default async function (requestData: AIKnowledgeRestoreProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { sourceBaseId, name } = body;

  // info 获取源知识库
  const sourceBase = await AIKnowledgeStore.getKnowledgeDetail(sourceBaseId);
  if (!sourceBase) {
    throw new Error('源知识库不存在');
  }

  // info 创建新知识库（保留原 RAG 配置）
  const newName = name || `${sourceBase.name} (恢复)`;
  const newRootPath = path.join(
    path.dirname(sourceBase.rootPath),
    `restored_${Date.now()}`,
  );

  // info 复制源知识库文件到新目录
  if (fs.existsSync(sourceBase.rootPath)) {
    fs.cpSync(sourceBase.rootPath, newRootPath, { recursive: true });
  } else {
    fs.mkdirSync(newRootPath, { recursive: true });
  }

  const newBase = await AIKnowledgeStore.createKnowledge({
    name: newName,
    description: sourceBase.description,
    rootPath: newRootPath,
    chunkSize: sourceBase.chunkSize,
    chunkOverlap: sourceBase.chunkOverlap,
    embeddingModelId: sourceBase.embeddingModelId,
    dimensions: sourceBase.dimensions,
    rerankModelId: sourceBase.rerankModelId,
    threshold: sourceBase.threshold,
    documentCount: sourceBase.documentCount,
    searchMode: sourceBase.searchMode,
    hybridAlpha: sourceBase.hybridAlpha,
    chunkStrategy: sourceBase.chunkStrategy,
    chunkSeparator: sourceBase.chunkSeparator,
    groupId: sourceBase.groupId,
  });

  // info 遍历源知识项，重新添加到新知识库
  const sourceItems = await AIKnowledgeStore.getItemsByBaseId(sourceBaseId);

  for (const item of sourceItems) {
    const sourcePath = path.join(sourceBase.rootPath, item.path);
    const targetPath = path.join(newRootPath, item.path);

    // info 复制文件到新知识库目录
    if (fs.existsSync(sourcePath)) {
      const targetDir = path.dirname(targetPath);
      fs.mkdirSync(targetDir, { recursive: true });
      fs.copyFileSync(sourcePath, targetPath);
    }

    // info 创建新知识项记录
    const now = Date.now();
    await AIKnowledgeStore.createItem({
      baseId: newBase.id,
      type: item.type,
      path: item.path,
      name: item.name,
      source: item.source,
      data: item.data,
      status: 'preparing',
      chunkCount: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  // info 触发后台索引
  try {
    await reindexBase(newBase.id);
  } catch (err) {
    aiLogger.error(`[Restore] 索引失败: ${String(err)}`);
    // info 索引失败不影响恢复操作
  }

  return newBase;
}