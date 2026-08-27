// info Web Browser 设置同步端点处理器
// info 提供字体大小、缩放级别、用户代理等浏览器设置持久化
// info 注：AI 浏览器网络策略已迁移至 edge/electron/settings（唯一配置源），此处不再承担

import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info 浏览器设置接口
interface WebBrowserSettings {
  // info 设置 ID（固定为 'default'）
  id: string;
  // info 字体缩放比例（0.5 ~ 3.0）
  zoomFactor: number;
  // info 是否启用拼写检查
  spellCheckEnabled: boolean;
  // info 是否在外部浏览器打开链接
  openLinkExternal: boolean;
  // info 是否启用 JavaScript
  javascriptEnabled: boolean;
  // info 是否启用图片加载
  imagesEnabled: boolean;
  // info 默认搜索引擎
  searchEngine: string;
  // info 主页 URL
  homepage: string;
  // info 最后修改时间
  updatedAt: number;
}

// info 默认设置
const DEFAULT_SETTINGS: WebBrowserSettings = {
  id: 'default',
  zoomFactor: 1.0,
  spellCheckEnabled: true,
  openLinkExternal: false,
  javascriptEnabled: true,
  imagesEnabled: true,
  searchEngine: 'https://www.google.com/search?q=',
  homepage: '',
  updatedAt: 0,
};

// info 设置保存请求校验
const settingsSaveSchema = z.object({
  // info 字体缩放比例
  zoomFactor: z.number().min(0.5).max(3.0).optional(),
  // info 是否启用拼写检查
  spellCheckEnabled: z.boolean().optional(),
  // info 是否在外部浏览器打开链接
  openLinkExternal: z.boolean().optional(),
  // info 是否启用 JavaScript
  javascriptEnabled: z.boolean().optional(),
  // info 是否启用图片加载
  imagesEnabled: z.boolean().optional(),
  // info 默认搜索引擎
  searchEngine: z.string().optional(),
  // info 主页 URL
  homepage: z.string().optional(),
});

// info 设置存储实例
const settingsStorage: ISyncStorage<WebBrowserSettings> = new MemorySyncStorage();

// info 获取当前设置
async function getCurrentSettings(): Promise<WebBrowserSettings> {
  const existing = await settingsStorage.read('default');
  if (existing) {
    return existing.data;
  }

  // info 初始化默认设置
  await settingsStorage.create('default', DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

// info 保存设置
export async function webBrowserSettingsSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, settingsSaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const updates = validation.data;
  const now = Date.now();

  // info 确保默认设置存在
  await getCurrentSettings();

  // info 合并更新
  const updateData: Partial<WebBrowserSettings> = {
    ...updates,
    updatedAt: now,
  };

  const updated = await settingsStorage.update('default', updateData);
  if (!updated) {
    throw new NotFoundError('设置', 'default');
  }

  // info 网络策略已迁移至 EdgeElectronSettings，保存此处不再同步 edge wire
  return { settings: updated.data };
}

// info 加载设置
export async function webBrowserSettingsLoadHandler() {
  const settings = await getCurrentSettings();
  return { settings };
}

// info 重置为默认设置
export async function webBrowserSettingsResetHandler() {
  await settingsStorage.delete('default');
  await settingsStorage.create('default', DEFAULT_SETTINGS);
  return { settings: DEFAULT_SETTINGS };
}

// info 清空设置存储（测试用）
export async function clearWebBrowserSettings(): Promise<void> {
  await settingsStorage.clear();
}