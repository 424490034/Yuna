import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Form, Input, Modal } from 'antd';
import styled from 'styled-components';
import { FileDown, X } from 'lucide-react';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { DownloaderTabs } from '../ui/Tabs';
import { DownloaderButton } from '../ui/Button';
import { DownloaderTheme } from '../../styles/tokens';
import { useLoadConfig } from '../../../../apis/aria2/app';
import { FolderSelectInput } from '../../../../components/Form/FolderSelectInput';
import {
  useAddTorrentTask,
  useAddUriTask,
} from '../../../../apis/aria2/task';
import { useMessage } from '../../../../hooks/useMessage';
import { AdvancedFields } from './AdvancedFields';
import { TorrentFilePanel } from './TorrentFilePanel';
import { parseTaskInput } from './inputParsers';
import { useParseTorrent } from '../../../../apis/aria2/downloader';
import { useDownloadTasks } from '../../pages/Downloads/hooks/useDownloadTasks';
import type { TorrentMetadata } from '../../../../../../main/utils/aria2/utils/torrent';

/** 对话框头部 */
const Head = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 44px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--dl-border);
`;

/** 标题 */
const Title = styled.div`
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 关闭按钮 */
const CloseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
    color: var(--dl-foreground);
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 对话框主体 */
const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 420px;
  padding: 16px;
  overflow: auto;
`;

/** 底部 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-top: 1px solid var(--dl-border);
`;

/** 提示 */
const Hint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 高级开关 */
const AdvancedToggle = styled.button`
  align-self: flex-start;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  cursor: pointer;

  &:hover {
    color: var(--dl-foreground);
  }
`;

/** 文件选择区 */
const FilePicker = styled.label`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 150px;
  border: 2px dashed var(--dl-border);
  border-radius: 8px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.body};
  cursor: pointer;

  &:hover {
    border-color: var(--dl-focus-ring);
  }

  & > svg {
    width: 24px;
    height: 24px;
  }
`;

/** 隐藏输入 */
const HiddenInput = styled.input`
  display: none;
`;

/** 表单字段 */
const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 字段标签 */
const FieldLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 表单值 */
interface AddTaskFormValues {
  urls?: string;
  dir?: string;
  filename?: string;
  split?: number;
  userAgent?: string;
  referer?: string;
  allProxy?: string;
  cookie?: string;
  authorization?: string;
  headers?: string;
  extraUris?: string;
  magnet?: string;
  maxDownloadLimit?: number;
  maxUploadLimit?: number;
  seedRatio?: number;
}

/** URL 校验 */
const isValidUrl = (value: string) =>
  /^(https?|ftp):\/\/\S+/i.test(value) || /^magnet:\?/i.test(value);

/**
 * 新建任务对话框
 * @returns 对话框元素
 */
