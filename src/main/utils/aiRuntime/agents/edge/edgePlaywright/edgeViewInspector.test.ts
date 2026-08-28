// info edgeViewInspector 单测：FrameInspectorRegistry 的 token ↔ frame 绑定语义（f12 修复）
// info 覆盖：CDP 探测路径直接绑定（此前无 pendingFrames 匹配时悬挂等待 preload IPC 侧，
// info 导致检查器永不建立、元素上下文失效）；preload 先到 → CDP 匹配绑定；会话清理。

import { FrameInspectorRegistry } from './edgeViewInspector';
import { EdgeDebugSessionLike } from './edgeViewDebugger';

// info 构造伪 CDP 会话（仅提供注册表/检查器所需最小面）
function fakeSession(id: string): EdgeDebugSessionLike {
  return {
    sessionId: id,
    targetId: id,
    sendCommand: jest.fn(async () => ({})),
    onEvent: () => {
      /* 检查器构造时订阅 DOM.setChildNodes，测试不触发 */
    },
    onClose: () => {
      /* 无操作 */
    },
    dispose: () => {
      /* 无操作 */
    },
  };
}

describe('FrameInspectorRegistry（token ↔ frame 绑定）', () => {
  test('CDP 探测路径直接绑定检查器（无 preload IPC 侧也能工作）', () => {
    const registry = new FrameInspectorRegistry();
    const session = fakeSession('s1');

    // info 模拟 handleContextCreated → probeFrameToken 成功后回调
    registry.notifyContextDiscovered(session, 'ctx-1', 'frame-1', 'edge-token-1');

    expect(registry.frameIds()).toContain('frame-1');
    expect(registry.getByFrameId('frame-1')).toBeDefined();
  });

  test('preload 帧先到、CDP 上下文后到时用 preload 上报的 frameId 绑定', () => {
    const registry = new FrameInspectorRegistry();
    const session = fakeSession('s1');

    // info preload 侧先到：暂存 pendingFrames
    registry.notifyFrameReady('frame-preload-id', 'edge-token-2');
    // info CDP 上下文后到：匹配 token，用 preload 的 canonical frameId 绑定（同时保留原始 frameId）
    registry.notifyContextDiscovered(session, 'ctx-2', 'frame-cdp', 'edge-token-2');

    // info canonical（preload 上报）+ 原始（CDP 上下文）均登记为同一检查器
    const ids = registry.frameIds();
    expect(ids).toContain('frame-preload-id');
    expect(ids).toContain('frame-cdp');
    expect(registry.getByFrameId('frame-preload-id')).toBe(
      registry.getByFrameId('frame-cdp'),
    );
  });

  test('同 frame 重复绑定幂等（不重复创建检查器）', () => {
    const registry = new FrameInspectorRegistry();
    const session = fakeSession('s1');

    registry.notifyContextDiscovered(session, 'ctx-1', 'frame-1', 't1');
    registry.notifyContextDiscovered(session, 'ctx-2', 'frame-1', 't2');

    // info frameIds 仅一个条目，且检查器为同一实例
    expect(registry.frameIds()).toEqual(['frame-1']);
  });

  test('disposeBySession 清理该会话全部检查器', () => {
    const registry = new FrameInspectorRegistry();
    const s1 = fakeSession('s1');
    const s2 = fakeSession('s2');

    registry.notifyContextDiscovered(s1, 'ctx-1', 'frame-1', 't1');
    registry.notifyContextDiscovered(s2, 'ctx-1', 'frame-2', 't2');

    registry.disposeBySession(s1);
    expect(registry.frameIds()).toEqual(['frame-2']);
  });
});
