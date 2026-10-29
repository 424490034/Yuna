/**
 * rendererTerminalBridge — 平台窗口终端桥（命令提示符 / 终端集成）
 *
 * 平台窗口的终端实例运行在渲染层 xterm 中（useTerminalIpc 注册），
 * 与 IDE 窗口的 pty 会话池是两套后端。终端域工具在平台窗口必须走本桥，
 * 才能保证「读到的终端」与「写命令的终端」都是用户正在看的那一个。
 */

import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { getTerminalIpcBridge } from '../../../agents/terminal/terminalIpcBridge';

/** 命令写入后等待终端回显/输出稳定的时长（毫秒） */
const RENDERER_WRITE_SETTLE_MS = 1_500;

/** 渲染层终端桥句柄 */
export interface RendererTerminalBridge {
  /** 写入命令并返回最新终端输出 */
  writeCommand: (command: string) => Promise<string>;
  /** 读取终端最新输出 */
  readOutput: () => Promise<string>;
}

/**
 * 创建渲染层终端桥（terminalKey 为渲染层注册键：终端会话标识 / 窗格标识）
 * @param win 调用方窗口（由 yunaWinId 解析）
 * @param terminalKey 渲染层终端注册键
 * @returns 桥句柄；terminalKey 为空时返回 null
 */
export function createRendererTerminalBridge(
  win: BrowserWindow | null,
  terminalKey: string | undefined,
): RendererTerminalBridge | null {
  const key = (terminalKey ?? '').trim();
  if (!win || win.isDestroyed() || key.length === 0) {
    return null;
  }
  /** 终端 IPC 桥单例（复用既有请求/响应与来源窗口校验） */
  const bridge = getTerminalIpcBridge();
  return {
    readOutput: async (): Promise<string> => {
      bridge.registerWindow(key, win);
      try {
        return await bridge.readOutput(key);
      } finally {
        bridge.unregisterWindow(key);
      }
    },
    writeCommand: async (command: string): Promise<string> => {
      bridge.registerWindow(key, win);
      try {
        await bridge.writeCommand(key, command);
        // info 等终端回显稳定后再读，避免读到命令前的旧缓冲
        await delay(RENDERER_WRITE_SETTLE_MS);
        return await bridge.readOutput(key);
      } finally {
        // info 释放 AI 写入期间的输入锁，避免用户终端被永久锁定
        bridge.unlock(key);
        bridge.unregisterWindow(key);
      }
    },
  };
}
