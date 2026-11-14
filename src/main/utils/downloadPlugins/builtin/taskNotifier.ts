import type {
  DownloadPluginApi,
  DownloadPluginDefinition,
  DownloadPluginManifest,
  TerminalHookContext,
} from '../types';

/** 任务通知清单 */
export const taskNotifierManifest: DownloadPluginManifest = {
  id: 'builtin.task-notifier',
  name: '任务状态通知',
  version: '1.0.0',
  description: '任务完成或失败时写入插件日志并发送站内通知。',
  author: 'Yuna',
  builtin: true,
  enabled: true,
  hooks: ['afterComplete', 'onError'],
  permissions: ['log', 'i18n', 'metadata', 'notify'],
  config: [
    {
      key: 'notifyOnComplete',
      label: '完成时通知',
      description: '任务下载完成后发送站内通知。',
      type: 'boolean',
      defaultValue: true,
    },
    {
      key: 'notifyOnError',
      label: '失败时通知',
      description: '任务失败时发送站内通知。',
      type: 'boolean',
      defaultValue: true,
    },
  ],
};

/**
 * 读取任务名称
 * @param context 终止态上下文
 * @returns 展示名称
 */
const resolveTaskName = (context: TerminalHookContext): string =>
  context.task.name || context.task.gid;

/**
 * 任务完成钩子
 * @param context 终止态上下文
 * @param api 插件接口
 */
const afterComplete = (
  context: TerminalHookContext,
  api: DownloadPluginApi,
): void => {
  const name = resolveTaskName(context);
  api.capabilities.log?.info(
    api.capabilities.i18n?.t('plugin.task.completed', { name }) ??
      `任务已完成：${name}`,
  );
  if (api.config.notifyOnComplete === false) {
    return;
  }
  api.capabilities.notify?.notify({
    title: '下载完成',
    body: name,
    level: 'info',
  });
};

/**
 * 任务失败钩子
 * @param context 终止态上下文
 * @param api 插件接口
 */
const onError = (
  context: TerminalHookContext,
  api: DownloadPluginApi,
): void => {
  const name = resolveTaskName(context);
  const reason = context.error?.message || context.task.errorMessage;
  api.capabilities.log?.warn(
    api.capabilities.i18n?.t('plugin.task.failed', { name }) ??
      `任务失败：${name}`,
  );
  if (api.config.notifyOnError === false) {
    return;
  }
  api.capabilities.notify?.notify({
    title: '下载失败',
    body: reason ? `${name}：${reason}` : name,
    level: 'error',
  });
};

/** 任务通知插件 */
export const taskNotifierPlugin: DownloadPluginDefinition = {
  manifest: taskNotifierManifest,
  afterComplete,
  onError,
};