export const AddTaskDialog: React.FC = () => {
  const { addTaskOpen, closeAddTask, navigate, pendingUrl, clearPendingUrl } =
    useDownloadCenterNav();
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [form] = Form.useForm<AddTaskFormValues>();
  const [tab, setTab] = useState<'links' | 'torrent'>('links');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [torrentFile, setTorrentFile] = useState<{ name: string; base64: string } | null>(null);
  const [torrentMetadata, setTorrentMetadata] = useState<TorrentMetadata | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [configResult] = useLoadConfig();
  const [, addUri] = useAddUriTask({ uris: [] });
  const [, addTorrent] = useAddTorrentTask({ torrent: '' });
  const [, parseTorrent] = useParseTorrent();
  const { tasks } = useDownloadTasks();
  // 进行中任务链接，用于重复任务提示
  const activeUris = useMemo(
    () =>
      new Set(
        tasks
          .filter((task) =>
            ['active', 'waiting', 'paused'].includes(task.status),
          )
          .flatMap((task) => task.uris),
      ),
    [tasks],
  );
  // 进行中 BT InfoHash
  const activeHashes = useMemo(
    () =>
      new Set(
        tasks
          .filter(
            (task) =>
              ['active', 'waiting', 'paused'].includes(task.status) &&
              Boolean(task.infoHash),
          )
          .map((task) => task.infoHash as string),
      ),
    [tasks],
  );

  // 默认保存目录
  const defaultDir = useMemo(
    () => String(configResult.data?.dir ?? ''),
    [configResult.data?.dir],
  );

  // 打开时写入默认目录
  useEffect(() => {
    if (addTaskOpen && defaultDir) {
      form.setFieldsValue({ dir: defaultDir });
    }
  }, [addTaskOpen, defaultDir, form]);

  // 外部协议链接自动填入
  useEffect(() => {
    if (!addTaskOpen || !pendingUrl) {
      return;
    }
    setTab('links');
    form.setFieldsValue({ urls: pendingUrl });
    clearPendingUrl();
  }, [addTaskOpen, clearPendingUrl, form, pendingUrl]);

  // 重置表单状态
  const resetForm = useCallback(() => {
    form.resetFields();
    setTorrentFile(null);
    setTorrentMetadata(null);
    setSelectedFiles([]);
    setTab('links');
    setAdvancedOpen(false);
  }, [form]);

  // 关闭并重置
  const handleClose = useCallback(() => {
    resetForm();
    closeAddTask();
  }, [closeAddTask, resetForm]);

  // 读取种子文件
  const processTorrentFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const result = String(reader.result ?? '');
        const base64 = result.replace(/^data:[^;]+;base64,/, '');
        setTorrentFile({ name: file.name, base64 });
        setTorrentMetadata(null);
        setSelectedFiles([]);
        try {
          const parsed = await parseTorrent({ data: { torrent: base64 } });
          if (!parsed.data) {
            throw new Error('种子文件解析失败');
          }
          setTorrentMetadata(parsed.data);
          setSelectedFiles(parsed.data.files.map((item) => item.index));
        } catch (err) {
          message.error((err as Error).message || '种子文件解析失败');
        }
      };
      reader.readAsDataURL(file);
    },
    [message, parseTorrent],
  );

  // 文件选择
  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) {
        processTorrentFile(file);
      }
    },
    [processTorrentFile],
  );

  // 拖拽链接或种子文件
  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const file = event.dataTransfer.files?.[0];
      if (file && file.name.toLowerCase().endsWith('.torrent')) {
        setTab('torrent');
        processTorrentFile(file);
        return;
      }
      const text = event.dataTransfer.getData('text/plain').trim();
      if (text && isValidUrl(text)) {
        setTab('links');
        form.setFieldsValue({ urls: text });
      }
    },
    [form, processTorrentFile],
  );

  // 打开时读取剪贴板链接
  useEffect(() => {
    if (!addTaskOpen || pendingUrl || !navigator.clipboard?.readText) {
      return;
    }
    void navigator.clipboard
      .readText()
      .then((text) => {
        const value = text.trim();
        if (isValidUrl(value)) {
          form.setFieldsValue({ urls: value });
        }
      })
      .catch(() => undefined);
  }, [addTaskOpen, form, pendingUrl]);

  // 解析多行文本
  const toLines = useCallback(
    (value?: string) =>
      (value ?? '')
        .split(/\r?\n/g)
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    [],
  );

  // 提交任务
  const handleSubmit = useCallback(async () => {
    const values = form.getFieldsValue(true);

    if (tab === 'links') {
      const parsed = parseTaskInput(values.urls ?? '');
      const inputUrls = [...parsed.urls, ...toLines(values.extraUris)];
      if (inputUrls.length === 0) {
        message.error('请至少输入一个下载链接');
        return;
      }
      const urls = inputUrls.filter((url) => isValidUrl(url));
      const invalidCount = inputUrls.length - urls.length;
      if (urls.length === 0) {
        message.error('没有有效的下载链接');
        return;
      }
      if (invalidCount > 0) {
        message.warning(`已跳过 ${invalidCount} 条格式无效的链接`);
      }
      const duplicate = urls.find((url) => activeUris.has(url));
      if (duplicate) {
        message.warning('该链接已在下载队列中，请勿重复添加');
        return;
      }

      const options: Record<string, string | string[]> = {};
      if (values.dir) options.dir = values.dir;
      if (values.split) options.split = String(values.split);
      const userAgent = values.userAgent || parsed.userAgent;
      const referer = values.referer || parsed.referer;
      const cookie = values.cookie || parsed.cookie;
      if (userAgent) options['user-agent'] = userAgent;
      if (referer) options.referer = referer;
      if (values.allProxy) options['all-proxy'] = values.allProxy;
      if (cookie) options.cookie = cookie;
      const headers = [...toLines(values.headers), ...parsed.headers];
      if (values.authorization) {
        headers.push(`Authorization: ${values.authorization}`);
      }
      if (headers.length > 0) {
        options.header = headers;
      }

      setSubmitting(true);
      try {
        const result = await addUri({
          data: {
            uris: urls,
            outs:
              urls.length === 1 && values.filename
                ? [values.filename]
                : undefined,
            options,
          },
        });
        if (!result.data || result.data.length === 0) {
          throw new Error('任务创建失败');
        }
        message.success('任务已添加');
        handleClose();
        navigate('downloads');
      } catch (err) {
        message.error((err as Error).message || '任务创建失败');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const magnet = values.magnet?.trim() ?? '';
    if (!torrentFile && !magnet) {
      message.error('请选择种子文件或输入磁力链接');
      return;
    }

    if (torrentFile && selectedFiles.length === 0) {
      message.error('请至少选择一个要下载的文件');
      return;
    }
    if (
      torrentMetadata?.infoHash &&
      activeHashes.has(torrentMetadata.infoHash)
    ) {
      message.warning('该种子任务已在下载队列中，请勿重复添加');
      return;
    }

    const options: Record<string, string> = {};
    if (values.dir) options.dir = values.dir;
    if (values.maxDownloadLimit) {
      options['max-download-limit'] = String(values.maxDownloadLimit);
    }
    if (values.maxUploadLimit) {
      options['max-upload-limit'] = String(values.maxUploadLimit);
    }
    if (values.seedRatio !== undefined && values.seedRatio !== null) {
      options['seed-ratio'] = String(values.seedRatio);
    }
    if (
      torrentMetadata &&
      selectedFiles.length > 0 &&
      selectedFiles.length < torrentMetadata.files.length
    ) {
      options['select-file'] = selectedFiles.join(',');
    }

    setSubmitting(true);
    try {
      const result = await addTorrent({
        data: {
          torrent: torrentFile?.base64 ?? magnet,
          uris: toLines(values.extraUris),
          options,
        },
      });
      if (!result.data || result.data.length === 0) {
        throw new Error('任务创建失败');
      }
      message.success('任务已添加');
      handleClose();
      navigate('downloads');
    } catch (err) {
      message.error((err as Error).message || '任务创建失败');
    } finally {
      setSubmitting(false);
    }
  }, [
    activeHashes,
    activeUris,
    addTorrent,
    addUri,
    handleClose,
    form,
    message,
    navigate,
    selectedFiles,
    tab,
    toLines,
    torrentFile,
    torrentMetadata,
  ]);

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
        <Title>新建任务</Title>
        <CloseButton type="button" aria-label="关闭" onClick={handleClose}>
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
              { key: 'links', label: '链接' },
              { key: 'torrent', label: '种子' },
            ]}
            value={tab}
            onChange={(key) => setTab(key as 'links' | 'torrent')}
            block
          />
          {tab === 'links' ? (
            <>
              <Form.Item name="urls" label="链接">
                <Input.TextArea
                  rows={5}
                  placeholder="输入 URL 或磁力链接，每行一个"
                />
              </Form.Item>
              <Form.Item name="dir" label="保存到">
                <FolderSelectInput placeholder="选择文件夹…" />
              </Form.Item>
            </>
          ) : (
            <>
              <Field>
                <FieldLabel>种子文件</FieldLabel>
                <FilePicker>
                  <FileDown />
                  {torrentFile ? torrentFile.name : '点击选择 .torrent 文件'}
                  <HiddenInput
                    type="file"
                    accept=".torrent"
                    onChange={handleFileChange}
                  />
                </FilePicker>
              </Field>
              {torrentMetadata ? (
                <TorrentFilePanel
                  metadata={torrentMetadata}
                  selected={selectedFiles}
                  onChange={setSelectedFiles}
                />
              ) : null}
              <Form.Item name="magnet" label="磁力链接">
                <Input placeholder="magnet:?xt=urn:btih:…" />
              </Form.Item>
              <Form.Item name="dir" label="保存到">
                <FolderSelectInput placeholder="选择文件夹…" />
              </Form.Item>
            </>
          )}
          <AdvancedToggle type="button" onClick={() => setAdvancedOpen((prev) => !prev)}>
            {advancedOpen ? '收起高级选项' : '高级选项'}
          </AdvancedToggle>
          {advancedOpen ? (
            <AdvancedFields torrentMode={tab === 'torrent'} />
          ) : null}
        </Body>
        <Footer>
          <Hint>
            {tab === 'links' ? '支持 HTTP / HTTPS / FTP / 磁力链接' : '支持种子文件与磁力链接'}
          </Hint>
          <div>
            <DownloaderButton size="sm" variant="outline" onClick={handleClose}>
              取消
            </DownloaderButton>
            <DownloaderButton
              size="sm"
              variant="primary"
              loading={submitting}
              onClick={handleSubmit}
            >
              下载
            </DownloaderButton>
          </div>
        </Footer>
      </Form>
    </Modal>
  );
};
