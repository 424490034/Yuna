import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Form, Input, Modal } from 'antd';
import styled from 'styled-components';
import { FileDown, Trash2, X } from 'lucide-react';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { DownloaderTabs } from '../ui/Tabs';
import { DownloaderButton } from '../ui/Button';
import { DownloaderTheme } from '../../styles/tokens';
import { useLoadConfig, useLoadPreferences } from '../../../../apis/aria2/app';
import {
  useAddTorrentTask,
  useAddUriTask,
} from '../../../../apis/aria2/task';
import { useMessage } from '../../../../hooks/useMessage';
import { AdvancedFields } from './AdvancedFields';
import { DirectoryInput } from './DirectoryInput';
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

/** 种子列表 */
const TorrentList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 种子条目 */
const TorrentEntryCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 种子条目头部 */
const TorrentEntryHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

/** 种子文件名 */
const TorrentEntryName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 移除种子按钮 */
const RemoveTorrentButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-destructive);
  cursor: pointer;

  &:hover {
    background: color-mix(in srgb, var(--dl-destructive) 10%, transparent);
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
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

/** 种子条目 */
interface TorrentEntry {
  /** 唯一标识 */
  key: string;
  /** 文件名 */
  name: string;
  /** Base64 数据 */
  base64: string;
  /** 种子元数据 */
  metadata: TorrentMetadata | null;
  /** 选中文件索引 */
  selected: number[];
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
  const [torrentEntries, setTorrentEntries] = useState<TorrentEntry[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [configResult] = useLoadConfig();
  const [preferencesResult, refetchPreferences] = useLoadPreferences();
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

  // 历史下载目录
  const directoryHistory = useMemo(() => {
    const raw = preferencesResult.data?.user['history-directories'];
    return Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === 'string')
      : [];
  }, [preferencesResult.data?.user]);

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
    setTorrentEntries([]);
    setTab('links');
    setAdvancedOpen(false);
  }, [form]);

  // 关闭并重置
  const handleClose = useCallback(() => {
    resetForm();
    closeAddTask();
  }, [closeAddTask, resetForm]);

  // 读取文件为 Base64
  const readFileBase64 = useCallback(
    (file: File) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          resolve(result.replace(/^data:[^;]+;base64,/, ''));
        };
        reader.onerror = () => reject(new Error('读取文件失败'));
        reader.readAsDataURL(file);
      }),
    [],
  );

  // 构建单个种子条目
  const buildTorrentEntry = useCallback(
    async (file: File): Promise<TorrentEntry | null> => {
      try {
        const base64 = await readFileBase64(file);
        const parsed = await parseTorrent({ data: { torrent: base64 } });
        if (!parsed.data) {
          throw new Error('种子元数据解析失败');
        }
        return {
          key: crypto.randomUUID(),
          name: file.name,
          base64,
          metadata: parsed.data,
          selected: parsed.data.files.map((item) => item.index),
        };
      } catch (err) {
        message.error(`${file.name}：${(err as Error).message || '解析失败'}`);
        return null;
      }
    },
    [message, parseTorrent, readFileBase64],
  );

  // 读取多个种子文件
  const processTorrentFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) {
        return;
      }
      setTab('torrent');
      const entries = await Promise.all(files.map(buildTorrentEntry));
      const validEntries = entries.filter(
        (entry): entry is TorrentEntry => entry !== null,
      );
      if (validEntries.length > 0) {
        setTorrentEntries((previous) => [...previous, ...validEntries]);
      }
    },
    [buildTorrentEntry],
  );

  // 文件选择
  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []).filter((file) =>
        file.name.toLowerCase().endsWith('.torrent'),
      );
      event.target.value = '';
      if (files.length === 0) {
        message.error('请选择 .torrent 文件');
        return;
      }
      void processTorrentFiles(files);
    },
    [message, processTorrentFiles],
  );

  // 拖拽链接或种子文件
  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const files = Array.from(event.dataTransfer.files ?? []).filter((file) =>
        file.name.toLowerCase().endsWith('.torrent'),
      );
      if (files.length > 0) {
        void processTorrentFiles(files);
        return;
      }
      const text = event.dataTransfer.getData('text/plain').trim();
      if (text && isValidUrl(text)) {
        setTab('links');
        form.setFieldsValue({ urls: text });
      }
    },
    [form, processTorrentFiles],
  );

  // 更新种子条目选中文件
  const updateTorrentSelection = useCallback(
    (key: string, selected: number[]) => {
      setTorrentEntries((previous) =>
        previous.map((entry) =>
          entry.key === key ? { ...entry, selected } : entry,
        ),
      );
    },
    [],
  );

  // 移除种子条目
  const removeTorrentEntry = useCallback((key: string) => {
    setTorrentEntries((previous) =>
      previous.filter((entry) => entry.key !== key),
    );
  }, []);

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
        void refetchPreferences({ data: null });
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
    if (torrentEntries.length === 0 && !magnet) {
      message.error('请选择种子文件或输入磁力链接');
      return;
    }

    const emptySelection = torrentEntries.find(
      (entry) => entry.metadata && entry.selected.length === 0,
    );
    if (emptySelection) {
      message.error(`请为 ${emptySelection.name} 至少选择一个文件`);
      return;
    }

    // 批量添加前去重，包含队列中已有任务与本批次重复种子
    const seenHashes = new Set<string>();
    const duplicate = torrentEntries.find((entry) => {
      const infoHash = entry.metadata?.infoHash;
      if (!infoHash) {
        return false;
      }
      if (activeHashes.has(infoHash) || seenHashes.has(infoHash)) {
        return true;
      }
      seenHashes.add(infoHash);
      return false;
    });
    if (duplicate) {
      message.warning(`种子 ${duplicate.name} 已在下载队列中，请勿重复添加`);
      return;
    }

    const baseOptions: Record<string, string> = {};
    if (values.dir) baseOptions.dir = values.dir;
    if (values.maxDownloadLimit) {
      baseOptions['max-download-limit'] = String(values.maxDownloadLimit);
    }
    if (values.maxUploadLimit) {
      baseOptions['max-upload-limit'] = String(values.maxUploadLimit);
    }
    if (values.seedRatio !== undefined && values.seedRatio !== null) {
      baseOptions['seed-ratio'] = String(values.seedRatio);
    }

    // 添加单个种子并返回结果
    const addEntry = async (
      entry: TorrentEntry,
    ): Promise<{ ok: boolean; name: string; error: string }> => {
      const options = { ...baseOptions };
      if (
        entry.metadata &&
        entry.selected.length > 0 &&
        entry.selected.length < entry.metadata.files.length
      ) {
        options['select-file'] = entry.selected.join(',');
      }
      try {
        const result = await addTorrent({
          data: {
            torrent: entry.base64,
            options,
          },
        });
        return {
          ok: Boolean(result.data && result.data.length > 0),
          name: entry.name,
          error: '',
        };
      } catch (err) {
        return {
          ok: false,
          name: entry.name,
          error: (err as Error).message || '任务创建失败',
        };
      }
    };

    setSubmitting(true);
    try {
      const results = await Promise.all(torrentEntries.map(addEntry));
      const failures = results.filter((item) => !item.ok);
      let successCount = results.length - failures.length;

      if (magnet) {
        try {
          const result = await addTorrent({
            data: {
              torrent: magnet,
              uris: toLines(values.extraUris),
              options: baseOptions,
            },
          });
          if (result.data && result.data.length > 0) {
            successCount += 1;
          } else {
            failures.push({
              ok: false,
              name: '磁力链接',
              error: '任务创建失败',
            });
          }
        } catch (err) {
          failures.push({
            ok: false,
            name: '磁力链接',
            error: (err as Error).message || '任务创建失败',
          });
        }
      }

      if (successCount === 0) {
        throw new Error(failures[0]?.error || '任务创建失败');
      }

      if (failures.length > 0) {
        message.warning(
          `已添加 ${successCount} 个任务，${failures.length} 个失败：${failures[0].name}`,
        );
      } else {
        message.success(`已添加 ${successCount} 个任务`);
      }
      void refetchPreferences({ data: null });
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
    refetchPreferences,
    tab,
    toLines,
    torrentEntries,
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
                <DirectoryInput
                  placeholder="选择文件夹…"
                  history={directoryHistory}
                />
              </Form.Item>
            </>
          ) : (
            <>
              <Field>
                <FieldLabel>种子文件</FieldLabel>
                <FilePicker>
                  <FileDown />
                  {torrentEntries.length > 0
                    ? `继续添加种子文件（已选 ${torrentEntries.length} 个）`
                    : '点击选择 .torrent 文件，可多选'}
                  <HiddenInput
                    type="file"
                    accept=".torrent"
                    multiple
                    onChange={handleFileChange}
                  />
                </FilePicker>
              </Field>
              {torrentEntries.length > 0 ? (
                <TorrentList>
                  {torrentEntries.map((entry) => (
                    <TorrentEntryCard key={entry.key}>
                      <TorrentEntryHead>
                        <TorrentEntryName title={entry.name}>
                          {entry.name}
                        </TorrentEntryName>
                        <RemoveTorrentButton
                          type="button"
                          aria-label={`移除 ${entry.name}`}
                          onClick={() => removeTorrentEntry(entry.key)}
                        >
                          <Trash2 />
                        </RemoveTorrentButton>
                      </TorrentEntryHead>
                      {entry.metadata ? (
                        <TorrentFilePanel
                          metadata={entry.metadata}
                          selected={entry.selected}
                          showName={false}
                          onChange={(selected) =>
                            updateTorrentSelection(entry.key, selected)
                          }
                        />
                      ) : null}
                    </TorrentEntryCard>
                  ))}
                </TorrentList>
              ) : null}
              <Form.Item name="magnet" label="磁力链接">
                <Input placeholder="magnet:?xt=urn:btih:…" />
              </Form.Item>
              <Form.Item name="dir" label="保存到">
                <DirectoryInput
                  placeholder="选择文件夹…"
                  history={directoryHistory}
                />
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
            {tab === 'links'
              ? '支持 HTTP / HTTPS / FTP / 磁力链接'
              : '支持多选种子文件与磁力链接'}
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
