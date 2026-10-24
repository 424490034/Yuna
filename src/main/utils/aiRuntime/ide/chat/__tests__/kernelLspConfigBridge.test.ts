// info 内核 LSP 服务器配置桥测试：文件路径、载荷归一、原子写入

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  kernelLspConfigFilePath,
  toKernelConfigPayload,
  writeKernelLspConfigFile,
} from '../kernelLspConfigBridge';

describe('kernelLspConfigFilePath', () => {
  it('落在指定 userData 下的 lsp/config/lsp.json', async () => {
    const p = await kernelLspConfigFilePath('D:/tmp/userdata-x');
    expect(p.replace(/\\/g, '/')).toBe('D:/tmp/userdata-x/lsp/config/lsp.json');
  });
});

describe('toKernelConfigPayload', () => {
  it('仅保留可直传字段', () => {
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
      const filePath = await kernelLspConfigFilePath(dir);
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
        servers: Record<string, { command: string }>;
      };
      expect(parsed.servers.pyright.command).toBe('pyright-langserver');
      expect(fs.readdirSync(path.dirname(filePath)).some((n) => n.endsWith('.tmp'))).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
