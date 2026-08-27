// info Web Browser 设置同步端点处理器
// info 提供字体大小、缩放级别、用户代理等浏览器设置持久化
// info 同时承担 Edge AI 网络策略配置的落盘与下发（读写时同步注册到 edgePlaywright wire）

import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';
import { setEdgeNetworkConfigProvider } from '../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire';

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
  // info 是否启用 AI 浏览器网络过滤（默认关闭 = 放行一切，对齐 VS Code）
  networkFilterEnabled: boolean;
  // info 允许访问的域名列表（非空时未命中域名一律拒绝）
  allowedDomains: string[];
  // info 拒绝访问的域名列表（deny 优先于 allow）
  deniedDomains: string[];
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
  networkFilterEnabled: false,
  allowedDomains: [],
  deniedDomains: [],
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
  // info 是否启用 AI 浏览器网络过滤
  networkFilterEnabled: z.boolean().optional(),
  // info 允许访问的域名列表
  allowedDomains: z.array(z.string()).optional(),
  // info 拒绝访问的域名列表
  deniedDomains: z.array(z.string()).optional(),
});

// info 把设置中的网络策略同步到 edgePlaywright wire（读写均调用，保证运行态配置即最新落盘值）
function syncNetworkPolicyToEdgeWire(settings: Pick<WebBrowserSettings, 'networkFilterEnabled' | 'allowedDomains' | 'deniedDomains'>): void {
  setEdgeNetworkConfigProvider(() => ({
    allowed: settings.allowedDomains,
    denied: settings.deniedDomains,
    enabled: settings.networkFilterEnabled,
  }));
}

// info 设置存储实例
const settingsStorage: ISyncStorage<WebBrowserSettings> = new MemorySyncStorage();

// info 获取当前设置（旧数据缺网络策略字段时以默认值兜底），并同步网络策略到 edge wire
async function getCurrentSettings(): Promise<WebBrowserSettings> {
  const existing = await settingsStorage.read('default');
  if (existing) {
    const merged: WebBrowserSettings = {
      ...DEFAULT_SETTINGS,
      ...existing.data,
      // info 网络策略数组兜底：防止存量数据缺字段导致过滤器构造遍历 undefined
      allowedDomains: existing.data.allowedDomains ?? DEFAULT_SETTINGS.allowedDomains,
      deniedDomains: existing.data.deniedDomains ?? DEFAULT_SETTINGS.deniedDomains,
      networkFilterEnabled: existing.data.networkFilterEnabled ?? DEFAULT_SETTINGS.networkFilterEnabled,
    };
    syncNetworkPolicyToEdgeWire(merged);
    return merged;
  }

  // info 初始化默认设置
  await settingsStorage.create('default', DEFAULT_SETTINGS);
  syncNetworkPolicyToEdgeWire(DEFAULT_SETTINGS);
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

  // info 网络策略即时生效：以兜底合并后的最新设置同步到 edge wire（存量数据可能缺新字段）
  syncNetworkPolicyToEdgeWire({
    networkFilterEnabled: updated.data.networkFilterEnabled ?? DEFAULT_SETTINGS.networkFilterEnabled,
    allowedDomains: updated.data.allowedDomains ?? DEFAULT_SETTINGS.allowedDomains,
    deniedDomains: updated.data.deniedDomains ?? DEFAULT_SETTINGS.deniedDomains,
  });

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
  // info 重置后网络策略回到默认（关闭 = 放行一切）
  syncNetworkPolicyToEdgeWire(DEFAULT_SETTINGS);
  return { settings: DEFAULT_SETTINGS };
}

// info 清空设置存储（测试用）
export async function clearWebBrowserSettings(): Promise<void> {
  await settingsStorage.clear();
}