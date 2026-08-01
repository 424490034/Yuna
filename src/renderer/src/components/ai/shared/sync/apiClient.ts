// info 前端同步 API 统一客户端
// info 封装所有同步端点调用，统一错误处理、超时、重试

import { ApiResponse, SyncErrorCode } from './types';

// info 同步 API 配置
export interface SyncApiConfig {
  // info 基础请求超时（毫秒）
  timeoutMs?: number;
  // info 是否静默操作（不显示 toast）
  silent?: boolean;
}

// info 草稿保存请求
export interface DraftSaveRequest {
  topicId: string;
  draft: {
    text: string;
    tokens?: Array<{ type: string; content: string; position: number }>;
  };
}

// info 草稿保存响应
export interface DraftSaveResponse {
  saved: boolean;
  topicId: string;
}

// info 草稿加载响应
export interface DraftLoadResponse {
  topicId: string;
  draft: {
    text: string;
    tokens?: Array<{ type: string; content: string; position: number }>;
    updatedAt: number;
  } | null;
}

// info 快捷短语请求
export interface QuickPhraseCreateRequest {
  label: string;
  text: string;
}

export interface QuickPhraseUpdateRequest {
  id: string;
  label?: string;
  text?: string;
}

export interface QuickPhraseData {
  id: string;
  label: string;
  text: string;
  createdAt: number;
  updatedAt: number;
}

export interface QuickPhraseListResponse {
  phrases: QuickPhraseData[];
  total: number;
}

// info 消息编辑请求
export interface MessageEditRequest {
  messageId: string;
  newContent: string;
  topicId: string;
}

export interface MessageEditResponse {
  messageId: string;
  content: string;
  editedAt: number;
}

// info 消息 Fork 请求
export interface MessageForkRequest {
  messageId: string;
  topicId: string;
}

export interface MessageForkResponse {
  originalMessageId: string;
  newMessageId: string;
  content: string;
}

// info 输入历史查询请求
export interface InputHistoryQueryRequest {
  topicId: string;
  limit?: number;
}

export interface InputHistoryEntry {
  id: string;
  text: string;
  createdAt: number;
}

export interface InputHistoryQueryResponse {
  topicId: string;
  messages: InputHistoryEntry[];
  total: number;
}

// info 工具栏配置请求
export interface ToolbarConfigSaveRequest {
  topicId: string;
  pinnedIds: string[];
}

// info 工具栏配置加载响应
export interface ToolbarConfigLoadResponse {
  topicId: string;
  pinnedIds: string[];
  updatedAt: number;
}

