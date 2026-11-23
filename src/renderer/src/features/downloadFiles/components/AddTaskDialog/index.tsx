import { t } from '../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Form, Modal } from 'antd';
import { X } from 'lucide-react';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { DownloaderTabs } from '../ui/Tabs';
import { DownloaderButton } from '../ui/Button';
import { useLoadConfig } from '../../../../apis/aria2/app';
import { useMessage } from '../../../../hooks/useMessage';
import { useDirectoryPreferences } from '../../hooks/useDirectoryPreferences';
import { AdvancedFields } from './AdvancedFields';
import { LinksTab } from './LinksTab';
import { TorrentTab } from './TorrentTab';
import { interpretTaskInput } from './inputParsers';
import { useActiveTaskIndex } from './hooks/useActiveTaskIndex';
import { useAddTaskHydration } from './hooks/useAddTaskHydration';
import { useClipboardAutofill } from './hooks/useClipboardAutofill';
import { useDraftGuard } from './hooks/useDraftGuard';
import { useLinksSubmit } from './hooks/useLinksSubmit';
import { useTorrentFiles } from './hooks/useTorrentFiles';
import { useUrlPreflight } from './hooks/useUrlPreflight';
import { useTorrentSubmit } from './hooks/useTorrentSubmit';
import { DiscardDraftDialog } from './DiscardDraftDialog';
import { TaskConflictDialog } from './TaskConflictDialog';
import type { ConflictAction } from './duplicates';
import {
  AdvancedToggle,
  Body,
  CloseButton,
  Footer,
  FooterActions,
  Head,
  Hint,
  SubmissionError,
  Title,
  WindowPanel,
} from './styles';
import type { AddTaskFormValues } from './types';

/** 新建任务展示形态 */
export type AddTaskDialogVariant = 'modal' | 'window';

/** 新建任务组件属性 */
export interface AddTaskDialogProps {
  /** 展示形态，独立窗口内不再嵌套 Modal */
  variant?: AddTaskDialogVariant;
}

/**
 * 新建任务内容
 * @param props 新建任务属性
 * @returns 新建任务元素
 */
