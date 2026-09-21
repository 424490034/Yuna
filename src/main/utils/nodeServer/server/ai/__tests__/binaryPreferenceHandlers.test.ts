// src/main/utils/nodeServer/server/ai/__tests__/binaryPreferenceHandlers.test.ts
// info 二进制薄委托路由 handler 单测（jest.mock BinaryManager，纯委托契约验证）
jest.mock('../../../../binary/BinaryManager', () => ({
  BinaryManager: {
    getToolSnapshots: jest.fn(),
    addCustomTool: jest.fn(),
    removeCustomTool: jest.fn(),
    getDependents: jest.fn(),
  },
}));

import { BinaryManager } from '../../../../binary/BinaryManager';
import {
  getBinaryToolSnapshotsHandler,
  addBinaryCustomToolHandler,
  removeBinaryCustomToolHandler,
  getBinaryToolDependentsHandler,
} from '../binaryPreference';

// info mocked 引用（与 codeCli.test.ts 的 `as jest.Mock` 模式一致，禁止 any）
const mockedBinary = {
  getToolSnapshots: BinaryManager.getToolSnapshots as jest.Mock,
  addCustomTool: BinaryManager.addCustomTool as jest.Mock,
  removeCustomTool: BinaryManager.removeCustomTool as jest.Mock,
  getDependents: BinaryManager.getDependents as jest.Mock,
};

describe('binaryPreference 薄委托路由 handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('getBinaryToolSnapshotsHandler 透传 BinaryManager.getToolSnapshots 结果', async () => {
    mockedBinary.getToolSnapshots.mockResolvedValue({
      'claude-code': { fact: { status: 'applied' }, version: '2.0.0' },
    });
    const result = await getBinaryToolSnapshotsHandler();
    expect(result.data).toEqual({
      'claude-code': { fact: { status: 'applied' }, version: '2.0.0' },
    });
    expect(mockedBinary.getToolSnapshots).toHaveBeenCalledTimes(1);
  });

  it('addBinaryCustomToolHandler 成功 → ok:true，委托 addCustomTool 全量入参', async () => {
    mockedBinary.addCustomTool.mockResolvedValue(undefined);
    const definition = { name: 'my-cli', tool: 'npm:my-cli', requestedVersion: '1.2.3' };
    const result = await addBinaryCustomToolHandler({ requestBody: { body: definition } });
    expect(result.data).toEqual({ ok: true });
    expect(mockedBinary.addCustomTool).toHaveBeenCalledWith(definition);
  });

  it('addBinaryCustomToolHandler 校验失败 → ok:false + message 透传（业务错误不 throw）', async () => {
    mockedBinary.addCustomTool.mockRejectedValue(
      new Error('自定义工具名称与内置工具冲突: claude-code'),
    );
    const result = await addBinaryCustomToolHandler({
      requestBody: { body: { name: 'claude-code', tool: 'npm:cc' } },
    });
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toBe('自定义工具名称与内置工具冲突: claude-code');
    expect(mockedBinary.addCustomTool).toHaveBeenCalledWith({
      name: 'claude-code',
      tool: 'npm:cc',
    });
  });

  it('removeBinaryCustomToolHandler 成功 → ok:true，委托 removeCustomTool 按名', async () => {
    mockedBinary.removeCustomTool.mockResolvedValue(undefined);
    const result = await removeBinaryCustomToolHandler({
      requestBody: { body: { name: 'my-cli' } },
    });
    expect(result.data).toEqual({ ok: true });
    expect(mockedBinary.removeCustomTool).toHaveBeenCalledWith('my-cli');
  });

  it('getBinaryToolDependentsHandler 薄委托 getDependents', async () => {
    mockedBinary.getDependents.mockResolvedValue(['npm:my-cli']);
    const result = await getBinaryToolDependentsHandler({
      requestBody: { body: { name: 'claude-code' } },
    });
    expect(result.data).toEqual({ dependents: ['npm:my-cli'] });
    expect(mockedBinary.getDependents).toHaveBeenCalledWith('claude-code');
  });

  it('getBinaryToolDependentsHandler 未知 name 返回空数组', async () => {
    mockedBinary.getDependents.mockResolvedValue([]);
    const result = await getBinaryToolDependentsHandler({
      requestBody: { body: { name: 'no-such-tool' } },
    });
    expect(result.data).toEqual({ dependents: [] });
    expect(mockedBinary.getDependents).toHaveBeenCalledWith('no-such-tool');
  });
});