// info Web Browser 标签页数据
export interface WebBrowserTabData {
  // info 标签页 ID
  id: string;
  // info 标签页 URL
  url: string;
  // info 标签页标题
  title: string;
  // info 标签页图标
  favicon?: string;
  // info 标签页排序位置
  position: number;
  // info 是否固定
  pinned: boolean;
  // info 是否静音
  muted: boolean;
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info Web Browser 标签页保存请求
export interface WebBrowserTabSaveRequest {
  // info 标签页 ID（可选，新建时不传）
  id?: string;
  // info 标签页 URL
  url: string;
  // info 标签页标题
  title: string;
  // info 标签页图标
  favicon?: string;
  // info 标签页排序位置
  position?: number;
  // info 是否固定
  pinned?: boolean;
  // info 是否静音
  muted?: boolean;
}

// info Web Browser 标签页列表响应
export interface WebBrowserTabListResponse {
  tabs: WebBrowserTabData[];
  total: number;
}

// info Web Browser 书签数据
export interface WebBrowserBookmarkData {
  // info 书签 ID
  id: string;
  // info 书签标题
  title: string;
  // info 书签 URL
  url: string;
  // info 图标 URL
  favicon?: string;
  // info 父文件夹 ID（null 表示根目录）
  parentId: string | null;
  // info 是否为文件夹
  isFolder: boolean;
  // info 排序位置
  position: number;
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info Web Browser 书签保存请求
export interface WebBrowserBookmarkSaveRequest {
  // info 书签 ID（可选，新建时不传）
  id?: string;
  // info 书签标题
  title: string;
  // info 书签 URL（文件夹时可选）
  url?: string;
  // info 图标 URL
  favicon?: string;
  // info 父文件夹 ID
  parentId?: string | null;
  // info 是否为文件夹
  isFolder?: boolean;
  // info 排序位置
  position?: number;
}

// info Web Browser 书签列表响应
export interface WebBrowserBookmarkListResponse {
  bookmarks: WebBrowserBookmarkData[];
  total: number;
}

// info Web Browser 浏览历史条目
export interface WebBrowserHistoryEntryData {
  // info 历史条目 ID
  id: string;
  // info 页面 URL
  url: string;
  // info 页面标题
  title: string;
  // info 图标 URL
  favicon?: string;
  // info 访问时间戳
  visitedAt: number;
  // info 访问次数
  visitCount: number;
}

// info Web Browser 浏览历史保存请求
export interface WebBrowserHistorySaveRequest {
  // info 页面 URL
  url: string;
  // info 页面标题
  title: string;
  // info 图标 URL
  favicon?: string;
}

// info Web Browser 浏览历史查询请求
export interface WebBrowserHistoryQueryRequest {
  // info 搜索关键词
  query?: string;
  // info 返回条数限制
  limit?: number;
  // info 分页偏移
  offset?: number;
}

// info Web Browser 浏览历史查询响应
export interface WebBrowserHistoryQueryResponse {
  entries: WebBrowserHistoryEntryData[];
  total: number;
  limit: number;
  offset: number;
}

// info Web Browser 设置数据
export interface WebBrowserSettingsData {
  // info 设置 ID
  id: string;
  // info 字体缩放比例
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

// info Web Browser 设置保存请求
export interface WebBrowserSettingsSaveRequest {
  // info 字体缩放比例
  zoomFactor?: number;
  // info 是否启用拼写检查
  spellCheckEnabled?: boolean;
  // info 是否在外部浏览器打开链接
  openLinkExternal?: boolean;
  // info 是否启用 JavaScript
  javascriptEnabled?: boolean;
  // info 是否启用图片加载
  imagesEnabled?: boolean;
  // info 默认搜索引擎
  searchEngine?: string;
  // info 主页 URL
  homepage?: string;
}

// info Web Browser 会话标签页快照
export interface WebBrowserSessionTabSnapshot {
  // info 标签页 ID
  id: string;
  // info 标签页 URL
  url: string;
  // info 标签页标题
  title: string;
  // info 标签页图标
  favicon?: string;
  // info 标签页排序位置
  position: number;
  // info 是否固定
  pinned: boolean;
  // info 是否静音
  muted: boolean;
}

// info Web Browser 会话数据
export interface WebBrowserSessionData {
  // info 会话 ID
  id: string;
  // info 会话名称
  name: string;
  // info 标签页快照列表
  tabs: WebBrowserSessionTabSnapshot[];
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info Web Browser 会话保存请求
export interface WebBrowserSessionSaveRequest {
  // info 会话 ID（可选，新建时不传）
  id?: string;
  // info 会话名称
  name: string;
  // info 标签页快照列表
  tabs: WebBrowserSessionTabSnapshot[];
}

// info Web Browser 会话列表响应
export interface WebBrowserSessionListResponse {
  // info 会话列表
  sessions: WebBrowserSessionData[];
  // info 总数
  total: number;
  // info 返回条数限制
  limit: number;
  // info 分页偏移
  offset: number;
}

// info Web Browser 下载历史条目数据
export interface WebBrowserDownloadEntryData {
  // info 下载条目 ID
  id: string;
  // info 下载 URL
  url: string;
  // info 文件名
  filename: string;
  // info 文件大小（字节）
  fileSize: number;
  // info MIME 类型
  mimeType: string;
  // info 保存路径
  savePath: string;
  // info 下载状态
  status: 'completed' | 'failed' | 'cancelled' | 'in_progress';
  // info 下载开始时间
  startedAt: number;
  // info 下载完成时间
  completedAt?: number;
  // info 下载进度（0-100）
  progress: number;
  // info 来源页面 URL
  sourceUrl?: string;
}

// info Web Browser 下载历史保存请求
export interface WebBrowserDownloadSaveRequest {
  // info 下载 URL
  url: string;
  // info 文件名
  filename: string;
  // info 文件大小
  fileSize?: number;
  // info MIME 类型
  mimeType?: string;
  // info 保存路径
  savePath?: string;
  // info 下载状态
  status?: 'completed' | 'failed' | 'cancelled' | 'in_progress';
  // info 下载进度
  progress?: number;
  // info 来源页面 URL
  sourceUrl?: string;
}

// info Web Browser 下载历史查询请求
export interface WebBrowserDownloadQueryRequest {
  // info 搜索关键词
  query?: string;
  // info 过滤状态
  status?: 'completed' | 'failed' | 'cancelled' | 'in_progress';
  // info 返回条数限制
  limit?: number;
  // info 分页偏移
  offset?: number;
}

// info Web Browser 下载历史查询响应
export interface WebBrowserDownloadQueryResponse {
  // info 下载记录列表
  entries: WebBrowserDownloadEntryData[];
  // info 总数
  total: number;
  // info 返回条数限制
  limit: number;
  // info 分页偏移
  offset: number;
}

// info Web Browser Cookie 权限条目数据
export interface WebBrowserCookieEntryData {
  // info 条目 ID
  id: string;
  // info 站点域名
  domain: string;
  // info Cookie 权限
  permission: 'allow' | 'block' | 'session_only';
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info Web Browser Cookie 权限保存请求
export interface WebBrowserCookieSaveRequest {
  // info 条目 ID（可选，新建时不传）
  id?: string;
  // info 站点域名
  domain: string;
  // info Cookie 权限
  permission: 'allow' | 'block' | 'session_only';
}

// info Web Browser Cookie 权限列表响应
export interface WebBrowserCookieListResponse {
  // info Cookie 权限列表
  entries: WebBrowserCookieEntryData[];
  // info 总数
  total: number;
  // info 返回条数限制
  limit: number;
  // info 分页偏移
  offset: number;
}

// info Web Search 搜索历史条目数据
export interface WebSearchHistoryEntryData {
  // info 历史条目 ID
  id: string;
  // info 搜索关键词
  query: string;
  // info 搜索提供者 ID
  providerId?: string;
  // info 搜索结果数量
  resultCount: number;
  // info 搜索状态
  status: 'completed' | 'failed' | 'timeout';
  // info 搜索耗时（毫秒）
  durationMs?: number;
  // info 搜索时间戳
  searchedAt: number;
  // info 话题 ID
  topicId?: string;
}

// info Web Search 搜索历史保存请求
export interface WebSearchHistorySaveRequest {
  // info 搜索关键词
  query: string;
  // info 搜索提供者 ID
  providerId?: string;
  // info 搜索结果数量
  resultCount?: number;
  // info 搜索状态
  status?: 'completed' | 'failed' | 'timeout';
  // info 搜索耗时
  durationMs?: number;
  // info 话题 ID
  topicId?: string;
}

// info Web Search 搜索历史查询请求
export interface WebSearchHistoryQueryRequest {
  // info 搜索关键词过滤
  query?: string;
  // info 话题 ID 过滤
  topicId?: string;
  // info 返回条数限制
  limit?: number;
  // info 分页偏移
  offset?: number;
}

// info Web Search 搜索历史查询响应
export interface WebSearchHistoryQueryResponse {
  // info 搜索历史列表
  entries: WebSearchHistoryEntryData[];
  // info 总数
  total: number;
  // info 返回条数限制
  limit: number;
  // info 分页偏移
  offset: number;
}

// info File Upload 文件上传历史条目数据
export interface FileUploadHistoryEntryData {
  // info 上传条目 ID
  id: string;
  // info 文件名
  filename: string;
  // info 文件大小
  fileSize: number;
  // info MIME 类型
  mimeType: string;
  // info 文件路径
  filePath: string;
  // info 上传状态
  status: 'pending' | 'uploading' | 'completed' | 'failed' | 'cancelled';
  // info 上传进度
  progress: number;
  // info 上传耗时
  durationMs?: number;
  // info 错误信息
  errorMessage?: string;
  // info 话题 ID
  topicId?: string;
  // info 上传开始时间
  startedAt: number;
  // info 上传完成时间
  completedAt?: number;
}

// info File Upload 文件上传历史保存请求
export interface FileUploadHistorySaveRequest {
  // info 文件名
  filename: string;
  // info 文件大小
  fileSize?: number;
  // info MIME 类型
  mimeType?: string;
  // info 文件路径
  filePath?: string;
  // info 上传状态
  status?: 'pending' | 'uploading' | 'completed' | 'failed' | 'cancelled';
  // info 上传进度
  progress?: number;
  // info 上传耗时
  durationMs?: number;
  // info 错误信息
  errorMessage?: string;
  // info 话题 ID
  topicId?: string;
}

// info File Upload 文件上传历史查询请求
export interface FileUploadHistoryQueryRequest {
  // info 搜索关键词
  query?: string;
  // info 状态过滤
  status?: 'pending' | 'uploading' | 'completed' | 'failed' | 'cancelled';
  // info 话题 ID 过滤
  topicId?: string;
  // info 返回条数限制
  limit?: number;
  // info 分页偏移
  offset?: number;
}

// info File Upload 文件上传历史查询响应
export interface FileUploadHistoryQueryResponse {
  // info 上传历史列表
  entries: FileUploadHistoryEntryData[];
  // info 总数
  total: number;
  // info 返回条数限制
  limit: number;
  // info 分页偏移
  offset: number;
}

// info Notification 通知设置数据
export interface NotificationSettingsData {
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
  // info 免打扰开始时间
  doNotDisturbStart?: number;
  // info 免打扰结束时间
  doNotDisturbEnd?: number;
  // info 是否启用免打扰
  doNotDisturbEnabled: boolean;
  // info 通知音量
  notificationVolume: number;
  // info 最后修改时间
  updatedAt: number;
}

// info Notification 通知设置保存请求
export interface NotificationSettingsSaveRequest {
  // info 是否启用桌面通知
  desktopNotificationsEnabled?: boolean;
  // info 是否启用声音通知
  soundEnabled?: boolean;
  // info 是否启用任务完成通知
  taskCompletedNotify?: boolean;
  // info 是否启用消息到达通知
  messageArrivedNotify?: boolean;
  // info 是否启用错误通知
  errorNotify?: boolean;
  // info 是否启用更新通知
  updateNotify?: boolean;
  // info 免打扰开始时间
  doNotDisturbStart?: number;
  // info 免打扰结束时间
  doNotDisturbEnd?: number;
  // info 是否启用免打扰
  doNotDisturbEnabled?: boolean;
  // info 通知音量
  notificationVolume?: number;
}

// info Agent Session 会话数据
export interface AgentSessionData {
  sessionId: string;
  agentId: string;
  topicId: string;
  status: 'active' | 'idle' | 'closed';
  turnCount: number;
  createdAt: number;
  updatedAt: number;
}

// info Agent Session 预加载响应
export interface AgentSessionPrewarmResponse {
  sessionId: string;
  status: string;
  prewarmed: boolean;
}

// info Agent Session 关闭会话响应
export interface AgentSessionCloseResponse {
  sessionId: string;
  closed: boolean;
}

// info Agent Session 发送消息请求
export interface AgentSessionSendMessageRequest {
  sessionId: string;
  message: string;
  attachments?: Array<{
    type: string;
    url: string;
    name: string;
  }>;
}

// info Agent Session 发送消息响应
export interface AgentSessionSendMessageResponse {
  messageId: string;
  sessionId: string;
  status: string;
}

// info Prompt 数据
export interface PromptData {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

// info Prompt 列表响应
export interface PromptListResponse {
  data: PromptData[];
}

// info Prompt 保存请求
export interface PromptSaveRequest {
  id?: string;
  title: string;
  content: string;
}

// info Scheduled Task 定时任务数据
export interface ScheduledTaskData {
  id: string;
  name: string;
  cron: string;
  prompt: string;
  agentId: string;
  channelId: string;
  enabled: boolean;
  lastRun: string | null;
  nextRun: string | null;
}

// info Scheduled Task 列表响应
export interface ScheduledTaskListResponse {
  data: ScheduledTaskData[];
}

// info Scheduled Task 保存请求
export interface ScheduledTaskSaveRequest {
  name: string;
  cron: string;
  prompt: string;
  agentId?: string;
  channelId?: string;
  enabled?: boolean;
}

// info Scheduled Task 更新请求
export interface ScheduledTaskUpdateRequest {
  id: string;
  patch: Partial<ScheduledTaskData>;
}

// info Code CLI 工具配置数据
export interface CodeCliToolConfig {
  id: string;
  name: string;
  status: 'installed' | 'not-installed';
  version?: string;
  path?: string;
  parameters?: string;
}

// info Code CLI 完整配置数据
export interface CodeCliConfigData {
  tools: CodeCliToolConfig[];
}

// info Code CLI 终端信息
export interface CodeCliTerminalInfo {
  id: string;
  name: string;
}

// info 同步 API 客户端
export class SyncApiClient {
  // info 配置
  private config: SyncApiConfig;

