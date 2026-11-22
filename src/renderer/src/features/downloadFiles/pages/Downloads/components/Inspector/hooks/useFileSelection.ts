import { t } from '../../../../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FileInfo } from '../../../../../../../apis/aria2/query';
import { useChangeTaskOptions } from '../../../../../../../apis/aria2/query';
import { useMessage } from '../../../../../../../hooks/useMessage';
import type { DownloadFileFilter } from '../utils/files';
import {
  filterFilesByType,
  formatFileSelection,
  getSelectedFileSize,
} from '../utils/files';

/** 文件选择参数 */
export interface UseFileSelectionParams {
  /** 任务标识 */
  gid: string;
  /** 文件列表 */
  files: FileInfo[];
  /** 是否只读 */
  readOnly: boolean;
}

/** 文件选择结果 */
export interface UseFileSelectionResult {
  /** 已选文件索引 */
  selected: number[];
  /** 是否有未保存修改 */
  dirty: boolean;
  /** 是否保存中 */
  saving: boolean;
  /** 类型筛选值 */
  filter: DownloadFileFilter;
  /** 设置类型筛选值 */
  setFilter: (filter: DownloadFileFilter) => void;
  /** 当前筛选文件 */
  visibleFiles: FileInfo[];
  /** 当前筛选文件索引 */
  visibleIndices: number[];
  /** 是否全部可见文件已选中 */
  allVisibleSelected: boolean;
  /** 全部文件大小 */
  totalSize: number;
  /** 当前筛选文件大小 */
  visibleSize: number;
  /** 已选文件集合 */
  selectedSet: ReadonlySet<number>;
  /** 已选数量 */
  selectedCount: number;
  /** 跳过数量 */
  skippedCount: number;
  /** 切换单个文件 */
  toggleFile: (index: number) => void;
  /** 全选或取消全选当前筛选文件 */
  toggleAllVisible: () => void;
  /** 反选当前筛选文件 */
  invertVisible: () => void;
  /** 恢复服务端选择 */
  resetSelection: () => void;
  /** 保存文件选择 */
  handleSave: () => Promise<void>;
}

/**
 * 管理检查器文件选择
 * 处理轮询刷新基线、筛选、全选、反选与保存
 * @param params 文件选择参数
 * @returns 文件选择状态与操作
 */
export const useFileSelection = ({
  gid,
  files,
  readOnly,
}: UseFileSelectionParams): UseFileSelectionResult => {
  const [selected, setSelected] = useState<number[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<DownloadFileFilter>('all');
  const message = useMessage();
  const [, changeOptions] = useChangeTaskOptions({ gid, options: {} }, true);

  // 文件选择签名，避免轮询刷新时覆盖用户勾选
  const selectionSignature = useMemo(
    () => files.map((file) => `${file.index}:${file.selected}`).join('|'),
    [files],
  );

  // 保存最新文件列表引用
  const filesRef = useRef(files);
  filesRef.current = files;

  // 记录服务端选择基线
  const basisRef = useRef<number[]>([]);

  // 文件选择变化时重置基线
  useEffect(() => {
    const basis = filesRef.current
      .filter((file) => file.selected === 'true')
      .map((file) => Number(file.index));
    basisRef.current = basis;
    setSelected(basis);
    setDirty(false);
  }, [selectionSignature]);

  // 当前筛选后的文件
  const visibleFiles = useMemo(
    () => filterFilesByType(files, filter),
    [files, filter],
  );

  // 当前筛选文件索引
  const visibleIndices = useMemo(
    () => visibleFiles.map((file) => Number(file.index)),
    [visibleFiles],
  );

  // 已选索引集合，避免大文件列表反复线性查找
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  // 是否全部可见文件已选中
  const allVisibleSelected = useMemo(
    () =>
      visibleIndices.length > 0 &&
      visibleIndices.every((index) => selectedSet.has(index)),
    [selectedSet, visibleIndices],
  );

  // 切换单个文件
  const toggleFile = useCallback(
    (index: number) => {
      if (readOnly) {
        return;
      }
      setSelected((prev) =>
        prev.includes(index)
          ? prev.filter((item) => item !== index)
          : [...prev, index],
      );
      setDirty(true);
    },
    [readOnly],
  );

  // 全选或取消全选当前筛选文件
  const toggleAllVisible = useCallback(() => {
    if (readOnly) {
      return;
    }
    setSelected((prev) => {
      const visible = new Set(visibleIndices);
      if (allVisibleSelected) {
        return prev.filter((index) => !visible.has(index));
      }
      return [...new Set([...prev, ...visibleIndices])];
    });
    setDirty(true);
  }, [allVisibleSelected, readOnly, visibleIndices]);

  // 反选当前筛选文件
  const invertVisible = useCallback(() => {
    if (readOnly) {
      return;
    }
    setSelected((prev) => {
      const visible = new Set(visibleIndices);
      const previousSet = new Set(prev);
      const kept = prev.filter((index) => !visible.has(index));
      const added = visibleIndices.filter((index) => !previousSet.has(index));
      return [...kept, ...added];
    });
    setDirty(true);
  }, [readOnly, visibleIndices]);

  // 恢复服务端选择
  const resetSelection = useCallback(() => {
    setSelected(basisRef.current);
    setDirty(false);
  }, []);

  // 保存文件选择
  const handleSave = useCallback(async () => {
    if (selected.length === 0) {
      message.error(t("Select at least one file"));
      return;
    }
    setSaving(true);
    try {
      await changeOptions({
        data: {
          gid,
          options: { 'select-file': formatFileSelection(selected) },
        },
      });
      basisRef.current = [...selected];
      setDirty(false);
      message.success(t("File selection saved"));
    } catch (err) {
      message.error((err as Error).message || t("Failed to save file selection"));
    } finally {
      setSaving(false);
    }
  }, [changeOptions, gid, message, selected]);

  // 全部文件大小
  const totalSize = useMemo(
    () => files.reduce((sum, file) => sum + Number(file.length ?? 0), 0),
    [files],
  );

  // 当前筛选文件大小
  const visibleSize = useMemo(
    () => getSelectedFileSize(visibleFiles),
    [visibleFiles],
  );

  return {
    selected,
    dirty,
    saving,
    filter,
    setFilter,
    visibleFiles,
    visibleIndices,
    allVisibleSelected,
    totalSize,
    visibleSize,
    selectedSet,
    selectedCount: selected.length,
    skippedCount: Math.max(0, files.length - selected.length),
    toggleFile,
    toggleAllVisible,
    invertVisible,
    resetSelection,
    handleSave,
  };
};
