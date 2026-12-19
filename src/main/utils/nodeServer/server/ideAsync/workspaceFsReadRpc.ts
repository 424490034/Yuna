import path from 'node:path';
import fs from 'node:fs/promises';
import {
  resolveChannelTarget,
  rootKeyFromOptions,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { EXTERNAL_ROOT_KEY, resolveExternalAbsPath } from './workspacePath';
import {
  DIR_LIST_MAX_ENTRIES,
  EXPLORER_EXCLUDED_NAMES,
  truncateWithTotal,
} from './workspaceGuardCore';
import { collectIgnoredNames } from './explorerIgnored';
import { isPathExcludedByGlobs } from '../../../../../shared/ide/explorerGlob';

/** 空忽略名集合（fs:listDir 关闭 ignored 标记时复用，避免逐次分配） */
const EMPTY_NAME_SET: ReadonlySet<string> = new Set();

/** 目录条目与文件元信息读取动作 */
export const fsReadHandlers: WorkspaceHandlerMap = {
  // info 目录条目（文件树按需加载；目录优先按名排序；可选 rootKey 指向参考项目）
  'fs:listDir': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0));
    const listOptions = asRecord(argAt(args, 1));
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const listRootKey = rootKeyFromOptions(argAt(args, 1));
    const target = resolveChannelTarget(folders, listRootKey, rel);
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    try {
      const dirents = await fs.readdir(target.abs, { withFileTypes: true });
      // info 用户 files.exclude 模式 + 打开文件祖先豁免（explorer.autoReveal 同口径可见性）
      const excludePatterns = Array.isArray(listOptions.excludePatterns)
        ? listOptions.excludePatterns.filter((p): p is string => typeof p === 'string')
        : [];
      const visibleRels = Array.isArray(listOptions.visibleRels)
        ? listOptions.visibleRels.filter((p): p is string => typeof p === 'string')
        : [];
      // info 仅应用 files.exclude 默认语义（.git/.svn/.hg/.DS_Store/Thumbs.db）；
      // info node_modules/dist/.yuna 等照常展示，保持与编辑器资源管理器一致
      const filtered = dirents.filter((ent) => {
        if (EXPLORER_EXCLUDED_NAMES.has(ent.name)) {
          return false;
        }
        const entryRel = rel ? `${rel}/${ent.name}` : ent.name;
        if (excludePatterns.length > 0 && isPathExcludedByGlobs(entryRel, ent.isDirectory(), excludePatterns)) {
          // info 已打开文件及其祖先目录不被 files.exclude 隐藏
          return visibleRels.some((v) => v === entryRel || v.startsWith(`${entryRel}/`));
        }
        return true;
      });
      // info 软链接标识与目标类型：Dirent 对链接不展开，需按目标 stat 判定目录/文件
      const resolved = await Promise.all(
        filtered.map(async (ent) => {
          /** 软链接标记（readdir 直读，无额外开销） */
          const symlink = ent.isSymbolicLink();
          /** 目录判定（软链接按目标类型修正；悬空链接按文件展示） */
          let isDirectory = ent.isDirectory();
          if (symlink) {
            try {
              isDirectory = (await fs.stat(path.join(target.abs, ent.name))).isDirectory();
            } catch {
              isDirectory = false;
            }
          }
          return {
            name: ent.name,
            isDirectory,
            rel: rel ? `${rel}/${ent.name}` : ent.name,
            ...(symlink ? { symlink: true } : {}),
          };
        }),
      );
      const entries = resolved.sort((a, b) =>
        a.isDirectory === b.isDirectory
          ? a.name.localeCompare(b.name)
          : a.isDirectory
            ? -1
            : 1,
      );
      // info 单目录条目超限截断（先排序后截取；返回 truncated/total 供前端显示占位行，向后兼容）
      const cut = truncateWithTotal(entries, DIR_LIST_MAX_ENTRIES);
      // info .gitignore 命中项只做标记不过滤（ignored=true 由前端置灰）；
      // info 渲染层传 ignored:false 时跳过 check-ignore 查询（关闭置灰装饰时省去 git 子进程开销）
      const wantIgnored = listOptions.ignored !== false;
      const ignored = wantIgnored
        ? await collectIgnoredNames(
            target.abs,
            cut.items.map((entry) => entry.name),
            listRootKey ?? 'main',
          ).catch(() => EMPTY_NAME_SET)
        : EMPTY_NAME_SET;
      // info 排序需要修改时间时才逐个 stat（默认排序不读元数据）
      const withMetadata = listOptions.metadata === true;
      const withFlags = await Promise.all(
        cut.items.map(async (entry) => {
          const item: {
            name: string;
            isDirectory: boolean;
            rel: string;
            ignored: boolean;
            mtimeMs?: number;
          } = {
            ...entry,
            ignored: ignored.has(entry.name),
          };
          if (withMetadata) {
            try {
              const st = await fs.stat(`${target.abs}${path.sep}${entry.name}`);
              item.mtimeMs = st.mtimeMs;
            } catch {
              item.mtimeMs = 0;
            }
          }
          return item;
        }),
      );
      return { ok: true, entries: withFlags, truncated: cut.truncated, total: cut.total };
    } catch {
      return { ok: false, error: 'readdir-failed' };
    }
  },

  // info 文件元信息（媒体外部变更对账：size + mtimeMs；支持参考项目/外部文件）
  'fs:stat': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0));
    const statRootKey = rootKeyFromOptions(argAt(args, 1));
    const isExternalRead = statRootKey === EXTERNAL_ROOT_KEY;
    let abs = resolveExternalAbsPath(statRootKey, rel);
    if (!abs) {
      if (isExternalRead) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      abs = resolveChannelTarget(folders, statRootKey, rel)?.abs ?? null;
    }
    if (!abs) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    try {
      const stat = await fs.stat(abs);
      return { ok: true, isFile: stat.isFile(), size: stat.size, mtimeMs: stat.mtimeMs };
    } catch {
      return { ok: false, error: 'not-found' };
    }
  },
};
