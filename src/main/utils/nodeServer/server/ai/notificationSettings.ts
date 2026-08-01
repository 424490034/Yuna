// info Notification Settings 通知设置同步端点处理器
// info 提供通知设置的保存、加载、重置功能，支持多类型通知配置

import { z } from 'zod';
import { MemorySyncStorage } from './sync/storage';
import { validateRequestBody } from './sync/schemas';
import { ValidationError } from './sync/errorHandler';

// info 通知设置接口
export interface NotificationSettings {
  // info 设置 ID
  id: string;
  // info 是否启用桌面通知
  desktopNotificationsEnabled: boolean;
  // info 是否启用声音通知
  soundEnabled: boolean;
  // info 是否启用任务完成通知
  taskCompletedNotify: boolean;
  // info 是否启用消息到达通知
  messageArrivedNotify: boolean;
  // info 是否启用错误通知
  errorNotify: boolean;
  // info 是否启用更新通知
  updateNotify: boolean;
  // info 免打扰开始时间（分钟，0-1439，如 1380 = 23:00）
  doNotDisturbStart?: number;
  // info 免打扰结束时间（分钟）
  doNotDisturbEnd?: number;
  // info 是否启用免打扰
  doNotDisturbEnabled: boolean;
  // info 通知音量（0-100）
  notificationVolume: number;
  // info 最后修改时间
  updatedAt: number;
}

// info 通知设置默认值
const DEFAULT_NOTIFICATION_SETTINGS: Omit<NotificationSettings, 'id' | 'updatedAt'> = {
  desktopNotificationsEnabled: true,
  soundEnabled: true,
  taskCompletedNotify: true,
  messageArrivedNotify: true,
  errorNotify: true,
  updateNotify: true,
  doNotDisturbEnabled: false,
  notificationVolume: 80,
};

// info 通知设置保存校验 schema
const saveSchema = z.object({
  desktopNotificationsEnabled: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
  taskCompletedNotify: z.boolean().optional(),
  messageArrivedNotify: z.boolean().optional(),
  errorNotify: z.boolean().optional(),
  updateNotify: z.boolean().optional(),
  doNotDisturbStart: z.number().int().min(0).max(1439).optional(),
  doNotDisturbEnd: z.number().int().min(0).max(1439).optional(),
  doNotDisturbEnabled: z.boolean().optional(),
  notificationVolume: z.number().int().min(0).max(100).optional(),
});

// info 通知设置存储实例
const notificationSettingsStorage = new MemorySyncStorage<NotificationSettings>();

// info 获取或创建默认设置
async function getCurrentSettings(): Promise<NotificationSettings> {
  const existing = await notificationSettingsStorage.read('default');
  if (existing) {
    return existing.data;
  }

  // info 创建默认设置
  const now = Date.now();
  const defaultSettings: NotificationSettings = {
    id: 'default',
    ...DEFAULT_NOTIFICATION_SETTINGS,
    updatedAt: now,
  };
  await notificationSettingsStorage.create('default', defaultSettings);
  return defaultSettings;
}

// info 保存通知设置
export async function notificationSettingsSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ settings: NotificationSettings }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, saveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const updates = validation.data;
  const now = Date.now();

  // info 确保默认设置存在
  await getCurrentSettings();

  // info 合并更新
  const updateData: Partial<NotificationSettings> = {
    ...updates,
    updatedAt: now,
  };

  const updated = await notificationSettingsStorage.update('default', updateData);
  if (!updated) {
    throw new Error('通知设置更新失败');
  }

  return { settings: updated.data };
}

// info 加载通知设置
export async function notificationSettingsLoadHandler(): Promise<{ settings: NotificationSettings }> {
  const settings = await getCurrentSettings();
  return { settings };
}

// info 重置通知设置
export async function notificationSettingsResetHandler(): Promise<{ settings: NotificationSettings }> {
  const now = Date.now();
  const defaultSettings: NotificationSettings = {
    id: 'default',
    ...DEFAULT_NOTIFICATION_SETTINGS,
    updatedAt: now,
  };

  await notificationSettingsStorage.update('default', defaultSettings);
  return { settings: defaultSettings };
}

// info 清空通知设置（测试用）
export async function clearNotificationSettings(): Promise<void> {
  await notificationSettingsStorage.clear();
}