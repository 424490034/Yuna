// info Edge yuna 诊断探针测试：快照读写、属主清理与测试复位
import {
  clearEdgeYunaProbe,
  readEdgeYunaProbe,
  resetEdgeYunaProbeForTests,
  setEdgeYunaProbe,
} from '../edgeYunaProbe';

// info 测试快照
const SNAPSHOT = {
  legacySessionId: 'legacy-1',
  yunaThreadId: 't1',
  isStreaming: true,
  messageCount: 3,
  autoApprove: true,
  unsupportedCapabilities: ['webSearch'],
};

describe('edgeYunaProbe', () => {
  beforeEach(() => {
    resetEdgeYunaProbeForTests();
  });

  it('注册后读取到最新 yuna 线程状态', () => {
    const owner = {};
    setEdgeYunaProbe(owner, SNAPSHOT);

    expect(readEdgeYunaProbe()).toEqual(SNAPSHOT);
  });

  it('仅属主可清理，避免其他面板误清空', () => {
    const owner = {};
    const other = {};
    setEdgeYunaProbe(owner, SNAPSHOT);

    clearEdgeYunaProbe(other);
    expect(readEdgeYunaProbe().yunaThreadId).toBe('t1');

    clearEdgeYunaProbe(owner);
    expect(readEdgeYunaProbe().yunaThreadId).toBe('');
    expect(readEdgeYunaProbe().legacySessionId).toBe('');
  });

  it('复位后回到空快照', () => {
    setEdgeYunaProbe({}, SNAPSHOT);
    resetEdgeYunaProbeForTests();

    expect(readEdgeYunaProbe()).toEqual({
      legacySessionId: '',
      yunaThreadId: '',
      isStreaming: false,
      messageCount: 0,
      autoApprove: false,
      unsupportedCapabilities: [],
    });
  });
});
