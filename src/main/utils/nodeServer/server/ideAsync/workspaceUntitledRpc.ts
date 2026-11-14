import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  readSnapshot,
  writeSnapshot,
  recentsLimit,
  hasWindowScope,
  isEditorSurfaceWindow,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  folderIdentityOf,
  workspaceFileIdentityOf,
  isUntitledConfigPath,
  readRefsForIdentity,
  readRefsForIdentityWithFile,
  readIdeWorkspaceIdentity,
} from './workspaceSnapshot';
import {
  registerWindowRoot,
  readIdeIdentityForWindow,
} from './workspaceWindowRoots';
import { serializeUntitledFolders } from './workspaceFileCore';
import { normRootKey } from '../../types/ide/workspaceFolders';
import {
  untitledWorkspacesDir,
  applyFoldersToSnapshot,
  runIdentityMigrationSinks,
  syncWorkspaceRefsFile,
} from './workspaceReferenceCore';

/** untitled 组合工作区创建与丢弃动作 */
export const untitledHandlers: WorkspaceHandlerMap = {
  // info 创建 untitled 组合工作区（folders[0]=主项目；写临时 .yuna-workspace 绝对路径版本）
  'workspace:createUntitled': async ({ args, yunaWinId }) => {
    const rawFolders = Array.isArray(argAt(args, 0)) ? (argAt(args, 0) as unknown[]) : [];
    const folderPaths = rawFolders
      .filter((p): p is string => typeof p === 'string' && p.trim() !== '')
      .map((p) => path.resolve(p));
    if (folderPaths.length === 0) {
      return { ok: false, error: 'invalid-folders' };
    }
    // info 逐目录存在性校验（主项目与参考项目都必须存在且为目录）
    for (const dir of folderPaths) {
      try {
        const stat = await fs.stat(dir);
        if (!stat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
    }
    const [mainRoot, ...refs] = folderPaths;
    const dir = untitledWorkspacesDir();
    await fs.mkdir(dir, { recursive: true });
    const configPath = path.join(dir, `${Date.now()}-${randomUUID().slice(0, 8)}.yuna-workspace`);
    await fs.writeFile(configPath, serializeUntitledFolders(folderPaths), 'utf-8');
    // info 窗口级：登记本窗口根与临时文件来源（身份按 configPath 派生），读取侧不回落全局
    if (hasWindowScope(yunaWinId)) {
      registerWindowRoot(yunaWinId, mainRoot, configPath);
      // info refs 记忆按 untitled 身份键落库（跨窗口共享）
      const seed = readSnapshot();
      seed.refsByProject = {
        ...seed.refsByProject,
        [workspaceFileIdentityOf(configPath)]: refs.map((p) => path.resolve(p)),
      };
      // info 非 editor 窗口沿用既有全局语义：全局根/身份/untitled 态跟随（未迁移的全局读者与重启种子依赖）
      if (!isEditorSurfaceWindow(yunaWinId)) {
        seed.root = path.resolve(mainRoot);
        seed.identity = workspaceFileIdentityOf(configPath);
        seed.untitledConfigPath = configPath;
      }
      // info 临时工作区补入最近列表（跨窗口共享）：未命名组合工作区无其他 UI 入口，
      // info 不收录则重启后无法从「最近打开」找回，其下历史会话列表将不可见
      seed.recents = [configPath, ...seed.recents.filter((p) => p !== configPath)].slice(
        0,
        recentsLimit(),
      );
      writeSnapshot(seed);
      return { ok: true, configPath, root: path.resolve(mainRoot) };
    }
    // info 无窗口身份（legacy 调用）：写入全局快照
    applyFoldersToSnapshot(mainRoot, refs, workspaceFileIdentityOf(configPath));
    const after = readSnapshot();
    after.untitledConfigPath = configPath;
    after.identity = workspaceFileIdentityOf(configPath);
    // info 临时工作区补入最近列表：未命名组合工作区无其他 UI 入口，不收录则重启后无法从「最近打开」找回
    after.recents = [configPath, ...after.recents.filter((p) => p !== configPath)].slice(
      0,
      recentsLimit(),
    );
    writeSnapshot(after);
    return { ok: true, configPath, root: path.resolve(mainRoot) };
  },

  // info 丢弃 untitled 组合工作区（删临时文件 + 清快照标记；参考项目记忆保留由用户手动移除）
  'workspace:discardUntitled': async ({ yunaWinId, winRootEntry }) => {
    // info 窗口级隔离：已注册窗口只丢弃自身挂载的临时文件并回落目录身份，不删全局临时文件、不动全局 untitled 态；
    // info 已注册但无项目（空窗口）或非临时文件挂载视为无未保存组合工作区 → 无副作用成功
    if (winRootEntry) {
      const winConfigPath = winRootEntry.configPath;
      if (!winRootEntry.root || !winConfigPath || !isUntitledConfigPath(winConfigPath)) {
        return { ok: true };
      }
      await fs.rm(winConfigPath, { force: true }).catch(() => undefined);
      // info 窗口身份回落（untitled:<tmp> → 目录身份）：refs 记忆随身份迁移，否则参考项目在窗口内失联
      const winSnap = readSnapshot();
      const fromIdentity = workspaceFileIdentityOf(winConfigPath);
      registerWindowRoot(yunaWinId, winRootEntry.root, null);
      const toIdentity =
        readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(winRootEntry.root);
      const winRefs = readRefsForIdentity(winSnap, fromIdentity);
      if (winRefs.length > 0 && toIdentity !== fromIdentity) {
        // info 目标身份槽可能已有记忆（同根窗口身份与全局身份重合）：合并去重，不覆盖；
        // info 合并基底清单文件优先——sync 文件时以 merged 全量落盘，基底缺文件项会冲掉另一实例写入的清单
        const merged = [...readRefsForIdentityWithFile(winSnap, toIdentity)];
        for (const p of winRefs) {
          if (!merged.some((q) => normRootKey(q) === normRootKey(p))) {
            merged.push(p);
          }
        }
        delete winSnap.refsByProject[fromIdentity];
        winSnap.refsByProject = { ...winSnap.refsByProject, [toIdentity]: merged };
        // info 回落目标为 folder 目录身份时同步清单文件（否则回落 refs 与文件失联，跨实例不一致）
        await syncWorkspaceRefsFile(toIdentity, merged);
        // info 会话归属随身份回落；但回落目标与全局身份重合时，迁移会把窗口临时工作区的
        // info 会话并入全局线程列表（跨窗口泄漏），故仅非共享目标身份才迁移
        if (toIdentity !== readIdeWorkspaceIdentity()) {
          runIdentityMigrationSinks(fromIdentity, toIdentity);
        }
      }
      writeSnapshot(winSnap);
      return { ok: true };
    }
    const current = readSnapshot();
    const tempPath = current.untitledConfigPath;
    if (tempPath) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
    }
    current.untitledConfigPath = null;
    writeSnapshot(current);
    return { ok: true };
  },
};
