// info 审批载荷可读化纯核心单测 — MCP 工具与设备写审批摘要

import { describe, expect, it } from '@jest/globals';

import {
  describeMcpApprovalDetail,
  describeUrlApprovalDetail,
} from '../approvalSummaryCore';

describe('describeMcpApprovalDetail', () => {
  it('展示提供商/工具名与参数摘要', () => {
    expect(
      describeMcpApprovalDetail({
        serverName: 'feishu',
        toolName: 'send_message',
        args: { to: '老板', body: '日报' },
      }),
    ).toBe('调用 MCP 工具 feishu/send_message（参数：to=老板, body=日报）');
  });

  it('无参数回退「无参数」', () => {
    expect(
      describeMcpApprovalDetail({ serverName: 'fs', toolName: 'ping', args: {} }),
    ).toBe('调用 MCP 工具 fs/ping（参数：无参数）');
    expect(
      describeMcpApprovalDetail({ serverName: 'fs', toolName: 'ping', args: undefined }),
    ).toBe('调用 MCP 工具 fs/ping（参数：无参数）');
  });

  it('缺失名称回退占位，不抛错', () => {
    expect(
      describeMcpApprovalDetail({ serverName: '', toolName: '', args: null }),
    ).toBe('调用 MCP 工具 未知提供商/未知工具（参数：无参数）');
  });

  it('超长字符串值截断', () => {
    const detail = describeMcpApprovalDetail({
      serverName: 'fs',
      toolName: 'write',
      args: { body: 'x'.repeat(200) },
    });
    expect(detail).toContain('…');
  });
});

describe('describeUrlApprovalDetail', () => {
  it('设备键提取设备名', () => {
    expect(describeUrlApprovalDetail('xd://browser', 'xd://browser/page')).toBe(
      '设备 browser 写入：xd://browser/page',
    );
  });

  it('通用设备键标注未指定', () => {
    expect(describeUrlApprovalDetail('xd://<device>', 'xd://a/b')).toBe(
      '设备写入（目标设备未指定）：xd://a/b',
    );
  });

  it('非设备 scheme 按键名展示', () => {
    expect(describeUrlApprovalDetail('cfg', 'cfg://settings/x')).toBe(
      'cfg 写入：cfg://settings/x',
    );
  });

  it('空目标回退 policyKey，超长截断', () => {
    expect(describeUrlApprovalDetail('xd://a', '')).toBe('设备 a 写入：xd://a');
    const long = `xd://a/${'x'.repeat(300)}`;
    expect(describeUrlApprovalDetail('xd://a', long)).toContain('…');
  });
});
