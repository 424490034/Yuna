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

  it('任务通知总开关关闭时不投递完成与失败', () => {
    const { deps, notify } = makeDeps({
      getPreferences: () => ({
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        taskNotification: false,
      }),
    });
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord());
    bridge.handle(
      makeRecord({
        id: 2,
        category: 'task-error',
        sourceKey: 'task:g1:task-error',
      }),
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it('系统失败开关关闭时不投递失败通知', () => {
    const { deps, notify } = makeDeps({
      getPreferences: () => ({
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        notifyOnError: false,
      }),
    });
    createAria2SystemNotificationBridge(deps).handle(
      makeRecord({
        category: 'task-error',
        severity: 'error',
        sourceKey: 'task:g1:task-error',
      }),
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it('插件属于静默分类，任务接收默认可投递', () => {
    const { deps, notify } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(
      makeRecord({
        id: 2,
        category: 'plugin',
        sourceKey: null,
        gid: '',
      }),
    );
    expect(notify).not.toHaveBeenCalled();

    bridge.handle(
      makeRecord({
        id: 3,
        category: 'task-add',
        sourceKey: 'task:g1:task-add',
        title: '已接收下载：demo.bin',
      }),
    );
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('批量通知合并为一条系统弹窗', () => {
    const { deps, notify, navigateToDownloads } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handleBatch([
      makeRecord({
        id: 2,
        category: 'task-add',
        sourceKey: 'task:g1:task-add',
        title: '已接收下载：a.bin',
      }),
      makeRecord({
        id: 3,
        category: 'task-add',
        sourceKey: 'task:g2:task-add',
        gid: 'g2',
        title: '已接收下载：b.bin',
      }),
    ]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '接收 2 个下载任务',
        body: expect.stringContaining('a.bin'),
      }),
    );
    notify.mock.calls[0][0].onClick();
    expect(navigateToDownloads).toHaveBeenCalledTimes(1);
  });

  it('批量中已关闭分类被过滤，仅投递启用环节', () => {
    const { deps, notify } = makeDeps({
      getPreferences: () => ({
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        notifyOnStart: false,
      }),
    });
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handleBatch([
      makeRecord({
        id: 2,
        category: 'task-add',
        sourceKey: 'task:g1:task-add',
        title: '已接收下载：a.bin',
      }),
      makeRecord({
        id: 3,
        category: 'task-start',
        sourceKey: 'task:g1:task-start',
        title: '开始下载：a.bin',
      }),
    ]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: '已接收下载：a.bin' }),
    );
  });

  it('无 sourceKey 时按主键去重', () => {
    const { deps, notify } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord({ sourceKey: null, id: 7 }));
    bridge.handle(makeRecord({ sourceKey: null, id: 7, title: '重复记录' }));
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('通知展示抛错时记录告警且不向外抛出', () => {
    const { deps, warn } = makeDeps({
      notify: jest.fn(() => {
        throw new Error('toast failed');
      }),
    });
    expect(() =>
      createAria2SystemNotificationBridge(deps).handle(makeRecord()),
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      '[Aria2-Notice] 系统通知展示失败',
      expect.any(Error),
    );
  });

  it('通知展示失败后允许同一通知再次投递', () => {
    const notify = jest
      .fn<void, [Aria2SystemNotificationPayload]>()
      .mockImplementationOnce(() => {
        throw new Error('toast failed');
      })
      .mockImplementationOnce(() => undefined);
    const { deps, warn } = makeDeps({ notify });
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord());
    bridge.handle(makeRecord());
    bridge.handle(makeRecord());
    expect(notify).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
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

  it('完成通知对应的任务被移除时回退下载页', () => {
    const {
      deps,
      notify,
      showMainWindow,
      navigateToTask,
      navigateToDownloads,
      revealTaskInFolder,
    } = makeDeps({ getTask: () => makeTask({ status: 'removed' }) });
    createAria2SystemNotificationBridge(deps).handle(makeRecord());
    notify.mock.calls[0][0].onClick();
    expect(revealTaskInFolder).not.toHaveBeenCalled();
    expect(showMainWindow).toHaveBeenCalledTimes(1);
    expect(navigateToTask).not.toHaveBeenCalled();
    expect(navigateToDownloads).toHaveBeenCalledTimes(1);
  });

  it('失败通知点击定位仍存在的任务', () => {
    const { deps, notify, showMainWindow, navigateToTask } = makeDeps();
    createAria2SystemNotificationBridge(deps).handle(
      makeRecord({
        category: 'task-error',
        severity: 'error',
        sourceKey: 'task:g1:task-error',
      }),
    );
    notify.mock.calls[0][0].onClick();
    expect(showMainWindow).toHaveBeenCalledTimes(1);
    expect(navigateToTask).toHaveBeenCalledWith('g1');
  });

  it('dispose 后点击通知不再触发导航', async () => {
    const { deps, notify, showMainWindow, navigateToTask } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord());
    const onClick = notify.mock.calls[0][0].onClick;
    bridge.dispose();
    onClick();
    await Promise.resolve();
    expect(showMainWindow).not.toHaveBeenCalled();
    expect(navigateToTask).not.toHaveBeenCalled();
  });

  it('dispose 后不再投递', () => {
    const { deps, notify } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.dispose();
    bridge.handle(makeRecord());
    expect(notify).not.toHaveBeenCalled();
  });

  it('点击定位回归：sourceKey 去重后点击仍定位原任务', () => {
    const { deps, notify, showMainWindow, navigateToTask } = makeDeps();
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(
      makeRecord({
        category: 'task-error',
        sourceKey: 'task:g1:task-error',
      }),
    );
    bridge.handle(
      makeRecord({
        id: 2,
        category: 'task-error',
        sourceKey: 'task:g1:task-error',
      }),
    );
    expect(notify).toHaveBeenCalledTimes(1);
    notify.mock.calls[0][0].onClick();
    expect(showMainWindow).toHaveBeenCalledTimes(1);
    expect(navigateToTask).toHaveBeenCalledWith('g1');
  });

  it('静默时段内跳过系统弹窗并记录原因，离开后仍可投递', () => {
    let now = new Date(2026, 0, 1, 23, 30).getTime();
    const recordDelivery = jest.fn();
    const { deps, notify } = makeDeps({
      getQuietHours: () => ({ enabled: true, start: '23:00', end: '07:00' }),
      now: () => now,
      recordDelivery,
    });
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord());
    expect(notify).not.toHaveBeenCalled();
    expect(recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'suppressed',
        reasonCode: 'quiet-hours',
      }),
    );

    now = new Date(2026, 0, 2, 9, 0).getTime();
    bridge.handle(makeRecord());
    expect(notify).toHaveBeenCalledTimes(1);
    expect(recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'delivered' }),
    );
  });

  it('通知窗返回失败时记录降级原因且允许后续重投', () => {
    const notify = jest
      .fn<boolean | void, [Aria2SystemNotificationPayload]>()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(undefined);
    const recordDelivery = jest.fn();
    const { deps } = makeDeps({ notify, recordDelivery });
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord());
    bridge.handle(makeRecord());
    expect(notify).toHaveBeenCalledTimes(2);
    expect(recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'failed',
        reasonCode: 'show-failed',
        reason: '通知窗展示失败，已降级为站内通知',
      }),
    );
    expect(recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'delivered' }),
    );
  });

  it('展示失败记录脱敏原因，后续同一通知可重投成功', () => {
    const notify = jest
      .fn<void, [Aria2SystemNotificationPayload]>()
      .mockImplementationOnce(() => {
        throw new Error('加载失败 https://example.com/a token=abc');
      })
      .mockImplementationOnce(() => undefined);
    const recordDelivery = jest.fn();
    const { deps } = makeDeps({ notify, recordDelivery });
    const bridge = createAria2SystemNotificationBridge(deps);
    bridge.handle(makeRecord());
    bridge.handle(makeRecord());
    expect(recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'failed',
        reasonCode: 'show-failed',
        reason: expect.not.stringContaining('example.com'),
      }),
    );
    expect(recordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'delivered' }),
    );
  });
});
