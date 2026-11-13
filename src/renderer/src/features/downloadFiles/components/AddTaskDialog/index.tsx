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
import { useLoadConfig, useLoadPreferences } from '../../../../apis/aria2/app';
import { useMessage } from '../../../../hooks/useMessage';
import { AdvancedFields } from './AdvancedFields';
import { LinksTab } from './LinksTab';
import { TorrentTab } from './TorrentTab';
import { interpretTaskInput } from './inputParsers';
import { useActiveTaskIndex } from './hooks/useActiveTaskIndex';
import { useAddTaskHydration } from './hooks/useAddTaskHydration';
import { useLinksSubmit } from './hooks/useLinksSubmit';
import { useTorrentFiles } from './hooks/useTorrentFiles';
import { useTorrentSubmit } from './hooks/useTorrentSubmit';
import {
  AdvancedToggle,
  Body,
  CloseButton,
  Footer,
  Head,
  Hint,
  Title,
} from './styles';
import type { AddTaskFormValues } from './types';

/**
 * 新建任务对话框
 * @returns 对话框元素
 */
export const AddTaskDialog: React.FC = () => {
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
  } = useDownloadCenterNav();
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [form] = Form.useForm<AddTaskFormValues>();
  const [tab, setTab] = useState<'links' | 'torrent'>('links');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // 系统入口种子预填串行链，保证多批事件仍按到达顺序入队
  const torrentIngressChain = useRef<Promise<void>>(Promise.resolve());
  const [configResult] = useLoadConfig();
  const [preferencesResult, refetchPreferences] = useLoadPreferences();
  const { activeUris, activeHashes } = useActiveTaskIndex();

  // 默认保存目录
  const defaultDir = useMemo(
    () => String(configResult.data?.dir ?? ''),
    [configResult.data?.dir],
  );
  // 历史下载目录
  const directoryHistory = useMemo(() => {
    const raw = preferencesResult.data?.user['history-directories'];
    return Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === 'string')
      : [];
  }, [preferencesResult.data?.user]);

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

  /** 关闭并重置 */
  const handleClose = useCallback(() => {
    resetForm();
    closeAddTask();
  }, [closeAddTask, resetForm]);

  /** 提交成功后的收尾 */
  const handleSubmitted = useCallback(() => {
    void refetchPreferences({ data: null });
    handleClose();
    navigate('downloads');
  }, [handleClose, navigate, refetchPreferences]);

  const linksSubmit = useLinksSubmit({
    form,
    activeUris,
    onSubmitted: handleSubmitted,
  });
  const torrentSubmit = useTorrentSubmit({
    form,
    entries: torrentFiles.entries,
    activeHashes,
    onSubmitted: handleSubmitted,
  });
  const submitting = linksSubmit.submitting || torrentSubmit.submitting;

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

  /** 提交任务 */
  const handleSubmit = useCallback(async () => {
    if (tab === 'links') {
      await linksSubmit.submitLinks();
      return;
    }
    await torrentSubmit.submitTorrent();
  }, [linksSubmit, tab, torrentSubmit]);

  return (
    <Modal
      open={addTaskOpen}
      onCancel={handleClose}
      footer={null}
      title={null}
      width="min(640px, calc(100% - 24px))"
      centered
      destroyOnHidden
      className="dl-add-task-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
    >
      <Head>
        <Title>{t("New task")}</Title>
        <CloseButton type="button" aria-label={t("Close")} onClick={handleClose}>
          <X />
        </CloseButton>
      </Head>
      <Form form={form} layout="vertical" initialValues={{ split: 5 }}>
        <Body
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              void handleSubmit();
            }
          }}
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
          {tab === 'links' ? (
            <LinksTab
              history={directoryHistory}
              disabled={linksSubmit.submitting}
            />
          ) : (
            <TorrentTab
              entries={torrentFiles.entries}
              history={directoryHistory}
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
              ? t("Supports HTTP / HTTPS / FTP / magnet links, one task per line")
              : t("Supports selecting multiple torrent files and magnet links")}
          </Hint>
          <div>
            <DownloaderButton size="sm" variant="outline" onClick={handleClose}>
              {t("Cancel")}
            </DownloaderButton>
            <DownloaderButton
              size="sm"
              variant="primary"
              loading={submitting}
              onClick={handleSubmit}
            >
              {t("Download")}
            </DownloaderButton>
          </div>
        </Footer>
      </Form>
    </Modal>
  );
};
