// info 桌宠系统通知：收工/等待输入触发右下角通知窗，点击回到对应 ide 会话
// info 门禁三档：系统通知总开关 → 前台免打扰（ide 窗口聚焦时静默）→ 展示

import { BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { winNotification } from '../ElectronNotification';
import { aiLogger } from '../logger';
import { getPetSettingsStore } from './petSettingsStore';
import { isPetChatThreadId } from './petThreadConstants';
import { resolveAppAssetsRoot } from './petAssetPaths';

export { isPetChatThreadId };

/** 通知类别（收工 / 等待输入） */
export type PetNotifyKind = 'work-end' | 'waiting-input';

/** 通知来源内容（业务侧传入的原始文案与目标会话） */
export interface PetNotifySource {
  /** 标题（空时按类别取默认文案） */
  title: string;
  /** 正文（空时按类别取默认文案） */
  body: string;
  /** 目标会话线程 id（空时不提供点击跳转） */
  threadId: string;
  /** 收工是否成功（仅 work-end 使用；决定通知图标） */
  ok?: boolean;
}

/** 通知展示内容（已归一与截断） */
export interface PetNotifyContent {
  /** 展示标题 */
  title: string;
  /** 展示正文 */
  body: string;
}

/** 门禁所需设置字段（PetSettings 的结构子集） */
export interface PetNotifySettings {
  /** 系统通知总开关 */
  notificationsEnabled: boolean;
  /** 窗口聚焦时仍发系统通知 */
  notifyWhenFocused: boolean;
  /** 点击通知回会话开关（缺省视为开启） */
  clickToIde?: boolean;
}

/** 标题默认文案（按类别） */
const DEFAULT_TITLE: Record<PetNotifyKind, string> = {
  'work-end': '任务完成',
  'waiting-input': '等待你的输入',
};

/** 正文默认文案（按类别） */
const DEFAULT_BODY: Record<PetNotifyKind, string> = {
  'work-end': '已收工',
  'waiting-input': '需要你输入或确认',
};

/** 通知图标文件名（按语义） */
const NOTIFY_ICON_FILES = {
  done: 'notify-done.png',
  error: 'notify-error.png',
  question: 'notify-question.png',
} as const;

/** 通知图标语义 */
type NotifyIconKind = keyof typeof NOTIFY_ICON_FILES;

/** 取通知图标绝对路径（缺失/异常返回 undefined，回退应用图标） */
const resolveNotifyIcon = (kind: NotifyIconKind): string | undefined => {
  try {
    const file = path.join(resolveAppAssetsRoot(), 'pic', NOTIFY_ICON_FILES[kind]);
    return fs.existsSync(file) ? file : undefined;
  } catch {
    return undefined;
  }
};

/** 标题长度上限（超出追加省略号） */
const TITLE_MAX_LENGTH = 60;

/** 正文长度上限（超出追加省略号） */
const BODY_MAX_LENGTH = 160;

/** ide 宿主页面地址特征 */
const IDE_PAGE_MARKER = 'packages/ide/ide.html';

/** 归一文案：空白压缩 + 去首尾 + 超长截断 */
const normalizeText = (text: string, maxLength: number): string => {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength)}…`
    : normalized;
};

/**
 * 判定当前是否应发系统通知（纯函数）
 * 总开关关闭 → 不通知；前台免打扰开启（notifyWhenFocused=false）且 ide 聚焦 → 不通知
 * @param input 设置子集与 ide 是否专注
 * @returns 是否展示通知
 */
export function shouldNotifyPet(input: {
  /** 门禁设置 */
  settings: PetNotifySettings;
  /** ide 窗口当前是否聚焦 */
  focused: boolean;
}): boolean {
  const { settings, focused } = input;
  if (settings.notificationsEnabled === false) {
    return false;
  }
  if (settings.notifyWhenFocused === false && focused) {
    return false;
  }
  return true;
}

/**
 * 构造通知展示内容（纯函数）：空文案回退类别默认值，超长截断
 * @param kind 通知类别
 * @param source 原始文案
 * @returns 归一后的标题与正文
 */
export function buildPetNotifyPayload(
  kind: PetNotifyKind,
  source: Pick<PetNotifySource, 'title' | 'body'>,
): PetNotifyContent {
  const title = normalizeText(source.title, TITLE_MAX_LENGTH) || DEFAULT_TITLE[kind];
  const body = normalizeText(source.body, BODY_MAX_LENGTH) || DEFAULT_BODY[kind];
  return { title, body };
}

/**
 * 判定聚焦窗口是否为 ide 宿主窗口
 * 页面地址含 ide 特征即认定；地址读取异常时退化为「聚焦且可见」的保守判定
 * @param win 当前聚焦窗口（可为空）
 * @returns 是否为专注中的 ide 窗口
 */
const isFocusedIdeWindow = (win: BrowserWindow | null): boolean => {
  if (!win || win.isDestroyed()) {
    return false;
  }
  try {
    return win.webContents.getURL().includes(IDE_PAGE_MARKER);
  } catch {
    // info 地址不可读（窗口销毁竞态）时无法识别页面，按聚焦且可见保守静默
    try {
      return win.isFocused() && win.isVisible();
    } catch {
      return false;
    }
  }
};

/** 读取当前 ide 窗口是否聚焦（Electron 运行时异常按未聚焦处理） */
const readIdeFocused = (): boolean => {
  try {
    return isFocusedIdeWindow(BrowserWindow.getFocusedWindow());
  } catch (err) {
    aiLogger.warn(
      `[petNotify] 聚焦窗口读取失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
};

