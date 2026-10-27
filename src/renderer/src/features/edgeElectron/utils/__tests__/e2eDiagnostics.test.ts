// info Edge Electron E2E 诊断构造测试：activeSessionId 保持旧语义，yunaThreadId 单独提供
import { buildEdgeE2EDiagnostics } from '../e2eDiagnostics';

describe('buildEdgeE2EDiagnostics', () => {
  it('输出 yuna 流式状态，并同时保留旧会话 id 与 yuna 线程 id', () => {
    const result = buildEdgeE2EDiagnostics({
      probe: {
        legacySessionId: 'legacy-1',
        yunaThreadId: 'thread-1',
        isStreaming: true,
        messageCount: 4,
        autoApprove: true,
        unsupportedCapabilities: ['webSearch'],
      },
      senderReady: true,
    });

    expect(result).toEqual({
      source: 'yuna',
      isStreaming: true,
      activeSessionId: 'legacy-1',
      yunaThreadId: 'thread-1',
      localListLen: 4,
      senderReady: true,
      autoApprove: true,
      unsupportedCapabilities: ['webSearch'],
    });
  });

  it('探针为空时输出空会话与空闲态', () => {
    const result = buildEdgeE2EDiagnostics({
      probe: {
        legacySessionId: '',
        yunaThreadId: '',
        isStreaming: false,
        messageCount: 0,
        autoApprove: false,
        unsupportedCapabilities: [],
      },
      senderReady: false,
    });

    expect(result.activeSessionId).toBe('');
    expect(result.yunaThreadId).toBe('');
    expect(result.isStreaming).toBe(false);
    expect(result.localListLen).toBe(0);
    expect(result.senderReady).toBe(false);
  });
});
