import type { BrowserWindow } from 'electron';
import type {
  TorrentPickedSource,
  TorrentSourceKind,
} from '../../../../torrent/types';

/** 窗口来源选择记录 */
export interface TorrentSourceSelection {
  /** 规范化来源路径 */
  path: string;
  /** 来源类型 */
  kind: TorrentSourceKind;
  /** 选中快照 */
  picked: TorrentPickedSource;
}

/** 按窗口保存的来源选择 */
const selections = new WeakMap<BrowserWindow, TorrentSourceSelection>();

/**
 * 保存窗口来源选择
 * @param window 窗口
 * @param selection 选择记录
 */
export const setTorrentSourceSelection = (
  window: BrowserWindow,
  selection: TorrentSourceSelection,
): void => {
  selections.set(window, selection);
};

/**
 * 读取窗口来源选择
 * @param window 窗口
 * @returns 选择记录或空
 */
export const getTorrentSourceSelection = (
  window: BrowserWindow,
): TorrentSourceSelection | undefined => selections.get(window);

/**
 * 清除窗口来源选择
 * @param window 窗口
 */
export const clearTorrentSourceSelection = (window: BrowserWindow): void => {
  selections.delete(window);
};
