/** 截图本地化：系统临时路径复制进工作区并改写结果文本/details，兼容清理旧版遗留目录 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  CAPTURE_REL_DIR,
  LEGACY_CAPTURE_REL_DIR,
  cleanupCaptures,
  cleanupLegacyCaptures,
  relocateCaptures,
} from '../captureLocalizer';

/** 能力结果最小形状（测试断言用） */
interface ResultLike {
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  details: { screenshots: Array<{ path: string; width: number; height: number; target: string }> };
}

/** 构造外部临时截图文件 */
function makeOutsideScreenshot(): { dir: string; file: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'yuna-shot-src-'));
  const file = path.join(dir, 'capture-1.png');
  writeFileSync(file, Buffer.from([1, 2, 3]));
  return { dir, file };
}

it('截图复制进工作区并改写文本与 details 路径', async () => {
  const workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-shot-ws-'));
  const { dir, file } = makeOutsideScreenshot();
  const details = {
    code: '',
    readOnly: true,
    screenshots: [{ path: file, width: 10, height: 10, target: 'desktop' }],
  };
  const result: ResultLike = {
    content: [
      { type: 'text', text: `screenshot desktop 10×10 → ${file}` },
      { type: 'image', data: 'abc', mimeType: 'image/png' },
      { type: 'text', text: JSON.stringify(details, null, 2) },
    ],
    details,
  };
  try {
    const next = (await relocateCaptures(result, {
      workspaceRoot,
      threadId: 'thread/1',
    })) as ResultLike;
    const dest = path.join(
      workspaceRoot,
      ...CAPTURE_REL_DIR.split('/'),
      'thread_1',
      'capture-1.png',
    );
    expect(existsSync(dest)).toBe(true);
    expect(next.details.screenshots[0].path).toBe(dest);
    expect(next.content[0].text).toContain(dest);
    const detailsJson = JSON.parse(next.content[2].text ?? '{}') as {
      screenshots: Array<{ path: string }>;
    };
    expect(detailsJson.screenshots[0].path).toBe(dest);
    expect(next.content[1]).toEqual({ type: 'image', data: 'abc', mimeType: 'image/png' });
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

it('截图已位于工作区内时保持原样', async () => {
  const workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-shot-ws-'));
  const inside = path.join(workspaceRoot, 'shot.png');
  writeFileSync(inside, Buffer.from([4, 5]));
  const result: ResultLike = {
    content: [{ type: 'text', text: inside }],
    details: { screenshots: [{ path: inside, width: 1, height: 1, target: 'desktop' }] },
  };
  try {
    const next = (await relocateCaptures(result, {
      workspaceRoot,
      threadId: 't1',
    })) as ResultLike;
    expect(next.details.screenshots[0].path).toBe(inside);
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
  }
});

it('无工作区时不复制', async () => {
  const { dir, file } = makeOutsideScreenshot();
  const result: ResultLike = {
    content: [{ type: 'text', text: file }],
    details: { screenshots: [{ path: file, width: 1, height: 1, target: 'desktop' }] },
  };
  try {
    const next = (await relocateCaptures(result, { threadId: 't1' })) as ResultLike;
    expect(next.details.screenshots[0].path).toBe(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('每轮结束清理 thread 目录', async () => {
  const workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-shot-ws-'));
  const { dir, file } = makeOutsideScreenshot();
  const result: ResultLike = {
    content: [{ type: 'text', text: file }],
    details: { screenshots: [{ path: file, width: 1, height: 1, target: 'desktop' }] },
  };
  try {
    await relocateCaptures(result, { workspaceRoot, threadId: 'thread-2' });
    const threadDir = path.join(workspaceRoot, ...CAPTURE_REL_DIR.split('/'), 'thread-2');
    expect(existsSync(threadDir)).toBe(true);
    await cleanupCaptures(workspaceRoot, 'thread-2');
    expect(existsSync(threadDir)).toBe(false);
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

it('首次清理旧版截图根目录', async () => {
  const workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-shot-ws-'));
  const legacyDir = path.join(workspaceRoot, ...LEGACY_CAPTURE_REL_DIR.split('/'));
  try {
    mkdirSync(legacyDir, { recursive: true });
    writeFileSync(path.join(legacyDir, 'old.png'), Buffer.from([9]));
    await cleanupLegacyCaptures(workspaceRoot);
    expect(existsSync(legacyDir)).toBe(false);
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
  }
});
