import { act, fireEvent, renderHook } from '@testing-library/react';
import { useDownloadsKeyboard } from '../useDownloadsKeyboard';
import type { DownloadTaskView } from '../../types';

/**
 * 构造任务视图
 * @param overrides 覆盖字段
 * @returns 任务视图
 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  etaSeconds: 6,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: ['https://example.com/demo.zip'],
  isSeeding: false,
  ...overrides,
});

describe('useDownloadsKeyboard', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /**
   * 渲染键盘操作
   * @param options 覆盖参数
   * @returns 渲染结果
   */
  const renderKeyboard = (
    options: Partial<Parameters<typeof useDownloadsKeyboard>[0]> = {},
  ) => {
    const tasks = [
      createTask({ id: 'gid-1', name: 'a.zip' }),
      createTask({ id: 'gid-2', name: 'b.zip' }),
    ];
    const callbacks = {
      onSelectAll: jest.fn(),
      onSelect: jest.fn(),
      onFocus: jest.fn(),
      onToggleInspector: jest.fn(),
      onOpenAddTask: jest.fn(),
      onOpenSettings: jest.fn(),
      onRequestRemove: jest.fn(),
      onRequestRemoveFiles: jest.fn(),
      onCopyLink: jest.fn(),
      onPauseTask: jest.fn(),
      onResumeTask: jest.fn(),
      onRetryTask: jest.fn(),
    };
    const hook = renderHook(() =>
      useDownloadsKeyboard({
        tasks,
        focusedId: 'gid-1',
        ...callbacks,
        ...options,
      }),
    );
    return { ...hook, tasks, callbacks };
  };

  it('Delete 仅删除记录，Shift+Delete 删除任务与文件', () => {
    const { callbacks } = renderKeyboard();

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(callbacks.onRequestRemove).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'gid-1' }),
    );
    expect(callbacks.onRequestRemoveFiles).not.toHaveBeenCalled();

    callbacks.onRequestRemove.mockClear();
    fireEvent.keyDown(window, { key: 'Delete', shiftKey: true });
    expect(callbacks.onRequestRemoveFiles).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'gid-1' }),
    );
    expect(callbacks.onRequestRemove).not.toHaveBeenCalled();
  });

  it('输入框内与对话框打开时不触发删除', () => {
    const { callbacks } = renderKeyboard();
    const input = document.createElement('input');
    document.body.appendChild(input);

    fireEvent.keyDown(input, { key: 'Delete' });
    fireEvent.keyDown(input, { key: 'Delete', shiftKey: true });
    expect(callbacks.onRequestRemove).not.toHaveBeenCalled();
    expect(callbacks.onRequestRemoveFiles).not.toHaveBeenCalled();

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    fireEvent.keyDown(window, { key: 'Delete', shiftKey: true });
    expect(callbacks.onRequestRemoveFiles).not.toHaveBeenCalled();
  });

  it('方向键移动焦点任务', () => {
    const { callbacks } = renderKeyboard();

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(callbacks.onSelect).toHaveBeenCalledWith('gid-2');
    expect(callbacks.onFocus).toHaveBeenCalledWith('gid-2');
  });

  it('Ctrl+A 全选且不触发删除', () => {
    const { callbacks } = renderKeyboard();

    act(() => {
      fireEvent.keyDown(window, { key: 'a', ctrlKey: true });
    });

    expect(callbacks.onSelectAll).toHaveBeenCalledTimes(1);
    expect(callbacks.onRequestRemove).not.toHaveBeenCalled();
  });

  it('新任务、检查器与暂停快捷键触发真实回调', () => {
    const { callbacks } = renderKeyboard();

    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
    expect(callbacks.onOpenAddTask).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'i', ctrlKey: true });
    expect(callbacks.onToggleInspector).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'p', ctrlKey: true });
    expect(callbacks.onPauseTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'gid-1' }),
    );
  });

  it('Ctrl+C 复制链接且不触发其他任务操作', () => {
    const { callbacks } = renderKeyboard();

    fireEvent.keyDown(window, { key: 'c', ctrlKey: true });

    expect(callbacks.onCopyLink).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'gid-1' }),
    );
    expect(callbacks.onPauseTask).not.toHaveBeenCalled();
  });
});
