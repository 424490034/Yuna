// info Super-agent 状态目录解析：与 IDE 用户数据目录同源，独立子目录存放领域库
// info 单独成文件，避免纯逻辑模块（runtimeCore）被 electron 依赖污染

import { app } from 'electron';
import { join } from 'node:path';

/** 状态目录名（位于用户数据目录下） */
export const SUPERAGENT_STATE_DIR_NAME = 'super-agent';

/**
 * 解析 Super-agent 状态目录绝对路径。
 * 非 Electron 环境或路径不可用时返回 undefined（调用方据此降级为跳过）。
 * @returns 状态目录；不可用返回 undefined
 */
export function resolveSuperAgentStateDir(): string | undefined {
  try {
    const base = app?.getPath?.('userData');
    return base ? join(base, SUPERAGENT_STATE_DIR_NAME) : undefined;
  } catch {
    return undefined;
  }
}
