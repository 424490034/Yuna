/**
 * 视图服务覆盖测试：覆盖官方服务标识注入、视图描述注册表、宿主委托与显隐事件语义。
 * 官方事件模块以 mock 边界隔离（与同目录保存桥测试同范式），只测本仓编排逻辑。
 */

import {
  createExtViewsServiceOverride,
  getIdeViewsService,
  installIdeViewHostHandlersForTest,
  registerIdeViewDescriptor,
  resetExtViewsServiceForTest,
  unregisterIdeViewDescriptor,
  type IdeViewInstance,
  type IdeViewVisibilityEvent,
} from '../../../../../../agent-chat/src/extensions/extViewsServiceOverride';
import { IDE_VIEW_ID_OUTPUT, notifyIdeViewVisibility } from '../../../../../../agent-chat/src/utils/ideViewHostBridge';

/** 与实现同口径的官方服务标识串（createDecorator('viewsService')） */
const VIEWS_SERVICE_OVERRIDE_KEY = 'viewsService';

/** 事件工具 mock：轻量 Emitter（jest.mock 工厂被提升，禁止引用外部变量） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/event', () => {
  class MockEmitter {
    listeners: Array<(event: unknown) => void> = [];

    event = (listener: (event: unknown) => void) => {
      this.listeners.push(listener);
      return {
        dispose: () => {
          this.listeners = this.listeners.filter((item) => item !== listener);
        },
      };
    };

    fire(event: unknown) {
      this.listeners.forEach((listener) => listener(event));
    }

    dispose() {
      this.listeners = [];
    }
  }

  return { Emitter: MockEmitter, Event: { None: { dispose: () => undefined } } };
});

/** 建服务并返回实例（单例在 beforeEach 中已复位） */
function createService() {
  createExtViewsServiceOverride();
  const service = getIdeViewsService();
  if (!service) {
    throw new Error('视图服务未装配');
  }
  return service;
}

/** 订阅显隐事件并返回事件收集数组 */
function collectVisibility(service: ReturnType<typeof createService>): IdeViewVisibilityEvent[] {
  const events: IdeViewVisibilityEvent[] = [];
  service.onDidChangeViewVisibility((event) => {
    events.push(event as IdeViewVisibilityEvent);
  });
  return events;
}

describe('extViewsServiceOverride', () => {
  beforeEach(() => {
    resetExtViewsServiceForTest();
  });

  afterEach(() => {
    resetExtViewsServiceForTest();
  });

  it('以官方服务标识注册服务实例，重复生成返回同一单例', () => {
    const first = createExtViewsServiceOverride();
    const second = createExtViewsServiceOverride();
    expect(first[VIEWS_SERVICE_OVERRIDE_KEY]).toBe(second[VIEWS_SERVICE_OVERRIDE_KEY]);
    expect(typeof (first[VIEWS_SERVICE_OVERRIDE_KEY] as { openView?: unknown }).openView).toBe('function');
  });

  it('视图描述注册表支持注册、覆盖与注销', () => {
    const view: IdeViewInstance = { id: 'ext.view.sample' };
    registerIdeViewDescriptor({ id: view.id, container: 'ext.container', title: '示例', view });
    expect(createService().getViewWithId(view.id)).toBe(view);

    registerIdeViewDescriptor({ id: view.id, title: '覆盖' });
    expect(createService().getViewWithId(view.id)).toBeUndefined();

    unregisterIdeViewDescriptor(view.id);
    expect(createService().getViewWithId(view.id)).toBeUndefined();
  });

  it('未注册宿主时按内部集合维护可见性并广播事件', async () => {
    const service = createService();
    const events = collectVisibility(service);

    expect(service.isViewVisible(IDE_VIEW_ID_OUTPUT)).toBe(false);

    const opened = await service.openView(IDE_VIEW_ID_OUTPUT);
    expect(opened).toBeUndefined();
    expect(service.isViewVisible(IDE_VIEW_ID_OUTPUT)).toBe(true);
    expect(events).toEqual([{ id: IDE_VIEW_ID_OUTPUT, visible: true }]);

    await service.openView(IDE_VIEW_ID_OUTPUT);
    expect(events).toHaveLength(1);

    service.closeView(IDE_VIEW_ID_OUTPUT);
    expect(service.isViewVisible(IDE_VIEW_ID_OUTPUT)).toBe(false);
    expect(events).toEqual([
      { id: IDE_VIEW_ID_OUTPUT, visible: true },
      { id: IDE_VIEW_ID_OUTPUT, visible: false },
    ]);
  });

  it('注册宿主后显隐查询与开闭委托宿主回调', async () => {
    const host = {
      isViewVisible: jest.fn(() => true),
      focusView: jest.fn(),
      closeView: jest.fn(),
    };
    installIdeViewHostHandlersForTest(host);
    const service = createService();

    expect(service.isViewVisible(IDE_VIEW_ID_OUTPUT)).toBe(true);
    expect(host.isViewVisible).toHaveBeenCalledWith(IDE_VIEW_ID_OUTPUT);

    await service.openView(IDE_VIEW_ID_OUTPUT, true);
    expect(host.focusView).toHaveBeenCalledWith(IDE_VIEW_ID_OUTPUT);

    service.closeView(IDE_VIEW_ID_OUTPUT);
    expect(host.closeView).toHaveBeenCalledWith(IDE_VIEW_ID_OUTPUT);
  });

  it('宿主面板上报显隐经桥同步为服务事件并去重', () => {
    const service = createService();
    const events = collectVisibility(service);

    notifyIdeViewVisibility(IDE_VIEW_ID_OUTPUT, true);
    notifyIdeViewVisibility(IDE_VIEW_ID_OUTPUT, true);
    notifyIdeViewVisibility(IDE_VIEW_ID_OUTPUT, false);

    expect(events).toEqual([
      { id: IDE_VIEW_ID_OUTPUT, visible: true },
      { id: IDE_VIEW_ID_OUTPUT, visible: false },
    ]);
  });

  it('卸载宿主回调后回退到内部可见集合', async () => {
    const host = {
      isViewVisible: jest.fn(() => true),
      focusView: jest.fn(),
      closeView: jest.fn(),
    };
    installIdeViewHostHandlersForTest(host);
    const service = createService();

    await service.openView(IDE_VIEW_ID_OUTPUT);
    installIdeViewHostHandlersForTest(null);

    expect(service.isViewVisible(IDE_VIEW_ID_OUTPUT)).toBe(true);
  });
});
