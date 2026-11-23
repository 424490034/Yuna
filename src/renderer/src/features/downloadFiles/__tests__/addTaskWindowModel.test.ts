import apps from '../../../consts/apps';
import {
  ADD_TASK_WINDOW_ACTION,
  ADD_TASK_WINDOW_DIM,
  ADD_TASK_WINDOW_ICON,
  ADD_TASK_WINDOW_MAX_HEIGHT,
  ADD_TASK_WINDOW_MAX_WIDTH,
  ADD_TASK_WINDOW_MIN_HEIGHT,
  ADD_TASK_WINDOW_MIN_WIDTH,
  buildAddTaskWindowOpenAction,
  hasAddTaskWindowPayload,
} from '../addTaskWindowModel';

describe('新建任务独立窗口参数', () => {
  it('注册独立窗口并提供自适应尺寸与最小最大边界', () => {
    const entry = apps.find((app) => app.icon === ADD_TASK_WINDOW_ICON);
    expect(entry).toMatchObject({
      type: 'app',
      action: ADD_TASK_WINDOW_ACTION,
      dim: ADD_TASK_WINDOW_DIM,
    });
    expect(ADD_TASK_WINDOW_DIM.width).toContain('min(680px');
    expect(ADD_TASK_WINDOW_DIM.height).toContain('min(640px');
    expect(ADD_TASK_WINDOW_MIN_WIDTH).toBe('420px');
    expect(ADD_TASK_WINDOW_MIN_HEIGHT).toBe('420px');
    expect(ADD_TASK_WINDOW_MAX_WIDTH).toContain('100vw');
    expect(ADD_TASK_WINDOW_MAX_HEIGHT).toContain('100vh');
  });
});

describe('新建任务窗口打开动作', () => {
  it('首次打开使用尺寸并携带请求序号', () => {
    const action = buildAddTaskWindowOpenAction({
      action: ADD_TASK_WINDOW_ACTION,
      visible: false,
      requestId: 3,
      params: { tab: 'links' },
    });
    expect(action).toEqual({
      type: ADD_TASK_WINDOW_ACTION,
      payload: 'resize',
      dim: ADD_TASK_WINDOW_DIM,
      params: { tab: 'links', requestId: 3 },
    });
  });

  it('重复打开且无新数据时仅置顶，不创建第二个窗口', () => {
    const action = buildAddTaskWindowOpenAction({
      action: ADD_TASK_WINDOW_ACTION,
      visible: true,
      requestId: 4,
      params: { tab: 'links' },
    });
    expect(action).toEqual({
      type: ADD_TASK_WINDOW_ACTION,
      payload: 'front',
    });
    expect(action.params).toBeUndefined();
  });

  it('重复打开且带预填时重新初始化窗口内容', () => {
    expect(hasAddTaskWindowPayload({ pendingUrl: 'https://a/f' })).toBe(true);
    const action = buildAddTaskWindowOpenAction({
      action: ADD_TASK_WINDOW_ACTION,
      visible: true,
      requestId: 5,
      params: { tab: 'links', pendingUrl: 'https://a/f' },
    });
    expect(action.payload).toBe('resize');
    expect(action.params).toMatchObject({
      requestId: 5,
      pendingUrl: 'https://a/f',
    });
  });
});