  // info 请求函数（由外部注入，适配不同通信方式）
  private requestFn: <T>(url: string, body?: unknown) => Promise<ApiResponse<T>>;

  constructor(
    requestFn: <T>(url: string, body?: unknown) => Promise<ApiResponse<T>>,
    config?: SyncApiConfig,
  ) {
    this.requestFn = requestFn;
    this.config = config ?? {};
  }

  // info 通用请求方法
  private async request<T>(
    url: string,
    body?: unknown,
    _operationName?: string,
  ): Promise<ApiResponse<T>> {
    try {
      const response = await this.requestFn<T>(url, body);
      if (!response.success) {
        throw new SyncApiError(
          response.error?.code ?? SyncErrorCode.INTERNAL_ERROR,
          response.error?.message ?? '请求失败',
          response.error?.details,
        );
      }
      return response;
    } catch (error) {
      if (error instanceof SyncApiError) {
        throw error;
      }
      throw new SyncApiError(
        SyncErrorCode.INTERNAL_ERROR,
        error instanceof Error ? error.message : '网络请求失败',
        error,
      );
    }
  }

  // info 草稿保存
  async saveDraft(data: DraftSaveRequest): Promise<DraftSaveResponse> {
    const response = await this.request<DraftSaveResponse>(
      '/ai/draft/save',
      data,
      'draft:save',
    );
    return response.data!;
  }

