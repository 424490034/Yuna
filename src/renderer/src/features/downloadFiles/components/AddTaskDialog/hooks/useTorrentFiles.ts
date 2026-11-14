import { t } from '../../../i18n';
import { useCallback, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useParseTorrent } from '../../../../../apis/aria2/downloader';
import { useMessage } from '../../../../../hooks/useMessage';
import type { TorrentEntry, TorrentPrefillPayload } from '../types';

/** 种子文件状态与操作 */
export interface UseTorrentFilesResult {
  /** 种子条目 */
  entries: TorrentEntry[];
  /** 解析并添加文件 */
  addFiles: (files: File[]) => Promise<void>;
  /** 添加外部传入的种子预填 */
  addTorrentPayloads: (payloads: TorrentPrefillPayload[]) => Promise<void>;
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
    reader.onerror = () => reject(new Error(t("Failed to read file")));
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

  /** 由预填负载构建单个种子条目 */
  const buildEntryFromPayload = useCallback(
    async (payload: TorrentPrefillPayload): Promise<TorrentEntry | null> => {
      try {
        const parsed = await parseTorrent({
          data: { torrent: payload.base64 },
        });
        if (!parsed.data) {
          throw new Error(t("Failed to parse torrent metadata"));
        }
        return {
          key: crypto.randomUUID(),
          name: payload.name,
          base64: payload.base64,
          metadata: parsed.data,
          selected: parsed.data.files.map((item) => item.index),
        };
      } catch (error) {
        message.error(
          t("{0}: {1}", { "0": payload.name, "1": (error as Error).message || t("Parse failed") }),
        );
        return null;
      }
    },
    [message, parseTorrent],
  );

  /** 构建单个本地种子条目 */
  const buildEntry = useCallback(
    async (file: File): Promise<TorrentEntry | null> => {
      try {
        const base64 = await readFileBase64(file);
        return await buildEntryFromPayload({ name: file.name, base64 });
      } catch (error) {
        message.error(t("{0}: {1}", { "0": file.name, "1": (error as Error).message || t("Read failed") }));
        return null;
      }
    },
    [buildEntryFromPayload, message],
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

  /** 解析并追加外部传入的种子预填，保持输入顺序 */
  const addTorrentPayloads = useCallback(
    async (payloads: TorrentPrefillPayload[]) => {
      if (payloads.length === 0) {
        return;
      }
      onFilesAdded();
      const parsed = await Promise.all(payloads.map(buildEntryFromPayload));
      const valid = parsed.filter(
        (entry): entry is TorrentEntry => entry !== null,
      );
      if (valid.length > 0) {
        setEntries((previous) => [...previous, ...valid]);
      }
    },
    [buildEntryFromPayload, onFilesAdded],
  );

  /** 文件选择 */
  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []).filter((file) =>
        file.name.toLowerCase().endsWith('.torrent'),
      );
      event.target.value = '';
      if (files.length === 0) {
        message.error(t("Select a .torrent file"));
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
    addTorrentPayloads,
    handleFileChange,
    updateSelection,
    removeEntry,
    reset,
  };
};
