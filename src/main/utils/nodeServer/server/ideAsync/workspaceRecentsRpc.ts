import fs from 'node:fs/promises';
import {
  readSnapshot,
  writeSnapshot,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  folderIdentityOf,
  readRefsForIdentityWithFile,
} from './workspaceSnapshot';
import { WORKSPACE_FILE_EXT } from './workspaceFileCore';
import { bindingBlock } from './osaBindingGuard';

/** 最近工作区列表动作 */
export const recentsHandlers: WorkspaceHandlerMap = {
  // info 最近工作区列表（逐项存在性过滤：已删除/不可达条目不再返回并同步修剪持久化列表。
  // info 目录条目返回 paths；.yuna-workspace 文件条目返回 workspaceFiles（组合工作区身份保留，
  // info 不再按 isDirectory 误删——最近列表的 workspace 文件身份语义）
  'workspace:listRecents': async () => {
    const snapshot = readSnapshot();
    // info 逐项分类：目录条目 / workspace 文件条目 / 失效（null）
    const checks = await Promise.all(
      snapshot.recents.map(async (p): Promise<{ dir: string | null; wsFile: string | null } | null> => {
        const isWsFile = p.toLowerCase().endsWith(WORKSPACE_FILE_EXT);
        try {
          const stat = await fs.stat(p);
          if (isWsFile) {
            // info workspace 文件按文件存在性判定
            return stat.isFile() ? { dir: null, wsFile: p } : null;
          }
          return stat.isDirectory() ? { dir: p, wsFile: null } : null;
        } catch {
          return null;
        }
      }),
    );
    const kept = checks.filter((c): c is { dir: string | null; wsFile: string | null } => Boolean(c));
    const keptPaths = kept.map((c) => c.dir ?? c.wsFile ?? '');
    if (keptPaths.length !== snapshot.recents.length) {
      snapshot.recents = keptPaths;
      writeSnapshot(snapshot);
    }
    const paths = kept.map((c) => c.dir).filter((p): p is string => Boolean(p));
    const workspaceFiles = kept.map((c) => c.wsFile).filter((p): p is string => Boolean(p));
    // info 统一 MRU 序条目列表（IRecentlyOpened.workspaces 语义：目录与 workspace 文件
    // info 混排、保留原始最近打开顺序），供顶部菜单等需完整顺序的 UI 消费
    const recents = kept.map((c) =>
      c.wsFile
        ? { path: c.wsFile, kind: 'workspace' as const }
        : { path: c.dir as string, kind: 'folder' as const },
    );
    // info refsByPath：身份键 → 目录存在的参考项目记忆（供 agent 侧栏树级展示，避免 N+1 拉取；
    // 存量裸键迁移为 folder 身份键后输出，键形统一）
    // info 取值与键集均与 folders 同口径：值走清单文件优先通道（folder 态仓库内 .yuna/references.json 为权威，
    // 跨实例一致），键集在 store 现存键之外补齐最近目录与当前主根——
    // 否则另一实例仅写入清单文件、本实例 store 无该键时，folders 可见而 refsByPath 缺项（展示与权威分叉）
    const refsByPath: Record<string, string[]> = {};
    const identityKeys = new Set<string>();
    for (const rawKey of Object.keys(snapshot.refsByProject)) {
      identityKeys.add(
        rawKey.startsWith('folder:') ||
          rawKey.startsWith('untitled:') ||
          rawKey.startsWith('file:')
          ? rawKey
          : `folder:${rawKey}`,
      );
    }
    for (const dir of [...paths, snapshot.root]) {
      if (dir) {
        identityKeys.add(folderIdentityOf(dir));
      }
    }
    for (const key of identityKeys) {
      const validRefs: string[] = [];
      for (const ref of readRefsForIdentityWithFile(snapshot, key)) {
        try {
          if ((await fs.stat(ref)).isDirectory()) {
            validRefs.push(ref);
          }
        } catch {
          // info 已删除的参考项目不返回
        }
      }
      if (validRefs.length > 0) {
        refsByPath[key] = validRefs;
      }
    }
    return { ok: true, paths, workspaceFiles, recents, refsByPath };
  },

  // info 清空最近打开列表（Clear Recently Opened 语义）；被 SA 助手绑定的工作区硬拦截
  'workspace:clearRecents': async () => {
    const snapshot = readSnapshot();
    const blockers: string[] = [];
    const boundNames: string[] = [];
    for (const p of snapshot.recents) {
      const bots = await bindingBlock(p);
      if (bots) {
        blockers.push(p);
        boundNames.push(...bots.map((b) => b.name));
      }
    }
    if (blockers.length > 0) {
      return { ok: false, error: 'bound-by-bots', paths: blockers, bots: boundNames };
    }
    snapshot.recents = [];
    writeSnapshot(snapshot);
    return { ok: true };
  },

  // info 移除最近列表项；被 SA 助手绑定的工作区硬拦截（先解绑）
  'workspace:removeRecent': async ({ args }) => {
    const target = asString(argAt(args, 0));
    const bots = await bindingBlock(target);
    if (bots) {
      return { ok: false, error: 'bound-by-bots', paths: [target], bots: bots.map((b) => b.name) };
    }
    const snapshot = readSnapshot();
    snapshot.recents = snapshot.recents.filter((p) => p !== target);
    writeSnapshot(snapshot);
    return { ok: true };
  },
};