  // info 草稿加载
  async loadDraft(topicId: string): Promise<DraftLoadResponse> {
    const response = await this.request<DraftLoadResponse>(
      '/ai/draft/load',
      { topicId },
      'draft:load',
    );
    return response.data!;
  }

  // info 草稿删除
  async removeDraft(topicId: string): Promise<{ removed: boolean; topicId: string }> {
    const response = await this.request<{ removed: boolean; topicId: string }>(
      '/ai/draft/remove',
      { topicId },
      'draft:remove',
    );
    return response.data!;
  }

  // info 快捷短语列表
  async listQuickPhrases(search?: string): Promise<QuickPhraseListResponse> {
    const response = await this.request<QuickPhraseListResponse>(
      '/ai/quick-phrases/list',
      { search },
      'quickPhrase:list',
    );
    return response.data!;
  }

  // info 快捷短语创建
  async createQuickPhrase(data: QuickPhraseCreateRequest): Promise<{ phrase: QuickPhraseData }> {
    const response = await this.request<{ phrase: QuickPhraseData }>(
      '/ai/quick-phrases/create',
      data,
      'quickPhrase:create',
    );
    return response.data!;
  }

  // info 快捷短语更新
  async updateQuickPhrase(data: QuickPhraseUpdateRequest): Promise<{ phrase: QuickPhraseData }> {
    const response = await this.request<{ phrase: QuickPhraseData }>(
      '/ai/quick-phrases/update',
      data,
      'quickPhrase:update',
    );
    return response.data!;
  }

  // info 快捷短语删除
  async deleteQuickPhrase(id: string): Promise<{ deleted: boolean; id: string }> {
    const response = await this.request<{ deleted: boolean; id: string }>(
      '/ai/quick-phrases/delete',
      { id },
      'quickPhrase:delete',
    );
    return response.data!;
  }

