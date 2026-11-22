import { t } from '../../../i18n';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  useDownloadPluginsList,
  useExecuteDownloadPluginCommand,
} from '../../../../../apis/aria2/plugins';
import { useMessage } from '../../../../../hooks/useMessage';
import { buildOperationPayload } from '../utils/pluginOperations';
import type { DownloadPluginOperation } from '../../../../../../../main/utils/downloadPlugins/types';
import type { PluginOperationRequest } from '../components/PluginOperationDialog';
import type { DownloadTaskView } from '../types';

/** 插件任务操作选项 */
export interface UsePluginOperationActionsOptions {
  /** 刷新任务列表 */
  refreshTasks: () => void;
}

/**
 * 插件任务操作
 * 负责发现插件操作、控制参数对话框与执行反馈
 * @param options 选项
 * @returns 插件操作状态与动作
 */
export const usePluginOperationActions = ({
  refreshTasks,
}: UsePluginOperationActionsOptions) => {
  const message = useMessage();
  const [pluginsResult] = useDownloadPluginsList();
  const [, executeCommand] = useExecuteDownloadPluginCommand();
  // 启用插件列表
  const plugins = useMemo(
    () => (pluginsResult.data?.plugins ?? []).filter((plugin) => plugin.enabled),
    [pluginsResult.data],
  );
  // 参数对话框请求
  const [request, setRequest] = useState<PluginOperationRequest | null>(null);
  // 对话框提交中
  const [submitting, setSubmitting] = useState(false);
  // 正在执行的操作键
  const [runningKey, setRunningKey] = useState<string | null>(null);
  // 执行锁，避免重复点击
  const runningRef = useRef(false);

  // 执行插件命令
  const execute = useCallback(
    async (
      pluginId: string,
      operation: DownloadPluginOperation,
      task: DownloadTaskView,
      params: Record<string, string | number | boolean>,
    ) => {
      return executeCommand({
        data: {
          pluginId,
          commandId: operation.command,
          payload: buildOperationPayload(task, params),
        },
      });
    },
    [executeCommand],
  );

  // 无参数操作立即执行
  const runImmediately = useCallback(
    async (
      pluginId: string,
      operation: DownloadPluginOperation,
      task: DownloadTaskView,
    ) => {
      if (runningRef.current) {
        return;
      }
      const key = `${pluginId}:${operation.id}:${task.id}`;
      runningRef.current = true;
      setRunningKey(key);
      message.loading({
        content: t("Running plugin operation..."),
        key,
        duration: 0,
      });
      try {
        await execute(pluginId, operation, task, {});
        message.success({
          content: t("Plugin operation completed"),
          key,
        });
        refreshTasks();
      } catch (error) {
        message.error({
          content: (error as Error).message || t("Plugin operation failed"),
          key,
        });
      } finally {
        runningRef.current = false;
        setRunningKey(null);
      }
    },
    [execute, message, refreshTasks],
  );

  // 菜单点击入口
  const handleOperation = useCallback(
    (pluginId: string, operationId: string, task: DownloadTaskView) => {
      if (runningRef.current) {
        return;
      }
      const plugin = plugins.find((item) => item.manifest.id === pluginId);
      const operation = plugin?.manifest.operations?.find(
        (item) => item.id === operationId,
      );
      if (!plugin || !operation) {
        message.error(t("Plugin operation unavailable"));
        return;
      }
      if (operation.params) {
        setRequest({ pluginId, pluginName: plugin.manifest.name, operation, task });
        return;
      }
      void runImmediately(pluginId, operation, task);
    },
    [message, plugins, runImmediately],
  );

  // 参数对话框提交
  const submit = useCallback(
    async (params: Record<string, string | number | boolean>) => {
      if (!request || runningRef.current) {
        return;
      }
      runningRef.current = true;
      setSubmitting(true);
      try {
        await execute(request.pluginId, request.operation, request.task, params);
        message.success(t("Plugin operation completed"));
        setRequest(null);
        refreshTasks();
      } catch (error) {
        message.error(
          (error as Error).message || t("Plugin operation failed"),
        );
      } finally {
        runningRef.current = false;
        setSubmitting(false);
      }
    },
    [execute, message, refreshTasks, request],
  );

  // 关闭参数对话框
  const cancel = useCallback(() => {
    if (!submitting) {
      setRequest(null);
    }
  }, [submitting]);

  return {
    plugins,
    request,
    submitting,
    runningKey,
    handleOperation,
    submit,
    cancel,
  };
};
