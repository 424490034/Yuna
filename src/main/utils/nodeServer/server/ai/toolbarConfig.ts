// info 工具栏配置端点处理器
// info 使用 SyncErrorHandler + Schema 校验

import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { toolbarConfigSaveSchema, toolbarConfigLoadSchema } from './sync/schemas';

// info 工具栏配置数据接口
interface ToolbarConfigData {
  // info 话题 ID
  topicId: string;
  // info 固定工具 ID 列表
  pinnedIds: string[];
  // info 最后修改时间
  updatedAt: number;
}

// info 工具栏配置存储实例
const toolbarStorage: ISyncStorage<ToolbarConfigData> = new MemorySyncStorage();

// info 保存工具栏配置
export async function toolbarConfigSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    toolbarConfigSaveSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { topicId, pinnedIds } = validation.data;

  const configData: ToolbarConfigData = {
    topicId,
    pinnedIds,
    updatedAt: Date.now(),
  };

  // info 保存配置
  const exists = await toolbarStorage.exists(topicId);
  if (exists) {
    await toolbarStorage.update(topicId, configData);
  } else {
    await toolbarStorage.create(topicId, configData);
  }

  return { saved: true, topicId };
}

// info 加载工具栏配置
export async function toolbarConfigLoadHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    toolbarConfigLoadSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { topicId } = validation.data;
  const entry = await toolbarStorage.read(topicId);

  if (!entry) {
    return { topicId, pinnedIds: [] };
  }

  return {
    topicId,
    pinnedIds: entry.data.pinnedIds,
    updatedAt: entry.data.updatedAt,
  };
}