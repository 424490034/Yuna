// src/main/utils/nodeServer/utils/__tests__/binaryChangeBroadcast.test.ts
// info binaryChangeBroadcast 接线测试：BinaryManager 变更事件 → IPC 广播到所有窗口
import { BinaryManager } from '../../../binary/BinaryManager';
import { IpcMainKey } from '../../../../consts';

// info 广播目标 mock：捕获 broadcastToAllWindows 调用，验证通道与载荷
const mockBroadcast = jest.fn();

jest.mock('../ipcBroadcast', () => ({
  broadcastToAllWindows: (...args: unknown[]) => mockBroadcast(...args),
}));

// info BinaryManager 依赖隔离：better-sqlite3 原生模块按 Electron ABI 编译，系统 Node 下 jest 无法加载，
// info 以内存实现替换 BinaryPreferenceStore（BinaryManager 仅消费 customTools 读写）
jest.mock('../../store/ai/binaryPreference', () => {
  let customTools: unknown[] = [];
  return {
    BinaryPreferenceStore: {
      getCustomTools: async () => [...customTools],
      setCustomTools: async (tools: unknown[]) => {
        customTools = [...tools];
      },
      getToolStates: async () => ({}),
      setToolState: async () => undefined,
    },
  };
});

// info 测试隔离：node runtime 存在性探测走真实文件系统，恒定视为缺失（与 BinaryManager.test 保持一致）
jest.mock('node:fs', () => ({ existsSync: () => false }));

import { registerBinaryChangeBroadcast } from '../binaryChangeBroadcast';

// info 触发一次真实 install（absent → applied），复用注入式 runMise 避免真实 mise 调用
async function runFakeInstall(toolId: string): Promise<void> {
  let snapshotCount = 0;
  const result = await BinaryManager.installTool(toolId, {
    inject: {
      getInstalled: async () => {
        snapshotCount += 1;
        return snapshotCount === 1
          ? { entries: [], runnable: false }
          : { entries: [{ version: '0.1.0', active: true }], runnable: true };
      },
      runMise: async () => '',
    },
  });
  if (!result.ok) throw new Error(`fake install failed: ${result.message ?? ''}`);
}

describe('registerBinaryChangeBroadcast', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('BinaryManager 安装事件 → 以 BinaryToolChanged 通道广播（含 toolId/action/version）', async () => {
    const unsubscribe = registerBinaryChangeBroadcast();
    await runFakeInstall('antigravity-cli');
    expect(mockBroadcast).toHaveBeenCalledWith(null, IpcMainKey.BinaryToolChanged, {
      toolId: 'antigravity-cli',
      action: 'install',
      version: '0.1.0',
    });
    unsubscribe();
  });

  it('取消订阅后不再广播', async () => {
    const unsubscribe = registerBinaryChangeBroadcast();
    unsubscribe();
    await runFakeInstall('antigravity-cli');
    expect(mockBroadcast).not.toHaveBeenCalled();
  });
});