  // info 消息编辑
  async editMessage(data: MessageEditRequest): Promise<MessageEditResponse> {
    const response = await this.request<MessageEditResponse>(
      '/ai/messages/edit',
      data,
      'message:edit',
    );
    return response.data!;
  }

  // info 消息 Fork
  async forkMessage(data: MessageForkRequest): Promise<MessageForkResponse> {
    const response = await this.request<MessageForkResponse>(
      '/ai/messages/fork',
      data,
      'message:fork',
    );
    return response.data!;
  }

  // info 输入历史查询
  async queryInputHistory(data: InputHistoryQueryRequest): Promise<InputHistoryQueryResponse> {
    const response = await this.request<InputHistoryQueryResponse>(
      '/ai/input-history/query',
      data,
      'inputHistory:query',
    );
    return response.data!;
  }

  // info 工具栏配置保存
  async saveToolbarConfig(data: ToolbarConfigSaveRequest): Promise<{ saved: boolean; topicId: string }> {
    const response = await this.request<{ saved: boolean; topicId: string }>(
      '/ai/toolbar/config/save',
      data,
      'toolbar:save',
    );
    return response.data!;
  }

  // info 工具栏配置加载
  async loadToolbarConfig(topicId: string): Promise<ToolbarConfigLoadResponse> {
    const response = await this.request<ToolbarConfigLoadResponse>(
      '/ai/toolbar/config/load',
      { topicId },
      'toolbar:load',
    );
    return response.data!;
  }

  // info 撤回消息编辑
  async undoEditMessage(messageId: string, topicId: string): Promise<{ undone: boolean; messageId: string }> {
    const response = await this.request<{ undone: boolean; messageId: string }>(
      '/ai/messages/undo-edit',
      { messageId, topicId },
      'message:undoEdit',
    );
    return response.data!;
  }

  // info 记录输入历史
  async recordInputHistory(data: { topicId: string; messageId: string; text: string }): Promise<{ recorded: boolean; messageId: string }> {
    const response = await this.request<{ recorded: boolean; messageId: string }>(
      '/ai/input-history/record',
      data,
      'inputHistory:record',
    );
    return response.data!;
  }

  // info Web Browser 标签页保存
  async saveWebBrowserTab(data: WebBrowserTabSaveRequest): Promise<{ tab: WebBrowserTabData }> {
    const response = await this.request<{ tab: WebBrowserTabData }>(
      '/ai/web-browser/tab/save',
      data,
      'webBrowser:tabSave',
    );
    return response.data!;
  }

  // info Web Browser 标签页加载
  async loadWebBrowserTab(id: string): Promise<{ tab: WebBrowserTabData }> {
    const response = await this.request<{ tab: WebBrowserTabData }>(
      '/ai/web-browser/tab/load',
      { id },
      'webBrowser:tabLoad',
    );
    return response.data!;
  }

  // info Web Browser 标签页列表
  async listWebBrowserTabs(pinnedOnly?: boolean): Promise<WebBrowserTabListResponse> {
    const response = await this.request<WebBrowserTabListResponse>(
      '/ai/web-browser/tab/list',
      { pinnedOnly },
      'webBrowser:tabList',
    );
    return response.data!;
  }

  // info Web Browser 标签页删除
  async deleteWebBrowserTab(id: string): Promise<{ deleted: boolean; id: string }> {
    const response = await this.request<{ deleted: boolean; id: string }>(
      '/ai/web-browser/tab/delete',
      { id },
      'webBrowser:tabDelete',
    );
    return response.data!;
  }

  // info Web Browser 书签保存
  async saveWebBrowserBookmark(data: WebBrowserBookmarkSaveRequest): Promise<{ bookmark: WebBrowserBookmarkData }> {
    const response = await this.request<{ bookmark: WebBrowserBookmarkData }>(
      '/ai/web-browser/bookmark/save',
      data,
      'webBrowser:bookmarkSave',
    );
    return response.data!;
  }

  // info Web Browser 书签列表
  async listWebBrowserBookmarks(parentId?: string | null): Promise<WebBrowserBookmarkListResponse> {
    const response = await this.request<WebBrowserBookmarkListResponse>(
      '/ai/web-browser/bookmark/list',
      { parentId },
      'webBrowser:bookmarkList',
    );
    return response.data!;
  }

  // info Web Browser 书签删除
  async deleteWebBrowserBookmark(id: string): Promise<{ deleted: boolean; id: string; deletedIds: string[] }> {
    const response = await this.request<{ deleted: boolean; id: string; deletedIds: string[] }>(
      '/ai/web-browser/bookmark/delete',
      { id },
      'webBrowser:bookmarkDelete',
    );
    return response.data!;
  }

  // info Web Browser 浏览历史保存
  async saveWebBrowserHistory(data: WebBrowserHistorySaveRequest): Promise<{ entry: WebBrowserHistoryEntryData }> {
    const response = await this.request<{ entry: WebBrowserHistoryEntryData }>(
      '/ai/web-browser/history/save',
      data,
      'webBrowser:historySave',
    );
    return response.data!;
  }

