// info Composer 同步端点路由映射
// info 注册草稿缓存、输入历史、消息编辑、工具栏配置、快捷短语、同步管理端点

import { NodeIPCServerUrl } from '../../consts/router';
import {
  draftSaveHandler,
  draftLoadHandler,
  draftRemoveHandler,
} from '../../server/ai/draftCache';
import { inputHistoryQueryHandler, inputHistoryRecordHandler } from '../../server/ai/inputHistory';
import {
  messageEditHandler,
  messageForkHandler,
  messageUndoEditHandler,
} from '../../server/ai/messageEdit';
import {
  toolbarConfigSaveHandler,
  toolbarConfigLoadHandler,
} from '../../server/ai/toolbarConfig';
import {
  quickPhraseListHandler,
  quickPhraseCreateHandler,
  quickPhraseUpdateHandler,
  quickPhraseDeleteHandler,
} from '../../server/ai/quickPhrases';
import {
  syncHealthHandler,
  syncMetricsHandler,
  syncBatchHandler,
  syncAuditQueryHandler,
  syncAuditStatsHandler,
} from '../../server/ai/syncManager';
import {
  webBrowserTabSaveHandler,
  webBrowserTabLoadHandler,
  webBrowserTabListHandler,
  webBrowserTabDeleteHandler,
} from '../../server/ai/webBrowserSync';
import {
  webBrowserBookmarkSaveHandler,
  webBrowserBookmarkListHandler,
  webBrowserBookmarkDeleteHandler,
} from '../../server/ai/webBrowserBookmark';
import {
  webBrowserHistorySaveHandler,
  webBrowserHistoryQueryHandler,
  webBrowserHistoryDeleteHandler,
} from '../../server/ai/webBrowserHistory';
import {
  webBrowserSettingsSaveHandler,
  webBrowserSettingsLoadHandler,
  webBrowserSettingsResetHandler,
} from '../../server/ai/webBrowserSettings';
import {
  webBrowserSessionSaveHandler,
  webBrowserSessionLoadHandler,
  webBrowserSessionListHandler,
  webBrowserSessionDeleteHandler,
} from '../../server/ai/webBrowserSession';
import {
  webBrowserDownloadSaveHandler,
  webBrowserDownloadQueryHandler,
  webBrowserDownloadDeleteHandler,
} from '../../server/ai/webBrowserDownload';
import {
  webBrowserCookieSaveHandler,
  webBrowserCookieListHandler,
  webBrowserCookieDeleteHandler,
} from '../../server/ai/webBrowserCookie';
import {
  webSearchHistorySaveHandler,
  webSearchHistoryQueryHandler,
  webSearchHistoryDeleteHandler,
} from '../../server/ai/webSearchHistory';
import {
  fileUploadHistorySaveHandler,
  fileUploadHistoryQueryHandler,
  fileUploadHistoryDeleteHandler,
} from '../../server/ai/fileUploadHistory';
import {
  notificationSettingsSaveHandler,
  notificationSettingsLoadHandler,
  notificationSettingsResetHandler,
} from '../../server/ai/notificationSettings';