export const AddTaskDialog: React.FC<AddTaskDialogProps> = ({
  variant = 'modal',
}: AddTaskDialogProps) => {
  const {
    addTaskOpen,
    closeAddTask,
    navigate,
    pendingUrl,
    clearPendingUrl,
    addTaskPrefill,
    addTaskTab,
    pendingTorrents,
    consumePendingTorrents,
    setFocusTaskId,
  } = useDownloadCenterNav();
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [form] = Form.useForm<AddTaskFormValues>();
  const [tab, setTab] = useState<'links' | 'torrent'>('links');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // 系统入口种子预填串行链，保证多批事件仍按到达顺序入队
  const torrentIngressChain = useRef<Promise<void>>(Promise.resolve());
  const [configResult] = useLoadConfig();
  const {
    favorites: directoryFavorites,
    history: directoryHistory,
    saving: directorySaving,
    toggleFavorite: toggleDirectoryFavorite,
    refresh: refreshDirectoryPreferences,
  } = useDirectoryPreferences();
  const { uriOwners, hashOwners } = useActiveTaskIndex();

  // 默认保存目录
  const defaultDir = useMemo(
    () => String(configResult.data?.dir ?? ''),
    [configResult.data?.dir],
  );

  // 切换当前目录收藏
  const handleToggleFavorite = useCallback(
    async (directory: string) => {
      if (!directory.trim()) {
        return;
      }
      const ok = await toggleDirectoryFavorite(directory);
      if (!ok) {
        message.error(t('Failed to update directory preferences'));
      }
    },
    [message, toggleDirectoryFavorite],
  );

  /** 文件添加后切换到种子页 */
  const handleFilesAdded = useCallback(() => setTab('torrent'), []);
  const torrentFiles = useTorrentFiles(handleFilesAdded);
  const resetTorrentFiles = torrentFiles.reset;
  const addTorrentFiles = torrentFiles.addFiles;
  const addTorrentPayloads = torrentFiles.addTorrentPayloads;

  /** 重置表单状态 */
  const resetForm = useCallback(() => {
    form.resetFields();
    resetTorrentFiles();
    setTab('links');
    setAdvancedOpen(false);
  }, [form, resetTorrentFiles]);

  /** 直接关闭并重置，用于成功提交与放弃草稿 */
  const finalizeClose = useCallback(() => {
    resetForm();
    closeAddTask();
  }, [closeAddTask, resetForm]);

  /** 提交成功后的收尾 */
  const handleSubmitted = useCallback(() => {
    void refreshDirectoryPreferences();
    finalizeClose();
    navigate('downloads');
  }, [finalizeClose, navigate, refreshDirectoryPreferences]);

  const preflight = useUrlPreflight({
    open: addTaskOpen && tab === 'links',
    form,
  });
  const linksSubmit = useLinksSubmit({
    form,
    uriOwners,
    hashOwners,
    preflightOverrides: preflight.overrides,
    onSubmitted: handleSubmitted,
  });
  const torrentSubmit = useTorrentSubmit({
    form,
    entries: torrentFiles.entries,
    hashOwners,
    removeEntry: torrentFiles.removeEntry,
    onSubmitted: handleSubmitted,
  });
  const submitting = linksSubmit.submitting || torrentSubmit.submitting;
  const resolving = linksSubmit.resolving || torrentSubmit.resolving;
  const busy = submitting || resolving;

  const { autoFill, setAutoFill } = useClipboardAutofill({
    open: addTaskOpen,
    blocked: Boolean(
      pendingUrl ||
        addTaskPrefill ||
        pendingTorrents.length > 0 ||
        addTaskTab === 'torrent',
    ),
    form,
  });

  const { discardOpen, requestClose, confirmDiscard, cancelDiscard } =
    useDraftGuard({
      form,
      torrentCount: torrentFiles.entries.length,
      submitting: busy,
      onClose: finalizeClose,
    });

  useAddTaskHydration({
    open: addTaskOpen,
    pendingUrl,
    prefill: addTaskPrefill,
    defaultDir,
    form,
    clearPendingUrl,
    setTab,
    setAdvancedOpen,
  });

  // 应用系统入口指定的默认标签页
  useEffect(() => {
    if (addTaskOpen) {
      setTab(addTaskTab);
    }
  }, [addTaskOpen, addTaskTab]);

  // 消费系统入口种子预填，按序加入种子队列并切换标签
  useEffect(() => {
    if (!addTaskOpen || pendingTorrents.length === 0) {
      return;
    }
    const batch = pendingTorrents;
    consumePendingTorrents(batch.map((item) => item.id));
    setTab('torrent');
    torrentIngressChain.current = torrentIngressChain.current
      .then(() => addTorrentPayloads(batch))
      .catch(() => undefined);
  }, [
    addTaskOpen,
    pendingTorrents,
    consumePendingTorrents,
    addTorrentPayloads,
  ]);

  /** 拖拽链接或种子文件 */
  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const files = Array.from(event.dataTransfer.files ?? []).filter((file) =>
        file.name.toLowerCase().endsWith('.torrent'),
      );
      if (files.length > 0) {
        void addTorrentFiles(files);
        return;
      }
      const text = event.dataTransfer.getData('text/plain').trim();
      if (!text) {
        return;
      }
      const result = interpretTaskInput(text);
      if (result && !result.rejected && result.urls?.length) {
        setTab('links');
        form.setFieldsValue({ urls: result.urls.join('\n') });
      } else if (result?.userNotice) {
        message.warning(result.userNotice.message);
      }
    },
    [form, message, addTorrentFiles],
  );

  // 当前冲突与处理函数
  const conflict = linksSubmit.conflict ?? torrentSubmit.conflict;
  const conflictPosition = linksSubmit.conflict
    ? linksSubmit.conflictPosition
    : torrentSubmit.conflictPosition;
  const resolveConflict = linksSubmit.conflict
    ? linksSubmit.resolveConflict
    : torrentSubmit.resolveConflict;
  const submissionError =
    tab === 'links' ? linksSubmit.error : torrentSubmit.error;
  const dismissConflict = linksSubmit.conflict
    ? linksSubmit.dismissConflict
    : torrentSubmit.dismissConflict;

  /** 处理冲突并在查看已有任务后定位 */
  const handleResolveConflict = useCallback(
    async (action: ConflictAction) => {
      const existingTaskId = conflict?.existingTaskId;
      await resolveConflict(action);
      if (action === 'view-existing' && existingTaskId) {
        setFocusTaskId(existingTaskId);
        navigate('downloads');
      }
    },
    [conflict?.existingTaskId, navigate, resolveConflict, setFocusTaskId],
  );

  /** 提交任务 */
  const handleSubmit = useCallback(async () => {
    if (busy || conflict || discardOpen) {
      return;
    }
    if (tab === 'links') {
      await linksSubmit.submitLinks();
      return;
    }
    await torrentSubmit.submitTorrent();
  }, [
    busy,
    conflict,
    discardOpen,
    linksSubmit,
    tab,
    torrentSubmit,
  ]);

  // 独立窗口支持 Esc 关闭，与对话框行为保持一致
  useEffect(() => {
    if (variant !== 'window') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [requestClose, variant]);

  const dialogContent = (
    <>
      <Head>
        <Title>{t("New task")}</Title>
        <CloseButton
          type="button"
          aria-label={t("Close")}
          aria-disabled={busy}
          disabled={busy}
          onClick={requestClose}
        >
          <X />
        </CloseButton>
      </Head>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ split: 5 }}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault();
            void handleSubmit();
          }
        }}
      >
        <Body
          $window={variant === 'window'}
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
        >
          <DownloaderTabs
            items={[
              { key: 'links', label: t("Link") },
              { key: 'torrent', label: t("Torrent") },
            ]}
            value={tab}
            onChange={(key) => setTab(key as 'links' | 'torrent')}
            block
          />
          {submissionError ? (
            <SubmissionError
              id="dl-add-task-submission-error"
              role="alert"
              aria-live="assertive"
            >
              {submissionError}
            </SubmissionError>
          ) : null}
          {tab === 'links' ? (
            <LinksTab
              history={directoryHistory}
              favorites={directoryFavorites}
              onToggleFavorite={handleToggleFavorite}
              toggleFavoriteBusy={directorySaving}
              disabled={busy}
              autoFillClipboard={autoFill}
              onAutoFillClipboardChange={setAutoFill}
              hasError={Boolean(submissionError)}
              errorId="dl-add-task-submission-error"
              preflightEntries={preflight.entries}
              onPreflightFilenameChange={preflight.setFilename}
              onPreflightConflictAction={preflight.setConflictAction}
            />
          ) : (
            <TorrentTab
              entries={torrentFiles.entries}
              history={directoryHistory}
              favorites={directoryFavorites}
              onToggleFavorite={handleToggleFavorite}
              toggleFavoriteBusy={directorySaving}
              onFileChange={torrentFiles.handleFileChange}
              onRemove={torrentFiles.removeEntry}
              onSelectionChange={torrentFiles.updateSelection}
            />
          )}
          <AdvancedToggle
            type="button"
            onClick={() => setAdvancedOpen((previous) => !previous)}
          >
            {advancedOpen ? t("Hide advanced options") : t("Advanced options")}
          </AdvancedToggle>
          {advancedOpen ? (
            <AdvancedFields torrentMode={tab === 'torrent'} />
          ) : null}
        </Body>
        <Footer>
          <Hint>
            {tab === 'links'
              ? t("Supports HTTP/HTTPS/FTP/magnet links; .m3u8/.mpd links create media tasks automatically")
              : t("Supports selecting multiple torrent files and magnet links")}
          </Hint>
          <FooterActions>
            <DownloaderButton
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={requestClose}
            >
              {t("Cancel")}
            </DownloaderButton>
            <DownloaderButton
              size="sm"
              variant="primary"
              loading={busy}
              disabled={busy}
              onClick={handleSubmit}
            >
              {t("Download")}
            </DownloaderButton>
          </FooterActions>
        </Footer>
      </Form>
    </>
  );

  return (
    <>
      {variant === 'window' ? (
        <WindowPanel>{dialogContent}</WindowPanel>
      ) : (
        <Modal
          open={addTaskOpen}
          onCancel={requestClose}
          footer={null}
          title={null}
          width="min(640px, calc(100% - 24px))"
          centered
          destroyOnHidden
          mask={{ closable: !busy }}
          closable={false}
          className="dl-add-task-modal"
          getContainer={() =>
            containerId
              ? (document.getElementById(containerId) as HTMLElement)
              : document.body
          }
        >
          {dialogContent}
        </Modal>
      )}
      <TaskConflictDialog
        conflict={conflict}
        position={conflictPosition}
        busy={resolving}
        onViewExisting={() => {
          void handleResolveConflict('view-existing');
        }}
        onCreateCopy={() => {
          void handleResolveConflict('create-copy');
        }}
        onUseExisting={() => {
          void handleResolveConflict('use-existing');
        }}
        onDismiss={dismissConflict}
      />
      <DiscardDraftDialog
        open={discardOpen}
        onDiscard={confirmDiscard}
        onKeepEditing={cancelDiscard}
      />
    </>
  );
};