  // info Web Browser 浏览历史查询
  async queryWebBrowserHistory(data: WebBrowserHistoryQueryRequest): Promise<WebBrowserHistoryQueryResponse> {
    const response = await this.request<WebBrowserHistoryQueryResponse>(
      '/ai/web-browser/history/query',
      data,
      'webBrowser:historyQuery',
    );
    return response.data!;
  }

  // info Web Browser 浏览历史删除
  async deleteWebBrowserHistory(id?: string, clearAll?: boolean): Promise<{ deleted: boolean; id?: string; count?: number }> {
    const response = await this.request<{ deleted: boolean; id?: string; count?: number }>(
      '/ai/web-browser/history/delete',
      { id, clearAll },
      'webBrowser:historyDelete',
    );
    return response.data!;
  }

  // info Web Browser 设置保存
  async saveWebBrowserSettings(data: WebBrowserSettingsSaveRequest): Promise<{ settings: WebBrowserSettingsData }> {
    const response = await this.request<{ settings: WebBrowserSettingsData }>(
      '/ai/web-browser/settings/save',
      data,
      'webBrowser:settingsSave',
    );
    return response.data!;
  }

  // info Web Browser 设置加载
  async loadWebBrowserSettings(): Promise<{ settings: WebBrowserSettingsData }> {
    const response = await this.request<{ settings: WebBrowserSettingsData }>(
      '/ai/web-browser/settings/load',
      {},
      'webBrowser:settingsLoad',
    );
    return response.data!;
  }

  // info Web Browser 设置重置
  async resetWebBrowserSettings(): Promise<{ settings: WebBrowserSettingsData }> {
    const response = await this.request<{ settings: WebBrowserSettingsData }>(
      '/ai/web-browser/settings/reset',
      {},
      'webBrowser:settingsReset',
    );
    return response.data!;
  }

  // info Web Browser 会话保存
  async saveWebBrowserSession(data: WebBrowserSessionSaveRequest): Promise<{ session: WebBrowserSessionData }> {
    const response = await this.request<{ session: WebBrowserSessionData }>(
      '/ai/web-browser/session/save',
      data,
      'webBrowser:sessionSave',
    );
    return response.data!;
  }

  // info Web Browser 会话加载
  async loadWebBrowserSession(id: string): Promise<{ session: WebBrowserSessionData }> {
    const response = await this.request<{ session: WebBrowserSessionData }>(
      '/ai/web-browser/session/load',
      { id },
      'webBrowser:sessionLoad',
    );
    return response.data!;
  }

  // info Web Browser 会话列表
  async listWebBrowserSessions(query?: string, limit?: number, offset?: number): Promise<WebBrowserSessionListResponse> {
    const response = await this.request<WebBrowserSessionListResponse>(
      '/ai/web-browser/session/list',
      { query, limit, offset },
      'webBrowser:sessionList',
    );
    return response.data!;
  }

  // info Web Browser 会话删除
  async deleteWebBrowserSession(id: string): Promise<{ deleted: boolean; id: string }> {
    const response = await this.request<{ deleted: boolean; id: string }>(
      '/ai/web-browser/session/delete',
      { id },
      'webBrowser:sessionDelete',
    );
    return response.data!;
  }

  // info Web Browser 下载历史保存
  async saveWebBrowserDownload(data: WebBrowserDownloadSaveRequest): Promise<{ entry: WebBrowserDownloadEntryData }> {
    const response = await this.request<{ entry: WebBrowserDownloadEntryData }>(
      '/ai/web-browser/download/save',
      data,
      'webBrowser:downloadSave',
    );
    return response.data!;
  }

  // info Web Browser 下载历史查询
  async queryWebBrowserDownloads(data: WebBrowserDownloadQueryRequest): Promise<WebBrowserDownloadQueryResponse> {
    const response = await this.request<WebBrowserDownloadQueryResponse>(
      '/ai/web-browser/download/query',
      data,
      'webBrowser:downloadQuery',
    );
    return response.data!;
  }

  // info Web Browser 下载历史删除
  async deleteWebBrowserDownload(id?: string, clearAll?: boolean): Promise<{ deleted: boolean; id?: string; count?: number }> {
    const response = await this.request<{ deleted: boolean; id?: string; count?: number }>(
      '/ai/web-browser/download/delete',
      { id, clearAll },
      'webBrowser:downloadDelete',
    );
    return response.data!;
  }

  // info Web Browser Cookie 权限保存
  async saveWebBrowserCookie(data: WebBrowserCookieSaveRequest): Promise<{ entry: WebBrowserCookieEntryData }> {
    const response = await this.request<{ entry: WebBrowserCookieEntryData }>(
      '/ai/web-browser/cookie/save',
      data,
      'webBrowser:cookieSave',
    );
    return response.data!;
  }

  // info Web Browser Cookie 权限列表
  async listWebBrowserCookies(query?: string, permission?: string, limit?: number, offset?: number): Promise<WebBrowserCookieListResponse> {
    const response = await this.request<WebBrowserCookieListResponse>(
      '/ai/web-browser/cookie/list',
      { query, permission, limit, offset },
      'webBrowser:cookieList',
    );
    return response.data!;
  }

