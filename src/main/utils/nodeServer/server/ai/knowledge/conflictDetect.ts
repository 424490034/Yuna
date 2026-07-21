// info 来源冲突检测 API handler
import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import type {
  ConflictItem,
  ConflictStrategy,
  KnowledgeItemSourceType,
} from '../../../types/ai/knowledgeType';
import { KnowledgeIndexStore } from '../../../../ai/tools/repository/KnowledgeIndexStore';
import { aiLogger } from '../../../../logger';

// info 冲突检测请求
type ConflictDetectRequest = {
  baseId: number;
  items: Array<{
    name: string;
    sourceType: KnowledgeItemSourceType;
    strategy: ConflictStrategy;
  }>;
};

// info 冲突检测结果
type ConflictDetectResult = {
  conflicts: ConflictItem[];
  resolved: Array<{
    originalName: string;
    resolvedName: string;
    action: 'rename' | 'replace' | 'skipped';
  }>;
};

type ConflictDetectProps = LogicFuncProps<
  ConflictDetectResult,
  ConflictDetectRequest
>;

// info 生成带数字后缀的文件名（如 "file (1)", "file (2)"）
function generateRenamedName(
  originalName: string,
  existingNames: string[],
): string {
  let counter = 1;
  let newName = `${originalName} (${counter})`;
  while (existingNames.includes(newName)) {
    counter++;
    newName = `${originalName} (${counter})`;
  }
  return newName;
}

// info 检测并处理来源冲突
export default async function (requestData: ConflictDetectProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { baseId, items } = body;

  // info 获取知识库下所有现有知识项
  const existingItems = await AIKnowledgeStore.getItemsByBaseId(baseId);

  const conflicts: ConflictItem[] = [];
  const resolved: ConflictDetectResult['resolved'] = [];

  for (const item of items) {
    const { name, sourceType, strategy } = item;

    // info 检查是否存在同名项
    const existing = existingItems.find(
      (e) => e.name === name && e.type === sourceType,
    );

    if (existing) {
      // info 记录冲突
      conflicts.push({
        existingName: name,
        sourceType,
        strategy,
      });

      switch (strategy) {
        case 'rename': {
          // info 自动生成新名称
          const allNames = existingItems.map((e) => e.name);
          const newName = generateRenamedName(name, allNames);
          resolved.push({
            originalName: name,
            resolvedName: newName,
            action: 'rename',
          });
          break;
        }
        case 'replace': {
          // info 替换已存在项：删除旧项及其索引
          try {
            // info 清理旧知识项的向量索引
            const oldChunks = await AIKnowledgeStore.getChunksByItemId(
              existing.id,
            );
            if (oldChunks.length > 0) {
              KnowledgeIndexStore.deleteIndex(String(baseId));
            }
            await AIKnowledgeStore.deleteItem(existing.id);
          } catch (err) {
            aiLogger.error(
              `[ConflictDetect] 删除旧项失败: ${String(err)}`,
            );
          }
          resolved.push({
            originalName: name,
            resolvedName: name,
            action: 'replace',
          });
          break;
        }
        case 'detect': {
          // info 仅检测，不自动处理
          resolved.push({
            originalName: name,
            resolvedName: name,
            action: 'skipped',
          });
          break;
        }
      }
    } else {
      // info 无冲突
      resolved.push({
        originalName: name,
        resolvedName: name,
        action: 'skipped',
      });
    }
  }

  return { conflicts, resolved };
}