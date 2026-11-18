/**
 * @jest-environment node
 */
// info 桌面剪贴板独立用例：读写、64K 截断、非 Windows 拒绝与可选真机开关
// info 真机用例默认跳过；设置 YUAN_OMP_CLIPBOARD_REAL_ACCEPT=1 且处于 Windows 时执行

import {
  CLIPBOARD_READ_MAX_CHARS,
  createDesktopClipboard,
} from '../clipboard';
import { DesktopError } from '../errors';
import type { PowerShellResult, PowerShellRunner } from '../powershell';

/** 构造 PowerShell 结果 */
function resultOf(value: unknown): PowerShellResult {
  return { stdout: JSON.stringify(value), stderr: '', exitCode: 0, timedOut: false };
}

/** 构造按队列回执的假执行器 */
function makeRunner(replies: PowerShellResult[]): PowerShellRunner & {
  run: jest.Mock<Promise<PowerShellResult>, [string, number]>;
} {
  const queue = [...replies];
  const run = jest.fn<Promise<PowerShellResult>, [string, number]>(
    async (_script: string, _timeoutMs: number) => {
      const next = queue.shift();
      if (!next) {
        throw new Error('缺少脚本回执');
      }
      return next;
    },
  );
  return { run };
}

describe('桌面剪贴板', () => {
  it('读取未超限文本并返回真实字符数', async () => {
    const runner = makeRunner([resultOf({ ok: true, text: '剪贴板内容' })]);
    const clipboard = createDesktopClipboard({ platform: 'win32', runner });
    await expect(clipboard.read()).resolves.toEqual({
      text: '剪贴板内容',
      truncated: false,
      length: 5,
    });
    expect(runner.run).toHaveBeenCalledTimes(1);
  });

  it('读取超过 64K 时按上限截断且保留原始长度', async () => {
    const text = 'a'.repeat(CLIPBOARD_READ_MAX_CHARS + 10);
    const runner = makeRunner([resultOf({ ok: true, text })]);
    const clipboard = createDesktopClipboard({ platform: 'win32', runner });
    const read = await clipboard.read();
    expect(read.text).toHaveLength(CLIPBOARD_READ_MAX_CHARS);
    expect(read.truncated).toBe(true);
    expect(read.length).toBe(text.length);
  });

  it('写入只返回字符数，文本以 Base64 进入脚本', async () => {
    const runner = makeRunner([resultOf({ ok: true, length: 4 })]);
    const clipboard = createDesktopClipboard({ platform: 'win32', runner });
    await expect(clipboard.write('私有内容')).resolves.toEqual({ characters: 4 });
    const script = runner.run.mock.calls[0]?.[0] ?? '';
    expect(script).toContain(Buffer.from('私有内容', 'utf8').toString('base64'));
    expect(script).not.toContain('私有内容');
  });

  it('写入被拒时返回 INPUT_FAILED 且不回显原文', async () => {
    const runner = makeRunner([resultOf({ ok: false })]);
    const clipboard = createDesktopClipboard({ platform: 'win32', runner });
    try {
      await clipboard.write('敏感文本');
      throw new Error('未按预期报错');
    } catch (error) {
      const desktopError = error as DesktopError;
      expect(desktopError.code).toBe('INPUT_FAILED');
      expect(desktopError.message).not.toContain('敏感文本');
    }
  });

  it('非 Windows 平台读写均明确拒绝', async () => {
    const clipboard = createDesktopClipboard({ platform: 'darwin' });
    await expect(clipboard.read()).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
    });
    await expect(clipboard.write('x')).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
    });
  });
});

/** 是否执行真机剪贴板验收 */
const REAL_ACCEPT =
  process.env.YUAN_OMP_CLIPBOARD_REAL_ACCEPT === '1' && process.platform === 'win32';

/** 真机用例入口 */
const realIt = REAL_ACCEPT ? it : it.skip;

describe('桌面剪贴板真机读写', () => {
  realIt(
    '写入后读回一致并恢复原文本',
    async () => {
      const clipboard = createDesktopClipboard();
      const original = await clipboard.read();
      const marker = `OMPCLIP${Date.now()}`;
      try {
        await clipboard.write(marker);
        const read = await clipboard.read();
        expect(read.text).toBe(marker);
        expect(read.length).toBe(marker.length);
      } finally {
        // info 原文本未超限时恢复，避免污染用户剪贴板
        if (!original.truncated) {
          await clipboard.write(original.text);
        }
      }
    },
    30_000,
  );
});