  // info Web Browser Cookie 权限删除
  async deleteWebBrowserCookie(id: string): Promise<{ deleted: boolean; id: string }> {
    const response = await this.request<{ deleted: boolean; id: string }>(
      '/ai/web-browser/cookie/delete',
      { id },
      'webBrowser:cookieDelete',
    );
    return response.data!;
  }

  // info Web Search 搜索历史保存
  async saveWebSearchHistory(data: WebSearchHistorySaveRequest): Promise<{ entry: WebSearchHistoryEntryData }> {
    const response = await this.request<{ entry: WebSearchHistoryEntryData }>(
      '/ai/web-search/history/save',
      data,
      'webSearch:historySave',
    );
    return response.data!;
  }

  // info Web Search 搜索历史查询
  async queryWebSearchHistory(data: WebSearchHistoryQueryRequest): Promise<WebSearchHistoryQueryResponse> {
    const response = await this.request<WebSearchHistoryQueryResponse>(
      '/ai/web-search/history/query',
      data,
      'webSearch:historyQuery',
    );
    return response.data!;
  }

  // info Web Search 搜索历史删除
  async deleteWebSearchHistory(id?: string, clearAll?: boolean): Promise<{ deleted: boolean; id?: string; count?: number }> {
    const response = await this.request<{ deleted: boolean; id?: string; count?: number }>(
      '/ai/web-search/history/delete',
      { id, clearAll },
      'webSearch:historyDelete',
    );
    return response.data!;
  }

  // info File Upload 文件上传历史保存
  async saveFileUploadHistory(data: FileUploadHistorySaveRequest): Promise<{ entry: FileUploadHistoryEntryData }> {
    const response = await this.request<{ entry: FileUploadHistoryEntryData }>(
      '/ai/file-upload/history/save',
      data,
      'fileUpload:historySave',
    );
    return response.data!;
  }

  // info File Upload 文件上传历史查询
  async queryFileUploadHistory(data: FileUploadHistoryQueryRequest): Promise<FileUploadHistoryQueryResponse> {
    const response = await this.request<FileUploadHistoryQueryResponse>(
      '/ai/file-upload/history/query',
      data,
      'fileUpload:historyQuery',
    );
    return response.data!;
  }

  // info File Upload 文件上传历史删除
  async deleteFileUploadHistory(id?: string, clearAll?: boolean): Promise<{ deleted: boolean; id?: string; count?: number }> {
    const response = await this.request<{ deleted: boolean; id?: string; count?: number }>(
      '/ai/file-upload/history/delete',
      { id, clearAll },
      'fileUpload:historyDelete',
    );
    return response.data!;
  }

  // info Notification 通知设置保存
  async saveNotificationSettings(data: NotificationSettingsSaveRequest): Promise<{ settings: NotificationSettingsData }> {
    const response = await this.request<{ settings: NotificationSettingsData }>(
      '/ai/notification/settings/save',
      data,
      'notification:settingsSave',
    );
    return response.data!;
  }

  // info Notification 通知设置加载
  async loadNotificationSettings(): Promise<{ settings: NotificationSettingsData }> {
    const response = await this.request<{ settings: NotificationSettingsData }>(
      '/ai/notification/settings/load',
      {},
      'notification:settingsLoad',
    );
    return response.data!;
  }

  // info Notification 通知设置重置
  async resetNotificationSettings(): Promise<{ settings: NotificationSettingsData }> {
    const response = await this.request<{ settings: NotificationSettingsData }>(
      '/ai/notification/settings/reset',
      {},
      'notification:settingsReset',
    );
    return response.data!;
  }

  // info Prompt 列表
  async listPrompts(search?: string): Promise<PromptListResponse> {
    const response = await this.request<PromptListResponse>(
      '/prompt/list',
      { search },
      'prompt:list',
    );
    return response.data!;
  }

  // info Prompt 详情
  async getPrompt(id: string): Promise<{ data: PromptData }> {
    const response = await this.request<{ data: PromptData }>(
      '/prompt/detail',
      { id },
      'prompt:detail',
    );
    return response.data!;
  }

  // info Prompt 创建
  async createPrompt(data: PromptSaveRequest): Promise<{ data: PromptData }> {
    const response = await this.request<{ data: PromptData }>(
      '/prompt/create',
      data,
      'prompt:create',
    );
    return response.data!;
  }

  // info Prompt 更新
  async updatePrompt(data: PromptSaveRequest & { id: string }): Promise<{ data: PromptData }> {
    const response = await this.request<{ data: PromptData }>(
      '/prompt/update',
      data,
      'prompt:update',
    );
    return response.data!;
  }

  // info Prompt 删除
  async deletePrompt(id: string): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/prompt/delete',
      { id },
      'prompt:delete',
    );
    return response.data!;
  }

  // info Scheduled Task 列表
  async listScheduledTasks(): Promise<ScheduledTaskListResponse> {
    const response = await this.request<ScheduledTaskListResponse>(
      '/ai/scheduled-task/list',
      {},
      'scheduledTask:list',
    );
    return response.data!;
  }

  // info Scheduled Task 创建
  async createScheduledTask(data: ScheduledTaskSaveRequest): Promise<{ data: ScheduledTaskData }> {
    const response = await this.request<{ data: ScheduledTaskData }>(
      '/ai/scheduled-task/create',
      data,
      'scheduledTask:create',
    );
    return response.data!;
  }

