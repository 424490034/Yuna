// info 桌面剪贴板读写：统一由本地后端实现，读取限长、写入只回字符数，避免原文泄露
// info 仅 Windows 原生支持；其它平台明确拒绝并给出替代路径，不回退为空结果

import { DesktopError } from './errors';
import {
  createWindowsPowerShellRunner,
  parsePowerShellJson,
  type PowerShellRunner,
} from './powershell';

/** 剪贴板读取结果 */
export interface DesktopClipboardRead {
  /** 读取到的文本 */
  text: string;
  /** 是否因超过上限被截断 */
  truncated: boolean;
  /** 原始字符数 */
  length: number;
}

/** 剪贴板写入结果 */
export interface DesktopClipboardWrite {
  /** 写入字符数，不回显原文 */
  characters: number;
}

/** 桌面剪贴板接口 */
export interface DesktopClipboard {
  /** 读取文本剪贴板 */
  read(): Promise<DesktopClipboardRead>;
  /** 写入文本剪贴板 */
  write(text: string): Promise<DesktopClipboardWrite>;
}

/** 读取上限（字符） */
export const CLIPBOARD_READ_MAX_CHARS = 64 * 1024;

/** 读取脚本：整段文本输出为 JSON，避免换行被拆成数组 */
const READ_SCRIPT = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '$text = Get-Clipboard -Raw',
  '[ordered]@{ ok = $true; text = $text } | ConvertTo-Json -Compress',
].join('\n');

/** 构造写入脚本，文本以 Base64 传入，避免引号与换行破坏脚本 */
function buildWriteScript(text: string): string {
  const base64 = Buffer.from(text, 'utf8').toString('base64');
  return [
    `$text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64}'))`,
    'Set-Clipboard -Value $text',
    '[ordered]@{ ok = $true; length = $text.Length } | ConvertTo-Json -Compress',
  ].join('\n');
}

/** Windows 剪贴板实现 */
class WindowsClipboard implements DesktopClipboard {
  /** PowerShell 执行器 */
  readonly #runner: PowerShellRunner;

  constructor(runner: PowerShellRunner) {
    this.#runner = runner;
  }

  /** 读取文本并按上限截断 */
  async read(): Promise<DesktopClipboardRead> {
    const result = await this.#runner.run(READ_SCRIPT, 10_000);
    const parsed = parsePowerShellJson<{ ok?: boolean; text?: string | null }>(result);
    const text = typeof parsed.text === 'string' ? parsed.text : '';
    const truncated = text.length > CLIPBOARD_READ_MAX_CHARS;
    return {
      text: truncated ? text.slice(0, CLIPBOARD_READ_MAX_CHARS) : text,
      truncated,
      length: text.length,
    };
  }

  /** 写入文本，只返回字符数 */
  async write(text: string): Promise<DesktopClipboardWrite> {
    const result = await this.#runner.run(buildWriteScript(text), 10_000);
    const parsed = parsePowerShellJson<{ ok?: boolean; length?: number }>(result);
    if (parsed.ok !== true) {
      throw new DesktopError(
        'INPUT_FAILED',
        '剪贴板写入失败',
        '确认当前会话处于可交互桌面且剪贴板未被其它程序占用。',
      );
    }
    return {
      characters: typeof parsed.length === 'number' ? parsed.length : text.length,
    };
  }
}

/** 创建桌面剪贴板；非 Windows 明确拒绝 */
export function createDesktopClipboard(
  options: { platform?: NodeJS.Platform; runner?: PowerShellRunner } = {},
): DesktopClipboard {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') {
    return {
      read: async () => {
        throw new DesktopError(
          'UNSUPPORTED_PLATFORM',
          `当前平台 ${platform} 尚未接入桌面剪贴板读取`,
          '请在 Windows 桌面使用剪贴板动作，或在其它平台通过真实输入复制粘贴。',
        );
      },
      write: async () => {
        throw new DesktopError(
          'UNSUPPORTED_PLATFORM',
          `当前平台 ${platform} 尚未接入桌面剪贴板写入`,
          '请在 Windows 桌面使用剪贴板动作，或在其它平台通过真实输入复制粘贴。',
        );
      },
    };
  }
  return new WindowsClipboard(options.runner ?? createWindowsPowerShellRunner());
}
