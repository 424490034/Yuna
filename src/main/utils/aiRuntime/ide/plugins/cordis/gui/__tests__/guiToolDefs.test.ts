/**
 * guiToolDefs 单测：13 个结构化 GUI 工具工厂的行为契约。
 *
 * 覆盖：
 *   - observe 建快照/元素 token/查询过滤
 *   - 元素 token 过期（STALE_SNAPSHOT）与未知 token（UNKNOWN_ELEMENT）
 *   - zoom 裁剪/坐标映射/过期
 *   - click/right_click/double_click 元素与坐标两种落点
 *   - drag/scroll/key/type/set_value/launch/desktop/list_windows 参数转发
 *   - 嵌套失败透传与 concluded/deferContext 转发
 */
import {
  DEFAULT_GUI_SNAPSHOT_TTL_MS,
  GuiSnapshotStore,
  GuiToolError,
} from '../guiToolCore';
import { createGuiToolDefinitions, GUI_TOOL_NAMES } from '../guiToolDefs';

/** 构造 getState 返回值（原生树文本两元素） */
function makeState(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    appHandle: 'app-1',
    windowId: 'win-1',
    snapshotId: 'ps-1',
    tree: [
      '- [el-a] Button "保存" bounds=[10,20,80,30]',
      '- [el-b] Edit "文件名" = "demo.pptx"',
    ].join('\n'),
    windows: [
      { windowId: 'win-1', appName: 'wps', title: '演示', bounds: { x: 0, y: 0, width: 1000, height: 700 }, isOnScreen: true, onCurrentSpace: true },
    ],
    truncated: false,
    ...overrides,
  };
}

/** 嵌套 cua 调用替身（按 method 分发表） */
function makeCallCua(table: Record<string, (params: Record<string, unknown>) => unknown>) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  // info context 形参保持 GuiCallCua 契约形状（类型检查用；mock 不消费）
  const callCua = async (
    request: { method: string; params: Record<string, unknown> },
    _context?: {
      agent?: unknown;
      signal?: AbortSignal;
      forward?: (nested: { additionalContexts?: readonly unknown[]; concluded?: boolean }) => void;
    },
  ) => {
    calls.push({ method: request.method, params: request.params });
    const handler = table[request.method];
    if (!handler) {
      throw new Error(`unexpected method ${request.method}`);
    }
    return handler(request.params);
  };
  return { callCua, calls };
}

/** 构造工具执行上下文替身 */
function makeExec(agent: object, overrides?: Record<string, unknown>): Record<string, unknown> {
  return { agent, signal: new AbortController().signal, deferContext: jest.fn(), concludeTurn: jest.fn(), ...overrides };
}

