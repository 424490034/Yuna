/**
 * explorerSortPrefs 单测 — 排序模式持久化与订阅：
 * 合法值读写、非法值回落默认、多实例订阅同步。
 */

import { renderHook, act } from '@testing-library/react';
import { readLocal, writeLocal } from '../../utils/localStore';
import {
  EXPLORER_SORT_ORDER_LS_KEY,
  normalizeExplorerSortOrder,
  readExplorerSortOrder,
  writeExplorerSortOrder,
  useExplorerSortPrefs,
} from '../explorerSortPrefs';

jest.mock('../../utils/localStore', () => ({
  readLocal: jest.fn(),
  writeLocal: jest.fn(),
}));

const readLocalMock = readLocal as jest.Mock;
const writeLocalMock = writeLocal as jest.Mock;

describe('normalizeExplorerSortOrder', () => {
  it('五种合法模式原样返回', () => {
    expect(normalizeExplorerSortOrder('default')).toBe('default');
    expect(normalizeExplorerSortOrder('mixed')).toBe('mixed');
    expect(normalizeExplorerSortOrder('filesFirst')).toBe('filesFirst');
    expect(normalizeExplorerSortOrder('type')).toBe('type');
    expect(normalizeExplorerSortOrder('modified')).toBe('modified');
  });

  it('缺失或非法值回落 default', () => {
    expect(normalizeExplorerSortOrder(undefined)).toBe('default');
    expect(normalizeExplorerSortOrder(null)).toBe('default');
    expect(normalizeExplorerSortOrder('')).toBe('default');
    expect(normalizeExplorerSortOrder('nonsense')).toBe('default');
  });
});

describe('readExplorerSortOrder / writeExplorerSortOrder', () => {
  it('读取持久化合法值', () => {
    readLocalMock.mockReturnValue('type');
    expect(readExplorerSortOrder()).toBe('type');
    expect(readLocalMock).toHaveBeenCalledWith(EXPLORER_SORT_ORDER_LS_KEY);
  });

  it('读取非法值回落默认', () => {
    readLocalMock.mockReturnValue('nonsense');
    expect(readExplorerSortOrder()).toBe('default');
  });

  it('写入指定持久化键', () => {
    writeExplorerSortOrder('filesFirst');
    expect(writeLocalMock).toHaveBeenCalledWith(EXPLORER_SORT_ORDER_LS_KEY, 'filesFirst');
  });
});

describe('useExplorerSortPrefs', () => {
  it('默认返回 default 且 setter 写入持久化', () => {
    const { result } = renderHook(() => useExplorerSortPrefs());
    expect(result.current.sortOrder).toBe('default');
    act(() => {
      result.current.setSortOrder('type');
    });
    expect(result.current.sortOrder).toBe('type');
    expect(writeLocalMock).toHaveBeenLastCalledWith(EXPLORER_SORT_ORDER_LS_KEY, 'type');
  });

  it('重复设置同值不写持久化', () => {
    const { result } = renderHook(() => useExplorerSortPrefs());
    writeLocalMock.mockClear();
    act(() => {
      result.current.setSortOrder(result.current.sortOrder);
    });
    expect(writeLocalMock).not.toHaveBeenCalled();
  });

  it('多实例共享状态：一处切换另一处同步', () => {
    const a = renderHook(() => useExplorerSortPrefs());
    const b = renderHook(() => useExplorerSortPrefs());
    act(() => {
      a.result.current.setSortOrder('modified');
    });
    expect(b.result.current.sortOrder).toBe('modified');
  });
});
