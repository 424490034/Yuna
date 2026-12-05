/**
 * 大文本原始字节区间读取：区间夹取、UTF-8 边界、超限截断、二进制与路径逃逸。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 主进程 workspaceRpc 依赖 undici 7，需先补 MessagePort 全局
import './helpers/messagePortPolyfill';

// info 隔离重型会话/窗口依赖，仅保留真实 fs 行为
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-byte-range-attachments'),
}));
jest.mock('../../../../aiRuntime/ide/chat/gitContextBlock', () => ({
  clearGitContextCacheForRoot: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/memory/memdir', () => ({
  buildMemoryEntrypoint: jest.fn(),
  MEMORY_DIR: '.yuna/memory',
  MEMORY_ENTRYPOINT_NAME: 'AGENTS.md',
  scanMemoryTopicFiles: jest.fn(() => []),
}));
jest.mock('../../../../aiRuntime/ide/chat/extractSkillsCore', () => ({
  migrateLegacyAutoSkillDirs: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/diskSkillsCompatCore', () => ({
  listDiskSkillsCompat: jest.fn(() => []),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  broadcastToYunaWindows: jest.fn(),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import workspaceRpc from '../workspaceRpc';
import { BYTE_RANGE_MAX_LENGTH } from '../workspaceByteReadCore';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

/** 主项目临时根 */
let mainRoot = '';
/** 工作区外文件（路径逃逸用例） */
let outsideFile = '';

