import path from 'node:path';
import { dialog } from 'electron';
import {
  getYunaWindowById,
  getYunaWindowSurfaceById,
} from '../../../routerWin/ide/yunaAppWindow';
import {
  readWorkspaceSnapshotV2,
  writeWorkspaceSnapshotV2,
  folderIdentityOf,
  type IdeWorkspaceSnapshotV2,
} from './workspaceSnapshot';
import { readIdeSettingsFromDisk, readWorkspaceSettingsFromDisk } from './settingsRpc';
import type { WindowRootEntry } from './workspaceWindowRoots';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../types/ide/workspaceFolders';
import { resolveInRoot } from './workspacePath';
// info 虚拟附件路径解析（附件实体在 userData 附件目录，不落在工作区内）
import { getYunaAttachmentDir, resolveYunaAttachmentAbsPath } from './yunaImageAttachmentCore';

/** 读取快照（V2 语义：含 refsByProject 与 untitledConfigPath，V1 脏数据自动兜底） */
export const readSnapshot = readWorkspaceSnapshotV2;

/** 写入快照（canonical 化见 workspaceSnapshot） */
export const writeSnapshot = writeWorkspaceSnapshotV2;

/** RPC 请求动作 → 参数元组 */
export type IdeWorkspaceRpcReq = {
  action?: string;
  args?: unknown[];
};

/** RPC 响应（各 action 自有形状；readTextPreview 等历史契约无 ok 字段故可选） */
export type IdeWorkspaceRpcResp = {
  ok?: boolean;
  canceled?: boolean;
  error?: string;
  [key: string]: unknown;
};

/** 单次请求的共享上下文（进入动作分发前一次性解析） */
export type WorkspaceRpcCtx = {
  /** 动作名 */
  action: string;
  /** 动作参数元组 */
  args: unknown[];
  /** 调用窗口身份（空串表示 legacy 全局调用） */
  yunaWinId: string;
  /** 当前窗口工作区主根 */
  root: string | null;
  /** 当前窗口 folder 列表（主项目 + 参考项目） */
  folders: YunaFolder[];
  /** 调用方窗口根注册表条目 */
  winRootEntry: WindowRootEntry | undefined;
  /** 进入分发前的快照（与 actions 内读取的快照同口径） */
  snapshot: IdeWorkspaceSnapshotV2;
};

/** 单个动作处理器（同步/异步均允许） */
export type WorkspaceActionHandler = (
  ctx: WorkspaceRpcCtx,
) => IdeWorkspaceRpcResp | Promise<IdeWorkspaceRpcResp>;

/** 动作名 → 处理器映射表 */
export type WorkspaceHandlerMap = Record<string, WorkspaceActionHandler>;

/** 读取动作入参（args 元组按位解构） */
export function argAt(args: unknown[] | undefined, index: number): unknown {
  return Array.isArray(args) ? args[index] : undefined;
}

/** 将未知值收窄为字符串（非法回退空串） */
export function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 将未知值收窄为对象（非法回退空对象） */
export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** 从通道 options 对象读取可选 rootKey（缺省/空值一律视为主项目，保证旧调用零改动） */
export function rootKeyFromOptions(options: unknown): string {
  const rec = asRecord(options);
  return typeof rec.rootKey === 'string' && rec.rootKey ? rec.rootKey : MAIN_ROOT_KEY;
}

/**
 * 写类通道从 args 元组提取 options（防参数错位绕过门禁）：
 * 约定 options 是最后一个对象参数（末位优先），其余为位置参数。
 * 旧调用（无 options）返回 undefined → 视为主项目，零改动兼容。
 */
