import type {
  Aria2NotificationRecord,
  Aria2TaskStatus,
} from '../../types/monitor';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../aria2NotificationPolicy';
import {
  createAria2SystemNotificationBridge,
  type Aria2NotificationTaskView,
  type Aria2SystemNotificationBridgeDeps,
  type Aria2SystemNotificationPayload,
} from '../aria2SystemNotificationBridge';

/** 构造通知记录 */
const makeRecord = (
  overrides: Partial<Aria2NotificationRecord> = {},
): Aria2NotificationRecord => ({
  id: 1,
  sourceKey: 'task:g1:task-complete',
  category: 'task-complete',
  severity: 'info',
  title: '下载完成：demo.bin',
  body: '',
  gid: 'g1',
  isRead: false,
  createTime: 1000,
  ...overrides,
});

/** 构造任务视图 */
const makeTask = (
  overrides: Partial<Aria2NotificationTaskView> = {},
): Aria2NotificationTaskView => ({
  status: 'complete' as Aria2TaskStatus,
  filePath: 'D:/demo/demo.bin',
  dir: 'D:/demo',
  ...overrides,
});

/** 构造依赖桩 */
const makeDeps = (overrides: Partial<Aria2SystemNotificationBridgeDeps> = {}) => {
  const notify = jest.fn<void, [Aria2SystemNotificationPayload]>();
  const showMainWindow = jest.fn();
  const navigateToTask = jest.fn();
  const navigateToDownloads = jest.fn();
  const revealTaskInFolder = jest.fn(async () => {});
  const warn = jest.fn();
  const deps: Aria2SystemNotificationBridgeDeps = {
    getPreferences: () => DEFAULT_NOTIFICATION_PREFERENCES,
    getTask: () => makeTask(),
    showMainWindow,
    navigateToTask,
    navigateToDownloads,
    revealTaskInFolder,
    notify,
    warn,
    ...overrides,
  };
  return {
    deps,
    notify: deps.notify as jest.Mock<void, [Aria2SystemNotificationPayload]>,
    showMainWindow: deps.showMainWindow as jest.Mock,
    navigateToTask: deps.navigateToTask as jest.Mock,
    navigateToDownloads: deps.navigateToDownloads as jest.Mock,
    revealTaskInFolder: deps.revealTaskInFolder as jest.Mock,
    warn: deps.warn as jest.Mock,
  };
};

describe('createAria2SystemNotificationBridge', () => {
  it('按通知记录投递一次系统通知', () => {
    const { deps, notify } = makeDeps();
    createAria2SystemNotificationBridge(deps).handle(makeRecord());
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: '下载完成：demo.bin' }),
    );
  });

  it('重复投递同一 sourceKey 不重复弹窗', () => {
    const { deps, notify } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord());
    bridge.handle(makeRecord({ id: 2 }));
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('系统完成开关关闭时不投递', () => {
    const { deps, notify } = makeDeps({
      getPreferences: () => ({
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        notifyOnComplete: false,
      }),
    });
    createAria2SystemNotificationBridge(deps).handle(makeRecord());
    expect(notify).not.toHaveBeenCalled();
  });

  it('完成通知点击优先定位任务文件', async () => {
    const { deps, notify, revealTaskInFolder, showMainWindow, navigateToTask } =
      makeDeps();
    createAria2SystemNotificationBridge(deps).handle(makeRecord());
    const onClick = notify.mock.calls[0][0].onClick;
    onClick();
    await Promise.resolve();
    expect(revealTaskInFolder).toHaveBeenCalledTimes(1);
    expect(showMainWindow).not.toHaveBeenCalled();
    expect(navigateToTask).not.toHaveBeenCalled();
  });

  it('定位文件失败后回退主窗口并定位任务', async () => {
    const { deps, notify, revealTaskInFolder, showMainWindow, navigateToTask } =
      makeDeps({
        revealTaskInFolder: jest.fn(async () => {
          throw new Error('file missing');
        }),
      });
    createAria2SystemNotificationBridge(deps).handle(makeRecord());
    const onClick = notify.mock.calls[0][0].onClick;
    onClick();
    await Promise.resolve();
    await Promise.resolve();
    expect(revealTaskInFolder).toHaveBeenCalledTimes(1);
    expect(showMainWindow).toHaveBeenCalledTimes(1);
    expect(navigateToTask).toHaveBeenCalledWith('g1');
  });

  it('任务已移除时回退下载页', async () => {
    let task: Aria2NotificationTaskView | null = makeTask();
    const {
      deps,
      notify,
      showMainWindow,
      navigateToTask,
      navigateToDownloads,
    } = makeDeps({ getTask: () => task });
    createAria2SystemNotificationBridge(deps).handle(
      makeRecord({ category: 'task-error', sourceKey: 'task:g1:task-error' }),
    );
    task = null;
    const onClick = notify.mock.calls[0][0].onClick;
    onClick();
    await Promise.resolve();
    expect(showMainWindow).toHaveBeenCalledTimes(1);
    expect(navigateToTask).not.toHaveBeenCalled();
    expect(navigateToDownloads).toHaveBeenCalledTimes(1);
  });

  it('dispose 后不再投递', () => {
    const { deps, notify } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.dispose();
    bridge.handle(makeRecord());
    expect(notify).not.toHaveBeenCalled();
  });
});
