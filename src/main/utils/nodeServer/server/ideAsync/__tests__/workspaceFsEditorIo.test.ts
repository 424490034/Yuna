/**
 * 编辑器文件读写通道测试 — 首开单读 + 元信息回传、原子写透传编码/行尾、显式编码零整读。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import iconv from 'iconv-lite';

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链：本测试仅消费工作区 fs 通道，其余边缘能力 mock 为空实现
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-editor-io-attachments'),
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
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

/** 主项目临时根 */
let mainRoot = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return { requestBody: { body: { action, args } } } as unknown as Props;
}

/** 主项目内相对路径的绝对路径 */
function absOf(rel: string): string {
  return path.join(mainRoot, rel);
}

/** 统计某文件被整读的次数（排除并行初始化读取的无关资源文件） */
function readCountOf(spy: jest.SpyInstance, absPath: string): number {
  return spy.mock.calls.filter((call) => String(call[0]) === absPath).length;
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-editor-io-'));
  mainRoot = path.join(base, 'main-project');
  await fs.mkdir(path.join(mainRoot, 'src'), { recursive: true });
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('fs:readFile 首开单读', () => {
  it('一次整读同时回传内容、编码、行尾与 size/mtime', async () => {
    await fs.writeFile(absOf('src/single.ts'), 'line1\r\nline2\r\n');
    const readSpy = jest.spyOn(fs, 'readFile');
    try {
      const r = await workspaceRpc(makeProps('fs:readFile', ['src/single.ts']));
      expect(r.ok).toBe(true);
      expect(r.content).toBe('line1\r\nline2\r\n');
      expect(r.encoding).toBe('utf8');
      expect(r.lineEndings).toBe('CRLF');
      expect(typeof r.size).toBe('number');
      expect(typeof r.mtimeMs).toBe('number');
      // info 单读：目标文件只被整读一次，元信息复用同次 stat
      expect(readCountOf(readSpy, absOf('src/single.ts'))).toBe(1);
    } finally {
      readSpy.mockRestore();
    }
  });
});

describe('fs:writeFile 原子写与编码/行尾保留', () => {
  it('显式编码 + 行尾：按原编码落盘且 LF 归一为 CRLF，且不再整读嗅探', async () => {
    const readSpy = jest.spyOn(fs, 'readFile');
    try {
      const r = await workspaceRpc(
        makeProps('fs:writeFile', ['src/gbk.ts', '第一行\n第二行', 'gb18030', { lineEndings: 'CRLF' }]),
      );
      expect(r.ok).toBe(true);
      expect(r.encoding).toBe('gb18030');
      expect(r.lineEndings).toBe('CRLF');
      expect(typeof r.size).toBe('number');
      expect(typeof r.mtimeMs).toBe('number');
      // info 显式编码命中：写盘前不整读原文件嗅探编码
      expect(readCountOf(readSpy, absOf('src/gbk.ts'))).toBe(0);
      const buf = await fs.readFile(absOf('src/gbk.ts'));
      expect(iconv.decode(buf, 'gb18030')).toBe('第一行\r\n第二行');
      expect(buf.byteLength).toBe(r.size);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('未传编码：覆盖已有 UTF-8 BOM 文件时保留 BOM 与原编码', async () => {
    await fs.writeFile(absOf('src/bom.ts'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('old\n')]));
    const r = await workspaceRpc(makeProps('fs:writeFile', ['src/bom.ts', 'new\n']));
    expect(r.ok).toBe(true);
    const buf = await fs.readFile(absOf('src/bom.ts'));
    expect([...buf.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(buf.subarray(3).toString('utf8')).toBe('new\n');
  });
});
