/**
 * @jest-environment jsdom
 */
/**
 * DshOnScreenSessionBridge 单测：当前会话同步到 sidebarRight.mounted，切换更新、卸载清空。
 */
import { render } from '@testing-library/react';
import { createDshPluginContext, resetProvidedServicesForTest, setDshOnScreenSession } from '../dshContextShim';
import { DshOnScreenSessionBridge } from '../DshOnScreenSessionBridge';

beforeEach(() => {
  resetProvidedServicesForTest();
  setDshOnScreenSession(undefined);
});

afterEach(() => {
  setDshOnScreenSession(undefined);
});

describe('DshOnScreenSessionBridge', () => {
  it('挂载/切换/卸载时同步 sidebarRight.mounted 快照', () => {
    /** 探针上下文（读取宿主 sidebarRight 服务） */
    const bundle = createDshPluginContext('test:bridge');
    /** sidebarRight 服务面 */
    const sidebarRight = bundle.ctx.sidebarRight as {
      mounted: { getSnapshot: () => string | undefined };
    };
    /** 渲染视图 */
    const view = render(<DshOnScreenSessionBridge sessionId="thread-1" />);
    expect(sidebarRight.mounted.getSnapshot()).toBe('thread-1');
    view.rerender(<DshOnScreenSessionBridge sessionId="thread-2" />);
    expect(sidebarRight.mounted.getSnapshot()).toBe('thread-2');
    view.rerender(<DshOnScreenSessionBridge sessionId={null} />);
    expect(sidebarRight.mounted.getSnapshot()).toBeUndefined();
    view.rerender(<DshOnScreenSessionBridge sessionId="thread-3" />);
    expect(sidebarRight.mounted.getSnapshot()).toBe('thread-3');
    view.unmount();
    expect(sidebarRight.mounted.getSnapshot()).toBeUndefined();
  });
});
