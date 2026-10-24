// info 内核 LSP 服务器配置桥测试：~/.omp/agent 路径、载荷归一（fileTypes/rootMarkers 缺省补全）、原子写入

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  toKernelConfigPayload,
  writeKernelLspConfigFile,
} from '../kernelLspConfigBridge';

describe('toKernelConfigPayload', () => {
  it('完整字段直传', () => {
    const payload = toKernelConfigPayload({
      gopls: {
        command: 'gopls',
        args: ['serve'],
        fileTypes: ['go'],
        rootMarkers: ['go.mod'],
        disabled: false,
        warmupTimeoutMs: 2000,
        isLinter: false,
      },
    });
    expect(payload).toEqual({
      servers: {
        gopls: {
          command: 'gopls',
          args: ['serve'],
          fileTypes: ['go'],
          rootMarkers: ['go.mod'],
          disabled: false,
          warmupTimeoutMs: 2000,
          isLinter: false,
        },
      },
    });
  });

  it('fileTypes/rootMarkers 缺省补内核通配值（空数组会被内核判 invalid 剔除）', () => {
    const payload = toKernelConfigPayload({
      custom: { command: 'my-lsp' },
    });
    expect(payload.servers.custom).toEqual({
      command: 'my-lsp',
      fileTypes: ['.'],
      rootMarkers: ['.'],
    });
  });

  it('空 servers 输出空映射', () => {
    expect(toKernelConfigPayload({})).toEqual({ servers: {} });
  });
});

describe('writeKernelLspConfigFile', () => {
  it('写入 JSON 文件且无临时残留', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-lsp-'));
    try {
      await writeKernelLspConfigFile(
        { pyright: { command: 'pyright-langserver', fileTypes: ['py'] } },
        dir,
      );
      const filePath = path.join(dir, 'lsp.json');
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
        servers: Record<string, { command: string; fileTypes: string[] }>;
      };
      expect(parsed.servers.pyright.command).toBe('pyright-langserver');
      expect(parsed.servers.pyright.fileTypes).toEqual(['py']);
      expect(fs.readdirSync(dir).some((n) => n.endsWith('.tmp'))).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
