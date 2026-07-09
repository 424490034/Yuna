import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';

// info 知识项统计结果
export type AIKnowledgeItemStats = {
  total: number;
  idle: number;
  reading: number;
  embedding: number;
  completed: number;
  failed: number;
};

type AIKnowledgeItemStatsProps = LogicFuncProps<
  AIKnowledgeItemStats,
  { baseId: number }
>;

// info 获取知识项状态统计
export default async function (requestData: AIKnowledgeItemStatsProps) {
  const {
    requestBody: {
      body: { baseId },
    },
  } = requestData;

  const items = await AIKnowledgeStore.getItemsByBaseId(baseId);

  const stats: AIKnowledgeItemStats = {
    total: items.length,
    idle: 0,
    reading: 0,
    embedding: 0,
    completed: 0,
    failed: 0,
  };

  for (const item of items) {
    switch (item.status) {
      case 'idle':
        stats.idle++;
        break;
      case 'reading':
        stats.reading++;
        break;
      case 'embedding':
        stats.embedding++;
        break;
      case 'completed':
        stats.completed++;
        break;
      case 'failed':
        stats.failed++;
        break;
    }
  }

  return stats;
}