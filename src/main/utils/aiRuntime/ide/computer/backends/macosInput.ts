// info macOS 输入注入与会话探测：通过 cliclick 真实注入指针与键盘事件
// info cliclick 缺失或动作不受支持时明确失败，不静默降级或伪造成功

import { commandFailure, isMissingCommand, type CommandRunner } from '../commandRunner';
import { DesktopError } from '../errors';
import type { DesktopInputAction, InputWorkerResult } from '../inputActions';
import { normalizeKeyName } from '../inputKeys';
import { MAC_SESSION_JXA } from '../scripts/macos';
import type { DesktopScreenState } from '../types';

/** 输入注入权限与工具状态 */
export type MacInputStatus = 'granted' | 'denied' | 'unavailable';

/** 输入工具安装提示 */
const TOOL_HINT = '请通过 Homebrew 安装 cliclick 并授予辅助功能权限后重试；不会伪造输入。';

/** 辅助功能授权提示 */
const ACCESS_HINT = '请在系统设置 → 隐私与安全性 → 辅助功能中授予本应用权限后重试。';

/** 输入注入器接口 */
export interface MacInputInjector {
  /** 执行单个输入动作 */
  inject(action: DesktopInputAction): Promise<InputWorkerResult>;
}

/** cliclick 输入注入器选项 */
export interface CliclickInputInjectorOptions {
  /** 命令执行器 */
  runner: CommandRunner;
}

/** 探测 cliclick 是否可用 */
export async function probeMacInputTool(runner: CommandRunner): Promise<boolean> {
  const result = await runner.run('which', ['cliclick']);
  return result.exitCode === 0 && !result.spawnError;
}

/** 修饰键映射 */
const MODIFIER_MAP: Record<string, string> = {
  ctrl: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  meta: 'cmd',
  cmd: 'cmd',
  command: 'cmd',
  option: 'alt',
  control: 'ctrl',
};

/** 命名键映射 */
const NAMED_KEY_MAP: Record<string, string> = {
  enter: 'return',
  return: 'return',
  escape: 'esc',
  esc: 'esc',
  space: 'space',
  tab: 'tab',
  backspace: 'delete',
  delete: 'fwd-delete',
  arrowleft: 'arrow-left',
  left: 'arrow-left',
  arrowright: 'arrow-right',
  right: 'arrow-right',
  arrowup: 'arrow-up',
  up: 'arrow-up',
  arrowdown: 'arrow-down',
  down: 'arrow-down',
  pageup: 'page-up',
  pagedown: 'page-down',
  home: 'home',
  end: 'end',
};

/** 解析单个按键为 cliclick 片段 */
function toKeyFragment(raw: string): { command: string; modifier: boolean } {
  const key = normalizeKeyName(raw);
  const modifier = MODIFIER_MAP[key];
  if (modifier) {
    return { command: modifier, modifier: true };
  }
  if (Object.hasOwn(NAMED_KEY_MAP, key)) {
    return { command: `kp:${NAMED_KEY_MAP[key]}`, modifier: false };
  }
  if (/^f([1-9]|1[0-6])$/.test(key)) {
    return { command: `kp:${key}`, modifier: false };
  }
  if (Array.from(key).length === 1) {
    return { command: `t:${key}`, modifier: false };
  }
  throw new DesktopError(
    'INPUT_FAILED',
    `cliclick 不支持按键 "${raw}"`,
    '请改用受支持的命名键、功能键或单字符按键。',
  );
}

/** 解析修饰键列表 */
function modifierList(modifiers: string[]): string[] {
  const mapped: string[] = [];
  for (const raw of modifiers) {
    const fragment = toKeyFragment(raw);
    if (!fragment.modifier) {
      throw new DesktopError(
        'INPUT_FAILED',
        `"${raw}" 不是修饰键`,
        '修饰键仅支持 ctrl/shift/alt/cmd。',
      );
    }
    mapped.push(fragment.command);
  }
  return mapped;
}