/** 点击通知回到会话（动态引入规避与桌宠窗口模块的循环依赖） */
const focusThreadFromNotification = (threadId: string): void => {
  void import('./petFocusThread')
    .then((mod) => mod.focusIdeThread(threadId))
    .catch((err: unknown) => {
      aiLogger.warn(
        `[petNotify] 通知点击跳转失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
};

/**
 * 展示桌宠系统通知（门禁 + 负载构造 + 点击回会话）
 * @param kind 通知类别
 * @param source 原始文案与目标会话
 * @returns 是否已展示（门禁拦截或异常时为 false）
 */
const showPetNotification = (kind: PetNotifyKind, source: PetNotifySource): boolean => {
  try {
    const settings = getPetSettingsStore().getSettings();
    if (!shouldNotifyPet({ settings, focused: readIdeFocused() })) {
      return false;
    }
    const content = buildPetNotifyPayload(kind, source);
    const threadId = source.threadId.trim();
    const clickable = settings.clickToIde !== false && threadId.length > 0;
    /** 通知图标语义（收工按成功/失败、等待输入用问号） */
    const iconKind: NotifyIconKind =
      kind === 'waiting-input' ? 'question' : source.ok === false ? 'error' : 'done';
    /** 图标路径（缺失回退应用图标） */
    const icon = resolveNotifyIcon(iconKind);
    winNotification({
      title: content.title,
      body: content.body,
      ...(icon ? { icon } : {}),
      ...(clickable
        ? {
            onClick: () => {
              focusThreadFromNotification(threadId);
            },
          }
        : {}),
    });
    return true;
  } catch (err) {
    aiLogger.warn(
      `[petNotify] 通知展示失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
};

/**
 * 收工系统通知
 * @param source 标题/正文/目标会话
 * @returns 是否已展示
 */
export function notifyPetWorkEnd(source: PetNotifySource): boolean {
  return showPetNotification('work-end', source);
}

/**
 * 等待输入系统通知
 * @param source 标题/正文/目标会话
 * @returns 是否已展示
 */
export function notifyPetWaitingInput(source: PetNotifySource): boolean {
  return showPetNotification('waiting-input', source);
}
