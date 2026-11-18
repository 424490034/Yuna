import { act, renderHook } from '@testing-library/react';
import { t } from '../../../../i18n';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useMagnetMetadataSelection } from '../useMagnetMetadataSelection';

jest.mock('../../../../../../hooks/useMessage', () => ({
  useMessage: jest.fn(),
}));

/** 消息提示 mock */
const messageApi = {
  open: jest.fn(),
  success: jest.fn(),
  error: jest.fn(),
  info: jest.fn(),
  warning: jest.fn(),
  loading: jest.fn(),
  confirm: jest.fn(),
};

/** useMessage mock */
const mockedUseMessage = useMessage as jest.Mock;

/** 监控事件监听器 */
type MonitorListener = (...args: unknown[]) => void;

/** 当前注册的事件监听器 */
let listener: MonitorListener | null = null;

/** 取消订阅 mock */
const unsubscribe = jest.fn();

/**
 * 注册窗口 IPC 监听
 * @returns 监听注册函数
 */
const installIpc = () => {
  const on = jest.fn((_channel: unknown, handler: MonitorListener) => {
    listener = handler;
    return unsubscribe;
  });
  (window as unknown as { electron: { ipcRenderer: { on: jest.Mock } } }).electron =
    { ipcRenderer: { on } };
  return on;
};

/**
 * 派发一条监控事件
 * @param payload 事件负载
 */
const emit = (payload: unknown) => {
  act(() => {
    listener?.(payload);
  });
};

/**
 * 构造就绪事件
 * @param gid 任务标识
 * @returns 就绪负载
 */
const readyPayload = (gid: string) => ({ gid, name: `task-${gid}` });

beforeEach(() => {
  jest.clearAllMocks();
  listener = null;
  mockedUseMessage.mockReturnValue(messageApi);
  installIpc();
});

describe('useMagnetMetadataSelection', () => {
  it('就绪事件入队并去重，首个会话作为当前选择', () => {
    const { result } = renderHook(() => useMagnetMetadataSelection());

    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-1') });
    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-2') });
    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-1') });

    expect(result.current.pendingCount).toBe(2);
    expect(result.current.session?.gid).toBe('gid-1');
  });

  it('关闭会话后移除并切换到下一个', () => {
    const { result } = renderHook(() => useMagnetMetadataSelection());

    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-1') });
    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-2') });

    act(() => {
      result.current.dismiss('gid-1');
    });

    expect(result.current.pendingCount).toBe(1);
    expect(result.current.session?.gid).toBe('gid-2');
  });

  it('自动结束时移除会话并提示默认选择', () => {
    const { result } = renderHook(() => useMagnetMetadataSelection());

    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-1') });
    emit({
      type: 'magnet-metadata-settled',
      data: { gid: 'gid-1', newGid: 'gid-2', auto: true },
    });

    expect(result.current.pendingCount).toBe(0);
    expect(messageApi.info).toHaveBeenCalledWith(
      t('Magnet task started with the default file selection'),
    );
  });

  it('非自动结束不额外提示', () => {
    renderHook(() => useMagnetMetadataSelection());

    emit({ type: 'magnet-metadata-settled', data: { gid: 'gid-1', newGid: 'gid-2', auto: false } });

    expect(messageApi.info).not.toHaveBeenCalled();
  });

  it('超时与失败事件移除会话并给出提示', () => {
    const { result } = renderHook(() => useMagnetMetadataSelection());

    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-1') });
    emit({
      type: 'magnet-metadata-timeout',
      data: { gid: 'gid-1', name: 'task', message: 'metadata timeout' },
    });
    expect(messageApi.warning).toHaveBeenCalledWith('metadata timeout');
    expect(result.current.pendingCount).toBe(0);

    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-2') });
    emit({
      type: 'magnet-metadata-failed',
      data: { gid: 'gid-2', name: 'task', message: 'metadata failed' },
    });
    expect(messageApi.error).toHaveBeenCalledWith('metadata failed');
    expect(result.current.pendingCount).toBe(0);
  });

  it('没有待选择会话时提示去重冲突', () => {
    renderHook(() => useMagnetMetadataSelection());

    emit({
      type: 'bt-duplicate-conflict',
      data: { reason: 'active-info-hash', infoHash: 'hash', targetDir: '/downloads' },
    });

    expect(messageApi.warning).toHaveBeenCalledWith(
      t('Task conflict: {0}', {
        '0': t('A task for the same torrent is already downloading'),
      }),
    );
  });

  it.each([
    [
      'selection-mismatch',
      'The same torrent exists but with a different file selection',
    ],
    [
      'existing-files',
      'A file with the same name already exists in the target directory',
    ],
  ])('冲突原因 %s 映射为可读文案', (reason, reasonText) => {
    renderHook(() => useMagnetMetadataSelection());

    emit({
      type: 'bt-duplicate-conflict',
      data: { reason, infoHash: 'hash', targetDir: '/downloads' },
    });

    expect(messageApi.warning).toHaveBeenCalledWith(
      t('Task conflict: {0}', { '0': t(reasonText) }),
    );
  });

  it('未知冲突原因回退原始值', () => {
    renderHook(() => useMagnetMetadataSelection());

    emit({
      type: 'bt-duplicate-conflict',
      data: { reason: 'unexpected-reason', infoHash: 'hash', targetDir: '/downloads' },
    });

    expect(messageApi.warning).toHaveBeenCalledWith(
      t('Task conflict: {0}', { '0': 'unexpected-reason' }),
    );
  });

  it('提示实例变化时重新订阅事件', () => {
    const on = installIpc();
    const nextMessage = { ...messageApi, warning: jest.fn() };
    const { rerender } = renderHook(() => useMagnetMetadataSelection());
    expect(on).toHaveBeenCalledTimes(1);

    mockedUseMessage.mockReturnValue(nextMessage);
    rerender();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(on).toHaveBeenCalledTimes(2);

    emit({
      type: 'bt-duplicate-conflict',
      data: { reason: 'existing-files', infoHash: 'hash', targetDir: '/downloads' },
    });

    expect(nextMessage.warning).toHaveBeenCalledWith(
      t('Task conflict: {0}', {
        '0': t('A file with the same name already exists in the target directory'),
      }),
    );
  });

  it('存在待选择会话时不提示去重冲突', () => {
    renderHook(() => useMagnetMetadataSelection());

    emit({ type: 'magnet-metadata-ready', data: readyPayload('gid-1') });
    messageApi.warning.mockClear();
    emit({
      type: 'bt-duplicate-conflict',
      data: { reason: 'selection-mismatch', infoHash: 'hash', targetDir: '/downloads' },
    });

    expect(messageApi.warning).not.toHaveBeenCalled();
  });

  it('未知或空事件被忽略', () => {
    const { result } = renderHook(() => useMagnetMetadataSelection());

    emit(undefined);
    emit({ type: 'task-updated', data: [] });

    expect(result.current.pendingCount).toBe(0);
    expect(messageApi.warning).not.toHaveBeenCalled();
  });

  it('卸载时取消事件订阅', () => {
    const { unmount } = renderHook(() => useMagnetMetadataSelection());

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
