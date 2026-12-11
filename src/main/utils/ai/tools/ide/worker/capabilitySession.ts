// info 能力工具会话构造：独立设置实例（外置浏览器有头、桌面坐标安全上限）
// info 与常驻文件套件会话分离，避免能力侧设置影响既有工具的模型分档

import { mkdir, readdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

import { Settings } from '@oh-my-pi/pi-coding-agent';
// info relay 端点注入面（browser.relayUrl 运行时 override；探活命中后由能力处理器写入）
import { cfgBrowserRelayUrl } from '@oh-my-pi/pi-coding-agent/tools/browser/settings';

import type { CapabilityToolSession } from './capabilityToolTypes';

/** 桌面截屏坐标安全上限宽度（保证模型所见像素与指针坐标同坐标系） */
const CAPTURE_SAFE_MAX_WIDTH = 1280;

/** 桌面截屏坐标安全上限高度 */
const CAPTURE_SAFE_MAX_HEIGHT = 896;

/** 会话产物目录（工作区相对；与主进程溢出落盘同源，产物可经 artifact:// 引用回读） */
const ARTIFACT_REL_DIR = '.yuna/shell-output';

/** 浏览器截图产物目录（工作区相对；全分辨率原图可回溯，目录由上游按需创建） */
const BROWSER_SCREENSHOT_REL_DIR = '.yuna/browser-screenshots';

/** 浏览器截图产物目录绝对路径（仅计算不创建，保持不预建空目录的约定） */
export function capabilityBrowserScreenshotDir(cwd: string): string {
  return path.resolve(cwd, BROWSER_SCREENSHOT_REL_DIR);
}

/** 产物编号扫描结果（目录不可读时视为 -1） */
async function scanMaxArtifactId(dir: string): Promise<number> {
  try {
    const names = await readdir(dir);
    let max = -1;
    for (const name of names) {
      const matched = /^(\d+)\.[A-Za-z0-9_-]*\.log$/.exec(name);
      if (!matched) continue;
      const id = Number(matched[1]);
      if (Number.isSafeInteger(id) && id > max) max = id;
    }
    return max;
  } catch {
    return -1;
  }
}

/** 产物类型名清洗（与主进程产物命名规则一致） */
function sanitizeToolType(raw: string): string {
  const cleaned = (raw ?? '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'tool';
}

/**
 * 分配会话产物路径（长输出溢出的全文落盘位置）。
 * info 独占创建占位文件：主进程与本 worker 并发分配同一编号时不覆盖对方产物。
 */
async function allocateOutputArtifact(
  cwd: string,
  toolType: string,
): Promise<{ id: string; path: string }> {
  const dir = path.join(cwd, ARTIFACT_REL_DIR);
  await mkdir(dir, { recursive: true });
  const type = sanitizeToolType(toolType);
  let nextId = (await scanMaxArtifactId(dir)) + 1;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const id = String(nextId);
    nextId += 1;
    const filePath = path.join(dir, `${id}.${type}.log`);
    try {
      await writeFile(filePath, '', { flag: 'wx' });
      return { id, path: filePath };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
  }
  throw new Error('会话产物编号分配失败：目录内编号冲突过多');
}

/** 能力会话构造入参 */
export interface CapabilitySessionParams {
  /** 当前工作目录 */
  cwd: string;
  /** 会话键（桌面快照 sessionId 与浏览器标签归属依赖） */
  sessionKey: string;
  /** 活跃模型读取器（会话中途切换模型时实时生效；缺省表示无模型分档） */
  getActiveModel?: () => string | undefined;
  /** 外置浏览器登录态策略读取器 */
  getExternalBrowserMode?: () => 'auto' | 'dedicated';
}

/**
 * 构造能力工具会话
 * - 外置浏览器：有头窗口（用户可观察与人工接管），关闭 Tern/cmux 承载以确定性回落 Chromium
 * - 电脑操作：截屏尺寸固定为坐标安全上限，避免坐标与模型所见像素错位
 * - 产物分配：长输出溢出的全文落盘位置（可经 artifact:// 引用回读）
 */
export function createCapabilitySession(params: CapabilitySessionParams): CapabilityToolSession {
  const settings = Settings.isolated({
    'browser.headless': false,
    // info 外置引擎默认允许 relay；relayUrl 不写死——端点由能力处理器探活命中后经
    // setRelayEndpointUrl 注入（动态端口），settings 写死会让真实端口永远连不上
    'browser.relay': true,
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
    // info 浏览器截图产物目录（保存全分辨率原图；目录由上游按需创建，不预建空目录）
    browserScreenshotDir: capabilityBrowserScreenshotDir(params.cwd),
    // info 活跃模型实时读取（与常驻会话共享同一份可变模型状态，不取创建时快照）
    getActiveModelString: () => params.getActiveModel?.(),
    // info 登录态策略实时读取（设置页切换后下一轮调用生效）
    getExternalBrowserMode: () => params.getExternalBrowserMode?.() ?? 'auto',
    // info relay 端点注入（探活命中后调用；运行时 override 层，不持久化、不落用户配置）
    setRelayEndpointUrl: (url: string) => {
      cfgBrowserRelayUrl.override(settings, url);
    },
    allocateOutputArtifact: (toolType: string) =>
      allocateOutputArtifact(params.cwd, toolType),
  };
}