/** 构造 cliclick 参数 */
export function buildCliclickArgs(action: DesktopInputAction): string[] {
  if (action.kind === 'move') {
    return [`m:${action.x},${action.y}`];
  }
  if (action.kind === 'click') {
    const button = action.button ?? 'left';
    if (button === 'middle') {
      throw new DesktopError(
        'INPUT_FAILED',
        'cliclick 不支持中键点击',
        '请改用左键或右键，或安装支持中键的输入后端。',
      );
    }
    if (button === 'right') {
      return action.clicks === 2
        ? [`rc:${action.x},${action.y}`, 'w:100', `rc:${action.x},${action.y}`]
        : [`rc:${action.x},${action.y}`];
    }
    return [action.clicks === 2 ? `dc:${action.x},${action.y}` : `c:${action.x},${action.y}`];
  }
  if (action.kind === 'type') {
    return [`t:${action.text}`];
  }
  if (action.kind === 'press') {
    const modifiers = modifierList(action.modifiers ?? []);
    const key = toKeyFragment(action.key);
    return [
      ...(modifiers.length > 0 ? [`kd:${modifiers.join(',')}`] : []),
      key.command,
      ...(modifiers.length > 0 ? [`ku:${modifiers.join(',')}`] : []),
    ];
  }
  if (action.kind === 'shortcut') {
    const fragments = action.keys.map((key) => toKeyFragment(key));
    const modifiers = fragments
      .filter((item) => item.modifier)
      .map((item) => item.command);
    const mains = fragments.filter((item) => !item.modifier);
    if (mains.length === 0) {
      throw new DesktopError('INPUT_FAILED', '快捷键需要至少一个非修饰键', '请补充主键后重试。');
    }
    return [
      ...(modifiers.length > 0 ? [`kd:${modifiers.join(',')}`] : []),
      ...mains.map((item) => item.command),
      ...(modifiers.length > 0 ? [`ku:${modifiers.join(',')}`] : []),
    ];
  }
  if (action.kind === 'drag') {
    const button = action.button ?? 'left';
    if (button !== 'left') {
      throw new DesktopError(
        'INPUT_FAILED',
        'cliclick 仅支持左键拖拽',
        '请改用左键拖拽，或安装支持其他按键拖拽的输入后端。',
      );
    }
    return [
      `dd:${action.fromX},${action.fromY}`,
      `dm:${action.toX},${action.toY}`,
      `du:${action.toX},${action.toY}`,
    ];
  }
  throw new DesktopError(
    'INPUT_FAILED',
    'cliclick 不支持滚动动作',
    '滚动需要原生 CGEvent 后端；当前仅支持移动、点击、输入、按键与左键拖拽。',
  );
}

/** 汇总注入结果 */
function summarize(action: DesktopInputAction): InputWorkerResult {
  if (action.kind === 'type') {
    return { kind: 'type', characters: Array.from(action.text).length };
  }
  if (action.kind === 'move' || action.kind === 'click') {
    return { kind: action.kind, x: action.x, y: action.y };
  }
  if (action.kind === 'drag') {
    return { kind: 'drag', x: action.toX, y: action.toY };
  }
  return { kind: action.kind };
}

/** cliclick 输入注入器 */
export class CliclickInputInjector implements MacInputInjector {
  /** 命令执行器 */
  readonly #runner: CommandRunner;

  constructor(options: CliclickInputInjectorOptions) {
    this.#runner = options.runner;
  }

  /** 执行输入动作 */
  async inject(action: DesktopInputAction): Promise<InputWorkerResult> {
    const result = await this.#runner.run('cliclick', buildCliclickArgs(action));
    if (isMissingCommand(result)) {
      throw new DesktopError('INPUT_FAILED', 'macOS 输入注入需要 cliclick', TOOL_HINT);
    }
    if (result.exitCode !== 0 || result.spawnError) {
      throw commandFailure(result, 'cliclick 输入注入失败', ACCESS_HINT);
    }
    return summarize(action);
  }
}

/** 解析 macOS 会话状态 */
export function parseMacSessionState(raw: unknown): DesktopScreenState {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const boolOrNull = (value: unknown): boolean | null =>
    value === true || value === false ? value : null;
  const numberOrNull = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  return {
    sessionId: numberOrNull(record.sessionId),
    sessionActive: boolOrNull(record.sessionActive),
    screenLocked: boolOrNull(record.screenLocked),
    secureDesktop: boolOrNull(record.secureDesktop),
    inputDesktopName:
      typeof record.inputDesktopName === 'string' ? record.inputDesktopName : null,
    inputDesktopError: numberOrNull(record.inputDesktopError),
    foregroundHandle: numberOrNull(record.foregroundHandle),
  };
}

/** 读取 macOS 会话状态 */
export async function readMacSessionState(
  runner: CommandRunner,
): Promise<DesktopScreenState> {
  const result = await runner.run('osascript', ['-l', 'JavaScript', '-e', MAC_SESSION_JXA]);
  if (result.spawnError || result.exitCode !== 0) {
    throw commandFailure(result, 'macOS 会话状态读取失败', ACCESS_HINT);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout.trim());
  } catch {
    throw new DesktopError(
      'PROBE_FAILED',
      'macOS 会话状态输出不是有效 JSON',
      '请确认 osascript 可执行后重试。',
    );
  }
  return parseMacSessionState(parsed);
}