describe('guiToolDefs', () => {
  it('暴露 13 个结构化工具名', () => {
    expect(GUI_TOOL_NAMES).toHaveLength(13);
    expect([...GUI_TOOL_NAMES]).toEqual([
      'gui_observe',
      'gui_zoom',
      'gui_click',
      'gui_right_click',
      'gui_double_click',
      'gui_drag',
      'gui_scroll',
      'gui_key',
      'gui_type',
      'gui_set_value',
      'gui_list_windows',
      'gui_desktop',
      'gui_launch',
    ]);
  });

  it('systemInput=false 时 7 个系统键鼠工具不暴露 useSystemInput，说明同步去掉该参数', () => {
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const { callCua } = makeCallCua({});
    const allowed = createGuiToolDefinitions({ store, callCua });
    const blocked = createGuiToolDefinitions({ store, callCua, systemInput: false });
    const systemTools = ['gui_click', 'gui_right_click', 'gui_double_click', 'gui_drag', 'gui_scroll', 'gui_key', 'gui_type'] as const;
    for (const name of systemTools) {
      const allowedProps = (allowed[name].parameters as { properties: Record<string, unknown> }).properties;
      const blockedProps = (blocked[name].parameters as { properties: Record<string, unknown> }).properties;
      expect(Object.prototype.hasOwnProperty.call(allowedProps, 'useSystemInput')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(blockedProps, 'useSystemInput')).toBe(false);
    }
    expect(allowed.gui_click.description).toContain('useSystemInput');
    expect(blocked.gui_click.description).not.toContain('useSystemInput');
    expect(blocked.gui_click.parameters).toMatchObject({ additionalProperties: false });
  });

  it('gui_observe 建快照并返回元素 token，查询过滤命中列表', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const { callCua, calls } = makeCallCua({ getState: () => makeState() });
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    const value = (await tools.gui_observe.execute(
      { appHandle: 'app-1', windowId: 'win-1', query: '保存' },
      exec as never,
    )) as Record<string, unknown>;
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ method: 'getState', params: { appHandle: 'app-1', windowId: 'win-1' } });
    expect(value.snapshot).toBe('s1');
    expect(value.truncated).toBe(false);
    // info 查询命中过滤：只有「保存」按钮命中
    const elements = value.elements as Array<Record<string, unknown>>;
    expect(elements).toHaveLength(1);
    expect(elements[0]).toMatchObject({ token: 'e1', type: 'Button', name: '保存' });
    // info 未命中查询时全量返回
    const all = (await tools.gui_observe.execute(
      { appHandle: 'app-1' },
      exec as never,
    )) as Record<string, unknown>;
    expect((all.elements as unknown[]).length).toBeGreaterThanOrEqual(2);
  });

  it('gui_click 元素 token 转发 provider 快照与元素 id', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const { callCua, calls } = makeCallCua({
      getState: () => makeState(),
      click: (_params) => ({ dispatched: true }),
    });
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    await tools.gui_observe.execute({ appHandle: 'app-1' }, exec as never);
    const value = (await tools.gui_click.execute(
      { element: 'e1', useSystemInput: true },
      exec as never,
    )) as Record<string, unknown>;
    expect(value.dispatched).toBe(true);
    expect(calls[1]).toEqual({
      method: 'click',
      params: {
        appHandle: 'app-1',
        windowId: 'win-1',
        snapshotId: 'ps-1',
        elementId: 'el-a',
        mouseButton: 'left',
        clickCount: 1,
        useSystemInput: true,
      },
    });
  });

  it('gui_click 未知 token 报 UNKNOWN_ELEMENT，过期快照报 STALE_SNAPSHOT', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(30);
    const { callCua } = makeCallCua({
      getState: () => makeState(),
      click: () => ({ dispatched: true }),
    });
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    await expect(tools.gui_click.execute({ element: 'e9' }, exec as never)).rejects.toThrow('UNKNOWN_ELEMENT');
    await tools.gui_observe.execute({ appHandle: 'app-1' }, exec as never);
    // info TTL 30ms 后过期
    await new Promise((resolve) => setTimeout(resolve, 40));
    await expect(tools.gui_click.execute({ element: 'e1' }, exec as never)).rejects.toThrow('STALE_SNAPSHOT');
  });

  it('gui_click 坐标落点经 zoom 映射为原截图像素坐标', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const { callCua, calls } = makeCallCua({
      screenshot: () => ({
        mimeType: 'image/png',
        data: png.toString('base64'),
        pixelWidth: 4,
        pixelHeight: 4,
        windowId: 'win-1',
        bounds: { x: 0, y: 0, width: 4, height: 4 },
        coordinateSpace: 'screenshot-pixels',
        attachment: { id: 'att-1' },
      }),
      click: () => ({ dispatched: true }),
    });
    const tools = createGuiToolDefinitions({
      store,
      callCua,
      cropImage: async () => ({ data: png, width: 1, height: 1 }),
    });
    const exec = makeExec(agent);
    const zoomValue = (await tools.gui_zoom.execute(
      { appHandle: 'app-1', windowId: 'win-1', region: { x: 0, y: 0, width: 2, height: 2 } },
      exec as never,
    )) as Record<string, unknown>;
    expect(zoomValue.zoomId).toBe('z1');
    await tools.gui_click.execute(
      // info zoom 输出 1x1（2 倍放大）：图内 (1,1) 映射回原截图 (2,2)
      { point: { x: 1, y: 1, zoomId: 'z1' } },
      exec as never,
    );
    const clickCall = calls.find((c) => c.method === 'click');
    expect(clickCall?.params).toMatchObject({ appHandle: 'app-1', windowId: 'win-1', x: 2, y: 2 });
    expect(clickCall?.params).not.toHaveProperty('relative');
  });

  it('gui_right_click 与 gui_double_click 转发按钮与连击语义', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const { callCua, calls } = makeCallCua({
      getState: () => makeState(),
      click: () => ({ dispatched: true }),
    });
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    await tools.gui_observe.execute({ appHandle: 'app-1' }, exec as never);
    await tools.gui_right_click.execute({ element: 'e1' }, exec as never);
    await tools.gui_double_click.execute({ element: 'e1' }, exec as never);
    expect(calls[1]?.params).toMatchObject({ mouseButton: 'right', clickCount: 1, elementId: 'el-a' });
    expect(calls[2]?.params).toMatchObject({ mouseButton: 'left', clickCount: 2, elementId: 'el-a' });
  });

  it('gui_drag 转发起止坐标（zoom 映射）', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const png = Buffer.alloc(16, 1);
    const { callCua, calls } = makeCallCua({
      screenshot: () => ({
        mimeType: 'image/png',
        data: png.toString('base64'),
        pixelWidth: 100,
        pixelHeight: 100,
        windowId: 'win-1',
        bounds: { x: 0, y: 0, width: 100, height: 100 },
        coordinateSpace: 'screenshot-pixels',
        attachment: { id: 'att-1' },
      }),
      drag: () => ({ dispatched: true }),
    });
    const tools = createGuiToolDefinitions({
      store,
      callCua,
      cropImage: async () => ({ data: png, width: 50, height: 50 }),
    });
    const exec = makeExec(agent);
    await tools.gui_zoom.execute(
      // info 裁剪区域带偏移：验证 zoom 坐标映射叠加 crop 起点
      { appHandle: 'app-1', windowId: 'win-1', region: { x: 10, y: 10, width: 50, height: 50 } },
      exec as never,
    );
    await tools.gui_drag.execute(
      {
        appHandle: 'app-1',
        windowId: 'win-1',
        from: { x: 5, y: 5, zoomId: 'z1' },
        to: { x: 10, y: 10, zoomId: 'z1' },
      },
      exec as never,
    );
    expect(calls[1]).toMatchObject({
      method: 'drag',
      // info zoom 图 (5,5)/(10,10) + 裁剪起点 (10,10) → 原图 (15,15)/(20,20)
      params: { appHandle: 'app-1', windowId: 'win-1', fromX: 15, fromY: 15, toX: 20, toY: 20 },
    });
  });

  it('gui_scroll / gui_key / gui_type 转发原生参数', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const { callCua, calls } = makeCallCua({
      scroll: () => ({ dispatched: true }),
      pressKey: () => ({ dispatched: true }),
      typeText: () => ({ dispatched: true }),
    });
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    await tools.gui_scroll.execute(
      { appHandle: 'app-1', windowId: 'win-1', x: 5, y: 5, deltaLinesY: 3 },
      exec as never,
    );
    await tools.gui_key.execute({ appHandle: 'app-1', key: 'Enter', useSystemInput: true }, exec as never);
    await tools.gui_type.execute({ appHandle: 'app-1', text: '标题', windowId: 'win-1' }, exec as never);
    expect(calls[0]).toMatchObject({ method: 'scroll', params: { deltaLinesY: 3, deltaLinesX: 0 } });
    expect(calls[1]).toMatchObject({ method: 'pressKey', params: { key: 'Enter', useSystemInput: true } });
    expect(calls[2]).toMatchObject({ method: 'typeText', params: { text: '标题' } });
  });

  it('gui_set_value 经元素 token 转发 provider 引用', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const { callCua, calls } = makeCallCua({
      getState: () => makeState(),
      setValue: () => ({ dispatched: true }),
    });
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    await tools.gui_observe.execute({ appHandle: 'app-1' }, exec as never);
    await tools.gui_set_value.execute({ element: 'e2', value: 'new.pptx' }, exec as never);
    expect(calls[1]).toMatchObject({
      method: 'setValue',
      params: { snapshotId: 'ps-1', elementId: 'el-b', value: 'new.pptx' },
    });
  });

  it('gui_desktop / gui_launch / gui_list_windows 转发应用与窗口查询', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const { callCua, calls } = makeCallCua({
      findApps: () => [{ id: 'wps', identity: null, displayName: 'WPS', isRunning: true }],
      getApp: () => ({ appHandle: 'app-9', name: 'WPS', running: false }),
      launchApp: () => ({ appHandle: 'app-9', name: 'WPS', running: true }),
      listWindows: () => [
        { windowId: 'win-1', appName: 'wps', title: '演示', bounds: { x: 0, y: 0, width: 800, height: 600 }, isOnScreen: true, onCurrentSpace: true },
      ],
    });
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    const desktop = (await tools.gui_desktop.execute({ query: 'wps' }, exec as never)) as Record<string, unknown>;
    expect((desktop.apps as unknown[]).length).toBe(1);
    const launch = (await tools.gui_launch.execute({ selector: 'wps' }, exec as never)) as Record<string, unknown>;
    expect(launch).toMatchObject({ appHandle: 'app-9', launched: true });
    const windows = (await tools.gui_list_windows.execute({ appHandle: 'app-9' }, exec as never)) as unknown[];
    expect(windows).toHaveLength(1);
    expect(calls.map((c) => c.method)).toEqual(['findApps', 'getApp', 'launchApp', 'listWindows']);
  });

  it('嵌套失败透传错误消息，concluded 与 deferContext 正确转发', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const contextMessage = { content: '刷新提示' };
    const callCua = async () => {
      throw new Error('APP_ACCESS_REQUIRED: 未授权应用');
    };
    const tools = createGuiToolDefinitions({ store, callCua });
    const exec = makeExec(agent);
    await expect(tools.gui_desktop.execute({}, exec as never)).rejects.toThrow('APP_ACCESS_REQUIRED');
    // info 成功路径转发嵌套上下文与 concluded（经 forward 回调）
    const okStore = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const okTools = createGuiToolDefinitions({
      store: okStore,
      callCua: async (_request, context) => {
        context?.forward?.({ additionalContexts: [contextMessage], concluded: true });
        return { dispatched: true };
      },
    });
    const deferContext = jest.fn();
    const concludeTurn = jest.fn();
    await okTools.gui_desktop.execute({}, makeExec(agent, { deferContext, concludeTurn }) as never);
    expect(deferContext).toHaveBeenCalledWith(contextMessage);
    expect(concludeTurn).toHaveBeenCalled();
  });

  it('zoom 输出图返回元数据与可渲染值（不含裁剪越界崩溃）', async () => {
    const agent = {};
    const store = new GuiSnapshotStore(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    const png = Buffer.alloc(16, 1);
    const { callCua } = makeCallCua({
      screenshot: () => ({
        mimeType: 'image/png',
        data: png.toString('base64'),
        pixelWidth: 8,
        pixelHeight: 8,
        windowId: 'win-1',
        bounds: { x: 0, y: 0, width: 8, height: 8 },
        coordinateSpace: 'screenshot-pixels',
        attachment: { id: 'att-1' },
      }),
    });
    const tools = createGuiToolDefinitions({
      store,
      callCua,
      cropImage: async () => ({ data: png, width: 4, height: 4 }),
    });
    const exec = makeExec(agent);
    const value = (await tools.gui_zoom.execute(
      { appHandle: 'app-1', windowId: 'win-1', region: { x: 0, y: 0, width: 4, height: 4 } },
      exec as never,
    )) as Record<string, unknown>;
    const screenshot = value.screenshot as Record<string, unknown>;
    expect(screenshot).toMatchObject({ pixelWidth: 4, pixelHeight: 4 });
    // info render 输出元数据文本 + 图片块
    const content = tools.gui_zoom.output.render({}, value as never) as Array<Record<string, unknown>>;
    expect(content[0]?.type).toBe('text');
    expect(content[1]?.type).toBe('image');
    expect(JSON.stringify(content[0])).not.toContain('base64');
    // info 全出界裁剪报 INVALID_REGION
    await expect(
      tools.gui_zoom.execute(
        { appHandle: 'app-1', windowId: 'win-1', region: { x: 100, y: 100, width: 4, height: 4 } },
        exec as never,
      ),
    ).rejects.toThrow('INVALID_REGION');
  });

  it('GuiToolError 携带稳定错误码', () => {
    const error = new GuiToolError('UNKNOWN_ELEMENT', 'x');
    expect(error.code).toBe('UNKNOWN_ELEMENT');
  });
});