export function writeOptionsFromArgs(args: unknown[]): unknown {
  for (let i = args.length - 1; i >= 0; i -= 1) {
    const candidate = args[i];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/** 按键定位 folder；未命中返回 null */
export function folderByKey(folders: YunaFolder[], rootKey: string): YunaFolder | null {
  return folders.find((f) => f.rootKey === rootKey) ?? null;
}

/** 读取「允许编辑参考项目」设置（agent.referencesEditable，缺省开启；磁盘直读防跨 chunk 实例缓存失联） */
export function isReferencesEditable(): boolean {
  const stored = readIdeSettingsFromDisk();
  const agent = stored?.agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
    return true;
  }
  return (agent as Record<string, unknown>).referencesEditable !== false;
}

/** 参考项目写门禁：主项目放行；参考项目按设置放行，默认拒绝（对 agent 语义无开关） */
export function assertFolderWritable(folder: YunaFolder): string | null {
  if (folder.kind === 'main') {
    return null;
  }
  return isReferencesEditable() ? null : 'path-readonly';
}

/** 通道目标解析结果：命中 folder + 沙箱内绝对路径 */
export type ChannelTarget = { folder: YunaFolder; abs: string };

/**
 * 解析通道目标：按 rootKey 定位 folder 并将相对路径解析到其根内；folder 不存在或越界返回 null。
 * 虚拟附件路径（.yuna/ide-attachments/，实体在 userData/yuna-ide-attachments）优先命中附件存储，
 * 保证已发送消息里的图片/音视频在预览、元信息与字节读取通道上可读。
 */
export function resolveChannelTarget(
  folders: YunaFolder[],
  rootKey: string,
  rel: string,
): ChannelTarget | null {
  const folder = folderByKey(folders, rootKey);
  if (!folder) {
    return null;
  }
  const attachmentAbs = resolveYunaAttachmentAbsPath(getYunaAttachmentDir(), rel);
  if (attachmentAbs) {
    return { folder, abs: attachmentAbs };
  }
  const abs = resolveInRoot(folder.absPath, rel);
  if (!abs) {
    return null;
  }
  return { folder, abs };
}

/**
 * 解析工作区相对路径或虚拟附件路径为绝对路径（系统级打开/定位等动作共用）。
 * 虚拟附件（.yuna/ide-attachments/）实体在 userData 附件目录；其余按工作区根沙箱解析。
 */
export function resolveWorkspaceOrAttachmentAbs(root: string | null, rel: string): string | null {
  const attachmentAbs = resolveYunaAttachmentAbsPath(getYunaAttachmentDir(), rel);
  if (attachmentAbs) {
    return attachmentAbs;
  }
  return root ? resolveInRoot(root, rel) : null;
}

/** LSP 查询根解析结果：归属键 + 该根绝对路径 */
export type LspQueryRoot = { rootKey: string; absPath: string };

/**
 * 解析 LSP 查询目标根：rootKey 命中 folder 时用该 folder（参考项目跳转/hover 场景），
 * 否则回落当前窗口主根。均不可用返回 null。
 */
export function resolveLspQueryRoot(
  folders: YunaFolder[],
  root: string | null,
  rootKey: string,
): LspQueryRoot | null {
  if (rootKey && rootKey !== MAIN_ROOT_KEY) {
    const folder = folderByKey(folders, rootKey);
    return folder ? { rootKey: folder.rootKey, absPath: folder.absPath } : null;
  }
  return root ? { rootKey: MAIN_ROOT_KEY, absPath: root } : null;
}

/** 最近工作区列表上限：读 workspace 设置域 recentsLimit（clamp 10..500，缺省 20，settings 分层唯一权威来源） */
export const recentsLimit = (): number => readWorkspaceSettingsFromDisk().recentsLimit;

/** 登记工作区根目录并写入最近列表（去重置顶；resolve 规范化防脏路径落库），返回规范化后的根 */
export function updateRoot(rootRaw: string): string {
  const root = path.resolve(rootRaw);
  const snapshot = readSnapshot();
  snapshot.root = root;
  // info 挂载目录即 folder 身份（原工作区身份随切走而弃）：
  // info untitled 临时标记一并清除（切走即弃），否则残留标记会让后续 addReference 误判 untitled 态
  const carriedConfigPath = snapshot.untitledConfigPath;
  snapshot.untitledConfigPath = null;
  snapshot.identity = folderIdentityOf(root);
  const keptRecents = snapshot.recents.filter((p) => p !== root && p !== carriedConfigPath);
  // info 被切走的 untitled 组合工作区补入最近列表：其无其他 UI 入口，不保留则其下历史会话只能靠手选文件找回
  snapshot.recents = [root, ...(carriedConfigPath ? [carriedConfigPath] : []), ...keptRecents].slice(
    0,
    recentsLimit(),
  );
  writeSnapshot(snapshot);
  return root;
}

/** 判定两个绝对路径是否等价（Windows 忽略大小写；用于旧默认根升级判定） */
export function sameAbsolutePath(left: string, right: string): boolean {
  if (!left || !right) {
    return false;
  }
  const normalize = (value: string): string => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(left) === normalize(right);
}

/** 判定调用方是否携带窗口身份（窗口级工作区语义；无身份才走全局快照 legacy 路径） */
export function hasWindowScope(yunaWinId: string): boolean {
  return Boolean(yunaWinId);
}

/**
 * 判定调用方是否为 editor surface 独立窗口：
 * editor 窗口挂载/关闭一律不写全局「上次工作区」（编辑器页面与其他窗口彻底解耦）。
 */
export function isEditorSurfaceWindow(yunaWinId: string): boolean {
  return hasWindowScope(yunaWinId) && getYunaWindowSurfaceById(yunaWinId) === 'editor';
}

/** 原生目录选择对话框（宿主窗口存在时挂为父窗口） */
export async function pickDirectory(
  yunaWinId: string,
): Promise<{ ok: boolean; canceled?: boolean; path?: string }> {
  const parent = getYunaWindowById(yunaWinId) ?? undefined;
  const options = {
    properties: ['openDirectory'] as Array<'openDirectory'>,
    title: '选择工作区文件夹',
  };
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true };
  }
  return { ok: true, path: result.filePaths[0] };
}
