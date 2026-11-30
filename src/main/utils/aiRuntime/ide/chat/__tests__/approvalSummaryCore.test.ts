// info 审批载荷可读化纯核心单测 — MCP 工具、设备写审批与文件/目录目标审批详情

import { describe, expect, it } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  describeApprovalFolderTargetDetail,
  describeMcpApprovalDetail,
  describeUrlApprovalDetail,
  sanitizeApprovalText,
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

describe('describeApprovalFolderTargetDetail（文件/目录分流审批详情）', () => {
  it('文件目标返回 undefined（路径展示已足够，不附清单）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'approval-detail-file-'));
    try {
      const file = path.join(root, 'a.txt');
      await fs.writeFile(file, 'x', 'utf8');
      expect(await describeApprovalFolderTargetDetail(file)).toBeUndefined();
      // info 尚不存在的路径按文件口径（write 目标靠审批才存在）
      expect(await describeApprovalFolderTargetDetail(path.join(root, 'missing.txt'))).toBeUndefined();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('目录目标返回一层清单摘要（条目名 + 数量统计）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'approval-detail-dir-'));
    try {
      await fs.mkdir(path.join(root, 'sub'));
      await fs.writeFile(path.join(root, 'file.txt'), 'x', 'utf8');
      const detail = await describeApprovalFolderTargetDetail(root);
      expect(detail).toContain('目录目标');
      expect(detail).toContain('sub/');
      expect(detail).toContain('file.txt');
      expect(detail).toContain('1 个子目录');
      expect(detail).toContain('1 个文件');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('空目录返回空目录占位', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'approval-detail-empty-'));
    try {
      const detail = await describeApprovalFolderTargetDetail(root);
      expect(detail).toContain('(空目录)');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('URL 类目标（内部已注册 / 可读公网）不附清单', async () => {
    expect(await describeApprovalFolderTargetDetail('https://example.com/a')).toBeUndefined();
  });
});

describe('审批卡文本脱敏', () => {
  it('敏感参数键不展示取值', () => {
    const detail = describeMcpApprovalDetail({
      serverName: 'fs',
      toolName: 'write',
      args: { apiKey: 'sk-live-1234567890', authorization: 'Bearer abc', prompt: 'hi' },
    });
    expect(detail).toContain('apiKey=[redacted]');
    expect(detail).toContain('authorization=[redacted]');
    expect(detail).not.toContain('sk-live-1234567890');
    expect(detail).not.toContain('Bearer abc');
    expect(detail).toContain('prompt=hi');
  });

  it('普通值删除 ANSI 与控制字符且脱敏凭据', () => {
    expect(sanitizeApprovalText('\x1b[31mred\x1b[0m\x07 token=abc123')).toBe('red token=[redacted]');
  });

  it('主目录前缀折叠为 ~', () => {
    const home = os.homedir();
    const target = path.join(home, 'secret-dir', 'file.txt');
    const sanitized = sanitizeApprovalText(target);
    expect(sanitized).not.toContain(home);
    expect(sanitized).toContain('~');
  });

  it('工具与提供商名同样清洗', () => {
    const detail = describeMcpApprovalDetail({
      serverName: '\x1b[31mfs\x1b[0m',
      toolName: 'write\x07',
      args: {},
    });
    expect(detail).toBe('调用 MCP 工具 fs/write（参数：无参数）');
  });
});

describe('嵌套参数对象脱敏', () => {
  it('序列化后的嵌套敏感键同样隐藏', () => {
    const detail = describeMcpApprovalDetail({
      serverName: 'fs',
      toolName: 'write',
      args: { config: { token: 'secret-value', safe: 'ok' } },
    });
    expect(detail).not.toContain('secret-value');
    expect(detail).toContain('config=');
    expect(detail).toContain('safe');
  });
});
