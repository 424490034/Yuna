import React from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { TaskRequestPrefill } from '../../../../../apis/aria2/query';
import type { ReAddTaskOverrides } from '../../../../../apis/aria2/task';
import type { MagnetMetadataReadyPayload } from '../../../../../../../main/utils/aria2/task/magnetMetadataTypes';
import type { DownloadsDialogsController } from '../hooks/useDownloadsDialogs';
import { BtStorageDialog } from './BtStorageDialog';
import { MagnetFileSelectionDialog } from './MagnetFileSelectionDialog';
import { PluginOperationDialog } from './PluginOperationDialog';
import { RemoveTasksDialog } from './RemoveTasksDialog';
import { RetryWithParamsDialog } from './RetryWithParamsDialog';
import { TaskBatchResultDialog } from './TaskBatchResultDialog';
import type { PluginOperationRequest } from './PluginOperationDialog';

/** 插件操作视图 */
export interface DownloadsOverlaysPluginOperations {
  /** 参数请求 */
  request: PluginOperationRequest | null;
  /** 是否提交中 */
  submitting: boolean;
  /** 取消提交 */
  cancel: () => void;
  /** 提交参数 */
  submit: (params: Record<string, string | number | boolean>) => Promise<void>;
}

/** 磁力选择视图 */
export interface DownloadsOverlaysMagnetSelection {
  /** 当前会话 */
  session: MagnetMetadataReadyPayload | null;
  /** 关闭会话 */
  dismiss: (gid: string) => void;
}

/** 对话框组合属性 */
export interface DownloadsOverlaysProps {
  /** 对话框控制器 */
  dialogs: DownloadsDialogsController;
  /** 插件操作 */
  pluginOperations: DownloadsOverlaysPluginOperations;
  /** 磁力选择 */
  magnetSelection: DownloadsOverlaysMagnetSelection;
  /** 加载重试预填 */
  loadPrefill: (gid: string) => Promise<TaskRequestPrefill>;
  /** 带参数重试 */
  retryTaskWithParams: (
    gid: string,
    overrides: ReAddTaskOverrides,
  ) => Promise<unknown>;
  /** 重试后刷新 */
  onRetried: () => void;
}

/**
 * 下载页对话框组合
 * 集中渲染确认、移除、重试参数、BT 存储、批量结果、磁力选择与插件操作
 * @param props 对话框组合属性
 * @returns 对话框元素
 */
export const DownloadsOverlays: React.FC<DownloadsOverlaysProps> = ({
  dialogs,
  pluginOperations,
  magnetSelection,
  loadPrefill,
  retryTaskWithParams,
  onRetried,
}: DownloadsOverlaysProps) => (
  <>
    <ConfirmDialog
      open={Boolean(dialogs.confirmRequest) && !dialogs.removeRequest}
      title={dialogs.confirmTitle}
      content={dialogs.confirmContent}
      danger={
        dialogs.confirmRequest?.kind === 'purge' ||
        dialogs.confirmRequest?.kind === 'stop-seeding'
      }
      loading={dialogs.confirmLoading}
      onConfirm={() => void dialogs.handleConfirm()}
      onCancel={dialogs.closeConfirm}
    />
    {dialogs.removeRequest ? (
      <RemoveTasksDialog
        open
        tasks={dialogs.removeRequest.tasks}
        defaultDeleteFiles={dialogs.removeRequest.defaultDeleteFiles}
        loading={dialogs.confirmLoading}
        onConfirm={(deleteFiles) => void dialogs.handleRemoveConfirm(deleteFiles)}
        onCancel={dialogs.closeConfirm}
      />
    ) : null}
    {dialogs.retryParamsTasks ? (
      <RetryWithParamsDialog
        open
        tasks={dialogs.retryParamsTasks}
        loadPrefill={loadPrefill}
        retry={retryTaskWithParams}
        onRetried={onRetried}
        onClose={dialogs.closeRetryParams}
      />
    ) : null}
    {dialogs.btStorageRequest ? (
      <BtStorageDialog
        key={`${dialogs.btStorageRequest.task.id}-${dialogs.btStorageRequest.mode}`}
        open
        task={dialogs.btStorageRequest.task}
        mode={dialogs.btStorageRequest.mode}
        onClose={dialogs.closeBtStorage}
        onSuccess={dialogs.handleBtStorageSuccess}
      />
    ) : null}
    <TaskBatchResultDialog
      open={Boolean(dialogs.batchResult)}
      title={dialogs.batchResult?.title ?? ''}
      items={dialogs.batchResult?.items ?? []}
      onClose={dialogs.closeBatchResult}
    />
    <MagnetFileSelectionDialog
      session={magnetSelection.session}
      onClose={magnetSelection.dismiss}
      onConfirmed={magnetSelection.dismiss}
    />
    <PluginOperationDialog
      open={Boolean(pluginOperations.request)}
      request={pluginOperations.request}
      submitting={pluginOperations.submitting}
      onCancel={pluginOperations.cancel}
      onSubmit={(params) => void pluginOperations.submit(params)}
    />
  </>
);
