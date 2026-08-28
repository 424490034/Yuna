// info applyEdgePermissionMode 单测：验证 Edge 权限模式对工具 needsApproval 的注入行为

import type { ToolSet } from 'ai';
import { applyEdgePermissionMode } from './permissionMode';
import type { EdgeChatParams } from '../types';

// info 测试用 SDK 工具最小结构（绕开 ai 包泛型签名，ctx 可选便于单参调用）
interface TestSdkTool {
  needsApproval?: (input: unknown, ctx?: unknown) => Promise<boolean>;
}

// info 读取工具集内某工具的审批回调
function getNeedsApproval(toolSet: ToolSet, name: string): TestSdkTool['needsApproval'] {
  return (toolSet[name] as unknown as TestSdkTool).needsApproval;
}

// info 构造带原始 needsApproval 的模拟工具集
function buildFakeToolSet(): ToolSet {
  const factory = (name: string): Record<string, unknown> => ({
    description: name,
    inputSchema: {},
    needsApproval: async () => true,
    execute: async () => ({}),
  });
  return {
    page_read_page: factory('page_read_page'),
    page_screenshot: factory('page_screenshot'),
    page_hover: factory('page_hover'),
    page_click_element: factory('page_click_element'),
    page_open_page: factory('page_open_page'),
  } as unknown as ToolSet;
}

describe('applyEdgePermissionMode', () => {
  it('auto 模式下所有工具 needsApproval 返回 false（免审批）', async () => {
    const toolSet = buildFakeToolSet();
    applyEdgePermissionMode(toolSet, 'auto');
    const results = await Promise.all(
      Object.keys(toolSet).map((name) => getNeedsApproval(toolSet, name)?.({})),
    );
    expect(results.every((r) => r === false)).toBe(true);
  });

  it('explore 模式下只读工具放行、动作工具走原审批', async () => {
    const toolSet = buildFakeToolSet();
    applyEdgePermissionMode(toolSet, 'explore');
    const need = (name: string) => getNeedsApproval(toolSet, name)?.({});
    // info 只读观察类工具直接放行
    await expect(need('page_read_page')).resolves.toBe(false);
    await expect(need('page_screenshot')).resolves.toBe(false);
    await expect(need('page_hover')).resolves.toBe(false);
    // info 动作工具保留原判定（mock 原始回调恒返回 true）
    await expect(need('page_click_element')).resolves.toBe(true);
    await expect(need('page_open_page')).resolves.toBe(true);
  });

  it('ask 与未设置时不修改任何工具的审批回调', () => {
    // info 待验证的"不修改"模式集合
    const modes: Array<EdgeChatParams['permissionMode']> = ['ask', undefined];
    for (const mode of modes) {
      const toolSet = buildFakeToolSet();
      const before = Object.keys(toolSet).map((name) => getNeedsApproval(toolSet, name));
      applyEdgePermissionMode(toolSet, mode);
      const after = Object.keys(toolSet).map((name) => getNeedsApproval(toolSet, name));
      expect(after.map(String)).toEqual(before.map(String));
    }
  });
});