/** 组装 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return { requestBody: { body: { action, args } } } as unknown as Props;
}

/** 主项目内相对路径转绝对路径 */
function absOf(rel: string): string {
  return path.join(mainRoot, rel);
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-byte-range-'));
  mainRoot = path.join(base, 'main-project');
  outsideFile = path.join(base, 'outside.txt');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.writeFile(outsideFile, 'outside');
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('fs:readFileRange 分块读取', () => {
  it('按 nextOffset 链式读取多字节文本，无字符丢失/替换', async () => {
    const text = 'A😀B中文C';
    await fs.writeFile(absOf('unicode.txt'), text);

    let offset = 0;
    let content = '';
    const lengths = [3, 5, 7];
    for (const length of lengths) {
      const r = (await workspaceRpc(
        makeProps('fs:readFileRange', ['unicode.txt', { offset, length }]),
      )) as {
        ok: boolean;
        content: string;
        nextOffset: number;
        totalBytes: number;
        truncated: boolean;
        encoding: string;
      };
      expect(r.ok).toBe(true);
      expect(r.content).not.toContain('\uFFFD');
      expect(r.totalBytes).toBe(Buffer.byteLength(text));
      expect(r.encoding).toBe('utf8');
      content += r.content;
      offset = r.nextOffset;
      if (!r.truncated) {
        break;
      }
    }
    expect(content).toBe(text);
    expect(offset).toBe(Buffer.byteLength(text));
  });

  it('请求字节数超硬上限时截断并返回 capped/hasMore 元数据', async () => {
    await fs.writeFile(absOf('huge.txt'), Buffer.alloc(BYTE_RANGE_MAX_LENGTH + 8, 0x61));
    const r = (await workspaceRpc(
      makeProps('fs:readFileRange', ['huge.txt', { length: BYTE_RANGE_MAX_LENGTH * 4 }]),
    )) as {
      ok: boolean;
      capped: boolean;
      truncated: boolean;
      bytesRead: number;
      totalBytes: number;
      nextOffset: number;
      content: string;
    };
    expect(r.ok).toBe(true);
    expect(r.capped).toBe(true);
    expect(r.bytesRead).toBe(BYTE_RANGE_MAX_LENGTH);
    expect(r.totalBytes).toBe(BYTE_RANGE_MAX_LENGTH + 8);
    expect(r.truncated).toBe(true);
    expect(r.nextOffset).toBe(BYTE_RANGE_MAX_LENGTH);
    expect(r.content.length).toBe(BYTE_RANGE_MAX_LENGTH);
  });

  it('二进制文件文本模式拒读、base64 模式返回原始字节', async () => {
    const payload = Buffer.from([0x00, 0x01, 0x02, 0x68, 0x69]);
    await fs.writeFile(absOf('bin.dat'), payload);

    const textMode = (await workspaceRpc(
      makeProps('fs:readFileRange', ['bin.dat', { length: 16 }]),
    )) as { ok: boolean; binary: boolean; canReadText: boolean; content: string };
    expect(textMode.ok).toBe(true);
    expect(textMode.binary).toBe(true);
    expect(textMode.canReadText).toBe(false);
    expect(textMode.content).toBe('');

    const base64Mode = (await workspaceRpc(
      makeProps('fs:readFileRange', ['bin.dat', { length: 16, mode: 'base64' }]),
    )) as { ok: boolean; content: string; bytesRead: number; encoding: string };
    expect(base64Mode.ok).toBe(true);
    expect(base64Mode.encoding).toBe('base64');
    expect(base64Mode.bytesRead).toBe(payload.byteLength);
    expect(Buffer.from(base64Mode.content, 'base64').equals(payload)).toBe(true);
  });

  it('路径逃逸与绝对路径（未声明 ext）一律拒绝', async () => {
    const escape = (await workspaceRpc(
      makeProps('fs:readFileRange', ['../outside.txt', { length: 4 }]),
    )) as { ok: boolean; error: string };
    expect(escape.ok).toBe(false);
    expect(escape.error).toBe('path-outside-workspace');

    const absolute = (await workspaceRpc(
      makeProps('fs:readFileRange', [outsideFile, { length: 4 }]),
    )) as { ok: boolean; error: string };
    expect(absolute.ok).toBe(false);
    expect(absolute.error).toBe('path-outside-workspace');
  });

  it('显式 ext 通道可读取工作区外文件区间', async () => {
    const r = (await workspaceRpc(
      makeProps('fs:readFileRange', [outsideFile, { rootKey: 'ext', offset: 2, length: 3 }]),
    )) as { ok: boolean; content: string; offset: number };
    expect(r.ok).toBe(true);
    expect(r.offset).toBe(2);
    expect(r.content).toBe('tsi');
  });
});

describe('fs:readTextPreview 预览窗口化', () => {
  it('大文本仅读预览窗口，按 UTF-8 边界截断且不整文件读入', async () => {
    const text = '中'.repeat(100);
    await fs.writeFile(absOf('preview-large.txt'), text);
    const readSpy = jest.spyOn(fs, 'readFile');
    try {
      const r = (await workspaceRpc(
        makeProps('fs:readTextPreview', ['preview-large.txt', { maxBytes: 30 }]),
      )) as {
        ok: boolean;
        canReadText: boolean;
        content: string;
        previewKind: string;
        fileSize: number;
        truncated: boolean;
        encoding: string;
      };
      expect(r.ok).toBe(true);
      expect(r.canReadText).toBe(true);
      expect(r.previewKind).toBe('large');
      expect(r.fileSize).toBe(Buffer.byteLength(text));
      expect(r.truncated).toBe(true);
      expect(r.encoding).toBe('utf8');
      expect(r.content).toBe('中'.repeat(10));
      expect(r.content).not.toContain('\uFFFD');
      // info 预览改为 open+read 定位读取；只断言目标预览文件，避免并行测试的会话读取干扰
      const previewReads = readSpy.mock.calls.filter(([target]) =>
        String(target).includes('preview-large.txt'),
      );
      expect(previewReads).toHaveLength(0);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('小文本预览返回完整内容与编码', async () => {
    await fs.writeFile(absOf('preview-small.txt'), 'hello\n');
    const r = (await workspaceRpc(
      makeProps('fs:readTextPreview', ['preview-small.txt', { maxBytes: 1024 }]),
    )) as { ok: boolean; content: string; truncated: boolean; encoding: string };
    expect(r.ok).toBe(true);
    expect(r.content).toBe('hello\n');
    expect(r.truncated).toBe(false);
    expect(r.encoding).toBe('utf8');
  });

  it('二进制预览仍返回 binary 类型且不输出内容', async () => {
    await fs.writeFile(absOf('preview-bin.dat'), Buffer.from([0x00, 0x7f, 0x01]));
    const r = (await workspaceRpc(
      makeProps('fs:readTextPreview', ['preview-bin.dat', { maxBytes: 1024 }]),
    )) as { ok: boolean; canReadText: boolean; previewKind: string; content?: string };
    expect(r.ok).toBe(true);
    expect(r.canReadText).toBe(false);
    expect(r.previewKind).toBe('binary');
    expect(r.content ?? '').toBe('');
  });

  it('图片扩展名走 image 预览分流', async () => {
    const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    await fs.writeFile(absOf('preview-image.png'), payload);
    const r = (await workspaceRpc(
      makeProps('fs:readTextPreview', ['preview-image.png', { maxBytes: 1024 }]),
    )) as {
      ok: boolean;
      canReadText: boolean;
      previewKind: string;
      fileSize: number;
      content?: string;
    };
    expect(r.ok).toBe(true);
    expect(r.canReadText).toBe(false);
    expect(r.previewKind).toBe('image');
    expect(r.fileSize).toBe(payload.byteLength);
    expect(r.content ?? '').toBe('');
  });
});
