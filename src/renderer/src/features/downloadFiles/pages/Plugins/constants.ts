import type {
  DownloadPluginCapabilityName,
  DownloadPluginHookName,
} from '../../../../../../main/utils/downloadPlugins/types';

/** 能力说明 */
export const CAPABILITY_TEXT: Record<
  DownloadPluginCapabilityName,
  string
> = {
  log: '写入插件日志',
  app: '读取应用名称、版本与平台',
  i18n: '解析内置多语言文案',
  storage: '读写插件独立键值存储',
  metadata: '读写当前任务元数据',
  notify: '发送站内通知事件',
};

/** 钩子说明 */
export const HOOK_TEXT: Record<DownloadPluginHookName, string> = {
  beforeCreate: '创建下载任务前修改 URL、请求头、保存目录与受限引擎选项',
  afterComplete: '任务完成后执行，不可修改任务状态',
  onError: '任务失败后执行，不可修改任务状态',
};

/** 日志级别文案 */
export const LOG_LEVEL_TEXT: Record<'info' | 'warn' | 'error', string> = {
  info: '信息',
  warn: '警告',
  error: '错误',
};
