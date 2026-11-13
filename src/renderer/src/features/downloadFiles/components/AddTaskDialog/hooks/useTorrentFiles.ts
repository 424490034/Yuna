import { useCallback, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useParseTorrent } from '../../../../../apis/aria2/downloader';
import { useMessage } from '../../../../../hooks/useMessage';
import type { TorrentEntry } from '../types';

/** 种子文件状态与操作 */
export interface UseTorrentFilesResult {
  /** 种子条目 */
  entries: TorrentEntry[];
  /** 解析并添加文件 */
  addFiles: (files: File[]) => Promise<void>;
  /** 文件选择回调 */
  handleFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** 更新选中文件 */
  updateSelection: (key: string, selected: number[]) => void;
  /** 移除条目 */
  removeEntry: (key: string) => void;
  /** 清空条目 */
  reset: () => void;
}

/**
 * 读取文件为 Base64
 * @param file 文件
 * @returns Base64 文本
 */
const readFileBase64 = (file: File): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.replace(/^data:[^;]+;base64,/, ''));
    };
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });

/**
 * 种子文件管理
 * @param onFilesAdded 首次添加文件后的回调
 * @returns 种子文件状态与操作
 */
export const useTorrentFiles = (
  onFilesAdded: () => void,
): UseTorrentFilesResult => {
  const message = useMessage();
  const [entries, setEntries] = useState<TorrentEntry[]>([]);
  const [, parseTorrent] = useParseTorrent();

  /** 构建单个种子条目 */
  const buildEntry = useCallback(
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
      } catch (error) {
        message.error(
          `${file.name}：${(error as Error).message || '解析失败'}`,
        );
        return null;
      }
    },
    [message, parseTorrent],
  );

  /** 解析并追加文件 */
  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) {
        return;
      }
      onFilesAdded();
      const parsed = await Promise.all(files.map(buildEntry));
      const valid = parsed.filter(
        (entry): entry is TorrentEntry => entry !== null,
      );
      if (valid.length > 0) {
        setEntries((previous) => [...previous, ...valid]);
      }
    },
    [buildEntry, onFilesAdded],
  );

  /** 文件选择 */
  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []).filter((file) =>
        file.name.toLowerCase().endsWith('.torrent'),
      );
      event.target.value = '';
      if (files.length === 0) {
        message.error('请选择 .torrent 文件');
        return;
      }
      void addFiles(files);
    },
    [addFiles, message],
  );

  /** 更新选中文件 */
  const updateSelection = useCallback((key: string, selected: number[]) => {
    setEntries((previous) =>
      previous.map((entry) =>
        entry.key === key ? { ...entry, selected } : entry,
      ),
    );
  }, []);

  /** 移除条目 */
  const removeEntry = useCallback((key: string) => {
    setEntries((previous) => previous.filter((entry) => entry.key !== key));
  }, []);

  /** 清空条目 */
  const reset = useCallback(() => {
    setEntries([]);
  }, []);

  return {
    entries,
    addFiles,
    handleFileChange,
    updateSelection,
    removeEntry,
    reset,
  };
};
