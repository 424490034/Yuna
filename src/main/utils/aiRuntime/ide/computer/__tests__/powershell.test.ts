/**
 * @jest-environment node
 */
// info PowerShell 桥用例：命令编码、JSON 提取与失败提示

import { DesktopError } from '../errors';
import { encodePowerShellCommand, parsePowerShellJson } from '../powershell';

/** 构造结果 */
function resultOf(overrides: {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  timedOut?: boolean;
}) {
  return {
    stdout: overrides.stdout ?? '',
    stderr: overrides.stderr ?? '',
    exitCode: overrides.exitCode ?? 0,
    timedOut: overrides.timedOut ?? false,
  };
}

describe('encodePowerShellCommand', () => {
  it('使用 UTF-16LE Base64 编码，中文脚本可还原', () => {
    const script = "Write-Output '中文 ✔'";
    const encoded = encodePowerShellCommand(script);
    const decoded = Buffer.from(encoded, 'base64').toString('utf16le');
    expect(decoded).toBe(script);
  });
});

describe('parsePowerShellJson', () => {
  it('忽略进度噪声并解析 JSON', () => {
    const parsed = parsePowerShellJson<{ ok: boolean }>(
      resultOf({ stdout: '噪音\n{"ok":true}\n尾部' }),
    );
    expect(parsed).toEqual({ ok: true });
  });

  it('超时明确报错', () => {
    try {
      parsePowerShellJson(resultOf({ timedOut: true }));
      throw new Error('未按预期报错');
    } catch (error) {
      const desktopError = error as DesktopError;
      expect(desktopError.code).toBe('PROBE_FAILED');
      expect(desktopError.message).toContain('超时');
    }
  });

  it('无 JSON 输出时携带错误摘要且不伪造结果', () => {
    try {
      parsePowerShellJson(
        resultOf({ stdout: 'not-json', stderr: '访问被拒绝', exitCode: 1 }),
      );
      throw new Error('未按预期报错');
    } catch (error) {
      const desktopError = error as DesktopError;
      expect(desktopError.code).toBe('PROBE_FAILED');
      expect(desktopError.message).toContain('访问被拒绝');
      expect(desktopError.hint).toContain('PowerShell');
    }
  });
});
