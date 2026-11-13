import { useCallback, useState } from 'react';
import type { FormInstance } from 'antd';
import { useAddTorrentTask } from '../../../../../apis/aria2/task';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AddTaskFormValues, TorrentEntry } from '../types';
import { toLines } from '../utils';

/** 种子提交参数 */
export interface UseTorrentSubmitParams {
  /** 表单实例 */
  form: FormInstance<AddTaskFormValues>;
  /** 种子条目 */
  entries: TorrentEntry[];
  /** 队列中已有的 InfoHash */
  activeHashes: Set<string>;
  /** 提交成功后的回调 */
  onSubmitted: () => void;
}

/** 种子提交结果 */
export interface UseTorrentSubmitResult {
  /** 是否正在提交 */
  submitting: boolean;
  /** 提交种子任务 */
  submitTorrent: () => Promise<boolean>;
}

/** 单个种子添加结果 */
interface TorrentAddResult {
  /** 是否成功 */
  ok: boolean;
  /** 名称 */
  name: string;
  /** 失败原因 */
  error: string;
}

/**
 * 种子与磁力链接提交
 * @param params 提交参数
 * @returns 提交状态与操作
 */
export const useTorrentSubmit = ({
  form,
  entries,
  activeHashes,
  onSubmitted,
}: UseTorrentSubmitParams): UseTorrentSubmitResult => {
  const message = useMessage();
  const [submitting, setSubmitting] = useState(false);
  const [, addTorrent] = useAddTorrentTask({ torrent: '' });

  /** 提交种子任务 */
  const submitTorrent = useCallback(async (): Promise<boolean> => {
    const values = form.getFieldsValue(true);
    const magnet = values.magnet?.trim() ?? '';
    if (entries.length === 0 && !magnet) {
      message.error('请选择种子文件或输入磁力链接');
      return false;
    }
    const emptySelection = entries.find(
      (entry) => entry.metadata && entry.selected.length === 0,
    );
    if (emptySelection) {
      message.error(`请为 ${emptySelection.name} 至少选择一个文件`);
      return false;
    }

    // 批量添加前去重，包含队列中已有任务与本批次重复种子
    const seenHashes = new Set<string>();
    const duplicate = entries.find((entry) => {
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
      return false;
    }

    const baseOptions: Record<string, string> = {};
    if (values.dir) {
      baseOptions.dir = values.dir;
    }
    if (values.maxDownloadLimit) {
      baseOptions['max-download-limit'] = String(values.maxDownloadLimit);
    }
    if (values.maxUploadLimit) {
      baseOptions['max-upload-limit'] = String(values.maxUploadLimit);
    }
    if (values.seedRatio !== undefined && values.seedRatio !== null) {
      baseOptions['seed-ratio'] = String(values.seedRatio);
    }

    /** 添加单个种子并返回结果 */
    const addEntry = async (entry: TorrentEntry): Promise<TorrentAddResult> => {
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
          data: { torrent: entry.base64, options },
        });
        return {
          ok: Boolean(result.data && result.data.length > 0),
          name: entry.name,
          error: '',
        };
      } catch (error) {
        return {
          ok: false,
          name: entry.name,
          error: (error as Error).message || '任务创建失败',
        };
      }
    };

    setSubmitting(true);
    try {
      const results = await Promise.all(entries.map(addEntry));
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
        } catch (error) {
          failures.push({
            ok: false,
            name: '磁力链接',
            error: (error as Error).message || '任务创建失败',
          });
        }
      }

      if (successCount === 0) {
        message.error(failures[0]?.error || '任务创建失败');
        return false;
      }
      if (failures.length > 0) {
        message.warning(
          `已添加 ${successCount} 个任务，${failures.length} 个失败：${failures[0].name}`,
        );
      } else {
        message.success(`已添加 ${successCount} 个任务`);
      }
      onSubmitted();
      return true;
    } finally {
      setSubmitting(false);
    }
  }, [activeHashes, addTorrent, entries, form, message, onSubmitted]);

  return { submitting, submitTorrent };
};