  // info Scheduled Task 更新
  async updateScheduledTask(data: ScheduledTaskUpdateRequest): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/scheduled-task/update',
      data,
      'scheduledTask:update',
    );
    return response.data!;
  }

  // info Scheduled Task 删除
  async deleteScheduledTask(id: string): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/scheduled-task/delete',
      { id },
      'scheduledTask:delete',
    );
    return response.data!;
  }

  // info Scheduled Task 切换启用
  async toggleScheduledTask(id: string, enabled: boolean): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/scheduled-task/toggle',
      { id, enabled },
      'scheduledTask:toggle',
    );
    return response.data!;
  }

  // info Scheduled Task 立即触发
  async triggerScheduledTask(id: string): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/scheduled-task/trigger',
      { id },
      'scheduledTask:trigger',
    );
    return response.data!;
  }

  // info Code CLI 获取配置
  async getCodeCliConfig(): Promise<{ data: CodeCliConfigData }> {
    const response = await this.request<{ data: CodeCliConfigData }>(
      '/ai/code-cli/get-config',
      {},
      'codeCli:getConfig',
    );
    return response.data!;
  }

  // info Code CLI 保存配置
  async saveCodeCliConfig(data: CodeCliConfigData): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/code-cli/save-config',
      data,
      'codeCli:saveConfig',
    );
    return response.data!;
  }

  // info Code CLI 安装工具
  async installCodeCliTool(toolId: string, version?: string): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/code-cli/install-tool',
      { toolId, version },
      'codeCli:installTool',
    );
    return response.data!;
  }

  // info Code CLI 移除工具
  async removeCodeCliTool(toolId: string): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/code-cli/remove-tool',
      { toolId },
      'codeCli:removeTool',
    );
    return response.data!;
  }

  // info Code CLI 获取可用终端
  async getCodeCliTerminals(): Promise<{ data: { terminals: CodeCliTerminalInfo[] } }> {
    const response = await this.request<{ data: { terminals: CodeCliTerminalInfo[] } }>(
      '/ai/code-cli/get-available-terminals',
      {},
      'codeCli:terminals',
    );
    return response.data!;
  }

  // info Code CLI 解析 Provider 配置
  async resolveCodeCliProvider(providerId: string): Promise<{ data: unknown }> {
    const response = await this.request<{ data: unknown }>(
      '/ai/code-cli/resolve-provider',
      { providerId },
      'codeCli:resolveProvider',
    );
    return response.data!;
  }

  // info Code CLI 检测版本
  async checkCodeCliVersion(toolId: string): Promise<{ data: { version: string | null } }> {
    const response = await this.request<{ data: { version: string | null } }>(
      '/ai/code-cli/check-version',
      { toolId },
      'codeCli:checkVersion',
    );
    return response.data!;
  }

  // info Agent Session 预加载
  async prewarmAgentSession(agentId: string, topicId: string): Promise<{ data: AgentSessionPrewarmResponse }> {
    const response = await this.request<{ data: AgentSessionPrewarmResponse }>(
      '/ai/agent-session/prewarm',
      { agentId, topicId },
      'agentSession:prewarm',
    );
    return response.data!;
  }

  // info Agent Session 关闭预热
  async closeAgentSessionWarm(sessionId: string): Promise<{ data: { ok: boolean } }> {
    const response = await this.request<{ data: { ok: boolean } }>(
      '/ai/agent-session/close-warm',
      { sessionId },
      'agentSession:closeWarm',
    );
    return response.data!;
  }

  // info Agent Session 开始对话轮次
  async beginAgentSessionTurn(sessionId: string): Promise<{ data: { turnId: string } }> {
    const response = await this.request<{ data: { turnId: string } }>(
      '/ai/agent-session/begin-turn',
      { sessionId },
      'agentSession:beginTurn',
    );
    return response.data!;
  }

  // info Agent Session 发送消息
  async sendAgentSessionMessage(data: AgentSessionSendMessageRequest): Promise<{ data: AgentSessionSendMessageResponse }> {
    const response = await this.request<{ data: AgentSessionSendMessageResponse }>(
      '/ai/agent-session/enqueue-user-message',
      data,
      'agentSession:sendMessage',
    );
    return response.data!;
  }

  // info Agent Session 关闭会话
  async closeAgentSession(sessionId: string): Promise<{ data: AgentSessionCloseResponse }> {
    const response = await this.request<{ data: AgentSessionCloseResponse }>(
      '/ai/agent-session/close-session',
      { sessionId },
      'agentSession:close',
    );
    return response.data!;
  }
}

// info 同步 API 错误类
export class SyncApiError extends Error {
  // info 错误码
  public readonly code: string;
  // info 错误详情
  public readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'SyncApiError';
    this.code = code;
    this.details = details;
  }
}

// info 创建同步 API 客户端 Hook
export function useSyncApiClient(
  requestFn: <T>(url: string, body?: unknown) => Promise<ApiResponse<T>>,
  config?: SyncApiConfig,
): SyncApiClient {
  // info 静态创建客户端，避免重复创建
  return new SyncApiClient(requestFn, config);
}