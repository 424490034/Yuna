// info 能力工具会话构造：独立设置实例（外置浏览器有头、桌面坐标安全上限）
// info 与常驻文件套件会话分离，避免能力侧设置影响既有工具的模型分档

import { Settings } from '@oh-my-pi/pi-coding-agent';

import type { CapabilityToolSession } from './capabilityToolTypes';

/** 桌面截屏坐标安全上限宽度（保证模型所见像素与指针坐标同坐标系） */
const CAPTURE_SAFE_MAX_WIDTH = 1280;

/** 桌面截屏坐标安全上限高度 */
const CAPTURE_SAFE_MAX_HEIGHT = 896;

/** 能力会话构造入参 */
export interface CapabilitySessionParams {
  /** 当前工作目录 */
  cwd: string;
  /** 会话键（桌面快照 sessionId 与浏览器标签归属依赖） */
  sessionKey: string;
  /** 活跃模型名 */
  activeModel?: string;
}

/**
 * 构造能力工具会话
 * - 外置浏览器：有头窗口（用户可观察与人工接管），关闭 Tern/cmux 承载以确定性回落 Chromium
 * - 电脑操作：截屏尺寸固定为坐标安全上限，避免坐标与模型所见像素错位
 */
export function createCapabilitySession(params: CapabilitySessionParams): CapabilityToolSession {
  const settings = Settings.isolated({
    'browser.headless': false,
    'browser.tern': false,
    'browser.cmux': false,
    'computer.enabled': true,
    'computer.maxWidth': CAPTURE_SAFE_MAX_WIDTH,
    'computer.maxHeight': CAPTURE_SAFE_MAX_HEIGHT,
  });
  return {
    cwd: params.cwd,
    hasUI: false,
    settings,
    getSessionFile: () => null,
    getSessionSpawns: () => null,
    getSessionId: () => params.sessionKey,
    getActiveModelString: () => params.activeModel,
  };
}
