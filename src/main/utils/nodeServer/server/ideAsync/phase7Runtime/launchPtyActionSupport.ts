/**
 * 启动域 PTY 动作共享支持 — 依赖定义、会话归属校验与默认值读取。
 */

import type { TerminalPtyService } from '../../../../aiRuntime/ide/launch/terminalPtyServiceCore';
import type { TerminalPtySessionSnapshot } from '../../../../aiRuntime/ide/launch/terminalPtyServiceTypes';
import { BUILTIN_TERMINAL_PROVIDER_SPECS } from '../../../../aiRuntime/ide/launch/terminalLaunchSpecs';
import { PTY_DEFAULT_OWNER, PTY_MAX_SESSIONS, assertPtyOwner } from './launchPtyInput';
import { Phase7RuntimeDomainError } from './types';

/** 默认允许的交互式 Shell 提供方标识 */
export const DEFAULT_PTY_PROVIDER_IDS: readonly string[] = [
  'powershell',
  'cmd',
  'bash',
  'zsh',
  'sh',
];

/** 默认允许的交互式 Shell 提供方规格 */
export const DEFAULT_PTY_PROVIDER_SPECS = BUILTIN_TERMINAL_PROVIDER_SPECS.filter((spec) =>
  DEFAULT_PTY_PROVIDER_IDS.includes(spec.id),
);

/** PTY 动作依赖 */
export interface LaunchPtyDependencies {
  /** 惰性获取 PTY 宿主服务 */
  getService: () => TerminalPtyService;
  /** 允许的提供方标识 */
  allowedProviders?: readonly string[];
  /** 最大并发会话数 */
  maxSessions?: number;
  /** 默认归属标识 */
  owner?: string;
}

/** 生效的依赖默认值 */
export interface LaunchPtyDefaults {
  /** 允许的提供方标识 */
  allowedProviders: readonly string[];
  /** 最大并发会话数 */
  maxSessions: number;
  /** 默认归属标识 */
  owner: string;
}

/** 读取生效的依赖默认值 */
export function readPtyDefaults(
  deps: LaunchPtyDependencies,
  builtinProviders: readonly string[],
): LaunchPtyDefaults {
  return {
    allowedProviders: deps.allowedProviders ?? builtinProviders,
    maxSessions: deps.maxSessions ?? PTY_MAX_SESSIONS,
    owner: deps.owner ?? PTY_DEFAULT_OWNER,
  };
}

/** 读取已存在且归属匹配的会话快照 */
export function requirePtySession(input: {
  service: TerminalPtyService;
  sessionId: string;
  owner: string;
}): TerminalPtySessionSnapshot {
  /** 会话快照 */
  const snapshot = input.service.status(input.sessionId);
  if (snapshot === null) {
    throw new Phase7RuntimeDomainError(
      'invalid-payload',
      `unknown pty session: ${input.sessionId}`,
    );
  }
  assertPtyOwner(snapshot, input.owner);
  return snapshot;
}
