import type { PersistentMessage } from '../../../../../../main/utils/aiRuntime/core/session/types';

export interface BranchMessage {
  message: PersistentMessage;
  siblingsGroup?: PersistentMessage[];
}

export interface DisplayBranchMessage {
  message: PersistentMessage;
  isActiveBranch: boolean;
}

export interface BranchMessagesResponse {
  messages: BranchMessage[];
  activeNodeId: string | null;
  hasMore: boolean;
  total: number;
}

// 按 modelId 分桶辅助函数
function bucketAssistantSiblingsByModel(
  members: PersistentMessage[],
): Map<string, PersistentMessage[]> {
  const buckets = new Map<string, PersistentMessage[]>();
  for (const member of members) {
    const key = member.modelId ?? member.id;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(member);
  }
  return buckets;
}

// 选择桶内显示成员
function pickDisplayMember(
  bucket: PersistentMessage[],
  isActiveBucket: boolean,
): PersistentMessage {
  if (isActiveBucket) {
    return (
      bucket.find((m) => m.isActiveBranch === 1) ?? bucket[bucket.length - 1]
    );
  }
  return bucket[bucket.length - 1];
}

export function flattenBranchMessages(
  items: BranchMessage[],
): DisplayBranchMessage[] {
  const result: DisplayBranchMessage[] = [];

  for (const item of items) {
    // info 页数据异常形状时可能混入空项，跳过防整树崩溃
    if (!item) continue;
    const { message, siblingsGroup } = item;

    // 用户消息直接通过
    if (message.role === 'user') {
      result.push({ message, isActiveBranch: true });
      continue;
    }

    // 助手消息无兄弟组，直接通过
    if (!siblingsGroup || siblingsGroup.length === 0) {
      result.push({
        message,
        isActiveBranch: message.isActiveBranch === 1,
      });
      continue;
    }

    // 助手消息有兄弟组：按 modelId 分桶
    const allMembers = [message, ...siblingsGroup];
    const buckets = bucketAssistantSiblingsByModel(allMembers);

    // 桶排序（按桶内最早创建的消息排序）
    const sortedBuckets = Array.from(buckets.entries()).sort((a, b) => {
      const aTime = a[1][0].createdAt;
      const bTime = b[1][0].createdAt;
      return aTime - bTime;
    });

    // 每个桶选择一个显示成员
    for (const [, bucket] of sortedBuckets) {
      const isActiveBucket = bucket.some((m) => m.isActiveBranch === 1);
      const displayMember = pickDisplayMember(bucket, isActiveBucket);
      result.push({
        message: displayMember,
        isActiveBranch: isActiveBucket,
      });
    }
  }

  return result;
}

export function buildSiblingsMap(
  branchMessages: BranchMessage[],
): Record<string, PersistentMessage[]> {
  const map: Record<string, PersistentMessage[]> = {};

  for (const item of branchMessages) {
    // info 页数据异常形状时可能混入空项，跳过防整树崩溃
    if (!item) continue;
    const { message, siblingsGroup } = item;

    // 用户消息：按 siblingsGroupId 分组
    if (
      message.role === 'user' &&
      message.siblingsGroupId &&
      message.siblingsGroupId !== '0'
    ) {
      const key = `user:${message.siblingsGroupId}`;
      if (!map[key]) map[key] = [];
      if (!map[key].find((m) => m.id === message.id)) {
        map[key].push(message);
      }
      // 添加同组其他消息
      if (siblingsGroup) {
        for (const sibling of siblingsGroup) {
          if (
            sibling.role === 'user' &&
            !map[key].find((m) => m.id === sibling.id)
          ) {
            map[key].push(sibling);
          }
        }
      }
      // 按 createdAt 排序
      map[key].sort((a, b) => a.createdAt - b.createdAt);
    }

    // 助手消息：按 (siblingsGroupId, modelId) 分组
    if (
      message.role === 'assistant' &&
      message.siblingsGroupId &&
      message.siblingsGroupId !== '0'
    ) {
      const modelKey = message.modelId ?? message.id;
      const key = `assistant:${message.siblingsGroupId}:${modelKey}`;
      if (!map[key]) map[key] = [];
      if (!map[key].find((m) => m.id === message.id)) {
        map[key].push(message);
      }
      // 添加同组同模型的其他消息
      if (siblingsGroup) {
        for (const sibling of siblingsGroup) {
          const siblingModelKey = sibling.modelId ?? sibling.id;
          if (
            siblingModelKey === modelKey &&
            !map[key].find((m) => m.id === sibling.id)
          ) {
            map[key].push(sibling);
          }
        }
      }
      // 按 createdAt 排序
      map[key].sort((a, b) => a.createdAt - b.createdAt);
    }
  }

  // 过滤掉只有 1 个成员的组（不需要导航器）
  for (const key of Object.keys(map)) {
    if (map[key].length < 2) {
      delete map[key];
    }
  }

  // 构建按 messageId 索引的映射（方便 SiblingNavigator 查找）
  const indexedMap: Record<string, PersistentMessage[]> = {};
  for (const group of Object.values(map)) {
    for (const member of group) {
      indexedMap[member.id] = group;
    }
  }

  return indexedMap;
}