export default {
  // info 草稿缓存
  [NodeIPCServerUrl.AIDraftSave]: draftSaveHandler,
  [NodeIPCServerUrl.AIDraftLoad]: draftLoadHandler,
  [NodeIPCServerUrl.AIDraftRemove]: draftRemoveHandler,

  // info 输入历史
  [NodeIPCServerUrl.AIInputHistoryQuery]: inputHistoryQueryHandler,
  [NodeIPCServerUrl.AIInputHistoryRecord]: inputHistoryRecordHandler,

  // info 消息编辑
  [NodeIPCServerUrl.AIMessageEdit]: messageEditHandler,
  [NodeIPCServerUrl.AIMessageFork]: messageForkHandler,
  [NodeIPCServerUrl.AIMessageUndoEdit]: messageUndoEditHandler,

  // info 工具栏配置
  [NodeIPCServerUrl.AIToolbarConfigSave]: toolbarConfigSaveHandler,
  [NodeIPCServerUrl.AIToolbarConfigLoad]: toolbarConfigLoadHandler,

  // info 快捷短语
  [NodeIPCServerUrl.AIQuickPhraseList]: quickPhraseListHandler,
  [NodeIPCServerUrl.AIQuickPhraseCreate]: quickPhraseCreateHandler,
  [NodeIPCServerUrl.AIQuickPhraseUpdate]: quickPhraseUpdateHandler,
  [NodeIPCServerUrl.AIQuickPhraseDelete]: quickPhraseDeleteHandler,

  // info 同步系统管理
  [NodeIPCServerUrl.AISyncHealth]: syncHealthHandler,
  [NodeIPCServerUrl.AISyncMetrics]: syncMetricsHandler,
  [NodeIPCServerUrl.AISyncBatch]: syncBatchHandler,
  [NodeIPCServerUrl.AISyncAuditQuery]: syncAuditQueryHandler,
  [NodeIPCServerUrl.AISyncAuditStats]: syncAuditStatsHandler,

  // info Web Browser 标签页同步
  [NodeIPCServerUrl.AIWebBrowserTabSave]: webBrowserTabSaveHandler,
  [NodeIPCServerUrl.AIWebBrowserTabLoad]: webBrowserTabLoadHandler,
  [NodeIPCServerUrl.AIWebBrowserTabList]: webBrowserTabListHandler,
  [NodeIPCServerUrl.AIWebBrowserTabDelete]: webBrowserTabDeleteHandler,

  // info Web Browser 书签同步
  [NodeIPCServerUrl.AIWebBrowserBookmarkSave]: webBrowserBookmarkSaveHandler,
  [NodeIPCServerUrl.AIWebBrowserBookmarkList]: webBrowserBookmarkListHandler,
  [NodeIPCServerUrl.AIWebBrowserBookmarkDelete]: webBrowserBookmarkDeleteHandler,

  // info Web Browser 浏览历史同步
  [NodeIPCServerUrl.AIWebBrowserHistorySave]: webBrowserHistorySaveHandler,
  [NodeIPCServerUrl.AIWebBrowserHistoryQuery]: webBrowserHistoryQueryHandler,
  [NodeIPCServerUrl.AIWebBrowserHistoryDelete]: webBrowserHistoryDeleteHandler,

  // info Web Browser 设置同步
  [NodeIPCServerUrl.AIWebBrowserSettingsSave]: webBrowserSettingsSaveHandler,
  [NodeIPCServerUrl.AIWebBrowserSettingsLoad]: webBrowserSettingsLoadHandler,
  [NodeIPCServerUrl.AIWebBrowserSettingsReset]: webBrowserSettingsResetHandler,

  // info Web Browser 会话同步
  [NodeIPCServerUrl.AIWebBrowserSessionSave]: webBrowserSessionSaveHandler,
  [NodeIPCServerUrl.AIWebBrowserSessionLoad]: webBrowserSessionLoadHandler,
  [NodeIPCServerUrl.AIWebBrowserSessionList]: webBrowserSessionListHandler,
  [NodeIPCServerUrl.AIWebBrowserSessionDelete]: webBrowserSessionDeleteHandler,

  // info Web Browser 下载历史同步
  [NodeIPCServerUrl.AIWebBrowserDownloadSave]: webBrowserDownloadSaveHandler,
  [NodeIPCServerUrl.AIWebBrowserDownloadQuery]: webBrowserDownloadQueryHandler,
  [NodeIPCServerUrl.AIWebBrowserDownloadDelete]: webBrowserDownloadDeleteHandler,

  // info Web Browser Cookie 权限同步
  [NodeIPCServerUrl.AIWebBrowserCookieSave]: webBrowserCookieSaveHandler,
  [NodeIPCServerUrl.AIWebBrowserCookieList]: webBrowserCookieListHandler,
  [NodeIPCServerUrl.AIWebBrowserCookieDelete]: webBrowserCookieDeleteHandler,

  // info Web Search 搜索历史同步
  [NodeIPCServerUrl.AIWebSearchHistorySave]: webSearchHistorySaveHandler,
  [NodeIPCServerUrl.AIWebSearchHistoryQuery]: webSearchHistoryQueryHandler,
  [NodeIPCServerUrl.AIWebSearchHistoryDelete]: webSearchHistoryDeleteHandler,

  // info File Upload 文件上传历史同步
  [NodeIPCServerUrl.AIFileUploadHistorySave]: fileUploadHistorySaveHandler,
  [NodeIPCServerUrl.AIFileUploadHistoryQuery]: fileUploadHistoryQueryHandler,
  [NodeIPCServerUrl.AIFileUploadHistoryDelete]: fileUploadHistoryDeleteHandler,

  // info Notification 通知设置同步
  [NodeIPCServerUrl.AINotificationSettingsSave]: notificationSettingsSaveHandler,
  [NodeIPCServerUrl.AINotificationSettingsLoad]: notificationSettingsLoadHandler,
  [NodeIPCServerUrl.AINotificationSettingsReset]: notificationSettingsResetHandler,
};