// info approvalPolicyStore 单元测试 — 始终允许工具持久化
// info 覆盖 add/remove/list 及跨"进程重启"（模块重置）后的恢复行为

import { beforeEach, afterEach, describe, expect, it } from '@jest/globals';

// info 初始化 electron-store mock（与 AgentSessionMessageBackend.test 相同结构）
// info 通过模块级 storeData 保持数据，模拟进程重启后仍可恢复
const storeData = new Map<string, Record<string, unknown>>();

jest.mock('electron-store', () => {
  return jest.fn().mockImplementation((options: { name?: string }) => {
    const storeName = options.name ?? 'default-store';
    if (!storeData.has(storeName)) {
      storeData.set(storeName, {});
    }
    return {
      get: (key: string, defaultValue: unknown) => {
        const data = storeData.get(storeName);
        return data && key in data ? data[key] : defaultValue;
      },
      set: (key: string, value: unknown) => {
        const data = storeData.get(storeName);
        if (data) {
          data[key] = value;
        }
      },
    };
  });
});

function resetElectronStoreData() {
  storeData.clear();
}

describe('approvalPolicyStore', () => {
  beforeEach(() => {
    resetElectronStoreData();
    jest.resetModules();
  });

  afterEach(() => {
    resetElectronStoreData();
    jest.resetModules();
  });

  it('add 后可读取到始终允许工具', async () => {
    const module = await import('../approvalPolicyStore');
    module.addAutoApproveTool('bash');

    expect(module.listAutoApproveTools()).toContain('bash');
  });

  it('add 相同工具幂等', async () => {
    const module = await import('../approvalPolicyStore');
    module.addAutoApproveTool('bash');
    module.addAutoApproveTool('bash');

    expect(module.listAutoApproveTools()).toHaveLength(1);
  });

  it('add 忽略空工具名', async () => {
    const module = await import('../approvalPolicyStore');
    module.addAutoApproveTool('');
    module.addAutoApproveTool('  ');

    expect(module.listAutoApproveTools()).toHaveLength(0);
  });

  it('remove 后不再出现在列表', async () => {
    const module = await import('../approvalPolicyStore');
    module.addAutoApproveTool('bash');
    module.addAutoApproveTool('read_file');
    module.removeAutoApproveTool('bash');

    const tools = module.listAutoApproveTools();
    expect(tools).not.toContain('bash');
    expect(tools).toContain('read_file');
  });

  it('撤销后可重新添加恢复（撤销/恢复幂等）', async () => {
    const module = await import('../approvalPolicyStore');
    module.addAutoApproveTool('bash');
    module.removeAutoApproveTool('bash');
    expect(module.listAutoApproveTools()).not.toContain('bash');

    module.addAutoApproveTool('bash');
    expect(module.listAutoApproveTools()).toContain('bash');
  });

  it('移除不存在的工具不改变列表', async () => {
    const module = await import('../approvalPolicyStore');
    module.addAutoApproveTool('read_file');
    module.removeAutoApproveTool('missing');
    expect(module.listAutoApproveTools()).toEqual(['read_file']);
  });

  it('进程重启后始终允许工具仍可恢复', async () => {
    // info 第一阶段：持久化工具
    const phase1 = await import('../approvalPolicyStore');
    phase1.addAutoApproveTool('bash');

    // info 第二阶段：模拟进程重启（模块缓存清除 + 单例重建，但不清理 storeData）
    jest.resetModules();
    const phase2 = await import('../approvalPolicyStore');
    expect(phase2.listAutoApproveTools()).toContain('bash');
  });
});
