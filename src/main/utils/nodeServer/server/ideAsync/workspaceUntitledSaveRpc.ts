import path from 'node:path';
import fs from 'node:fs/promises';
import { dialog } from 'electron';
import { getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
  readSnapshot,
  writeSnapshot,
  recentsLimit,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  folderIdentityOf,
  workspaceFileIdentityOf,
  isUntitledConfigPath,
  readRefsForIdentity,
  readIdeWorkspaceIdentity,
} from './workspaceSnapshot';
import {
  readIdeIdentityForWindow,
  registerWindowRoot,
  hasOtherWindowHoldingIdentity,
} from './workspaceWindowRoots';
import {
  serializeWorkspaceFoldersForSave,
  WORKSPACE_FILE_EXT,
} from './workspaceFileCore';
import { normRootKey } from '../../types/ide/workspaceFolders';
import { runIdentityMigrationSinks } from './workspaceReferenceCore';

/** untitled 组合工作区保存动作 */
export const untitledSaveHandlers: WorkspaceHandlerMap = {
  // info 保存 untitled 组合工作区（默认主项目父目录；绝对路径改写相对基准=文件所在目录；加入 recents）
  'workspace:saveUntitled': async ({ args, yunaWinId, root, winRootEntry }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const current = readSnapshot();
    // info 参考记忆按调用窗口身份键取（窗口级隔离：editor 窗口挂载临时文件时用窗口身份，不读全局身份）
    const identityBefore = readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(root);
    const refPaths = readRefsForIdentity(current, identityBefore);
    const rawTarget = asString(argAt(args, 0)).trim();
    const targetPath = path.resolve(
      rawTarget || path.join(path.dirname(root), `${path.basename(root)}.yuna-workspace`),
    );
    if (!targetPath.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
      return { ok: false, error: 'invalid-workspace-file-ext' };
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(
      targetPath,
      serializeWorkspaceFoldersForSave({
        mainRoot: root,
        refPaths,
        targetDir: path.dirname(targetPath),
      }),
      'utf-8',
    );
    // info 身份迁移：untitled:<tmp> → file:<target>；refs 记忆与 threads 会话一并搬移（保留用户数据）
    const identityAfter = workspaceFileIdentityOf(targetPath);
    // info 共享身份守卫：窗口身份与全局身份重合时（同根目录挂载），全局槽属于 agent/host
    // info 窗口，只复制到新身份，不得清空全局槽或级联迁移其会话；未注册窗口的全局保存路径不受此守卫影响
    // info 共享槽判定：本窗口身份与全局身份重合，或该身份仍被其他窗口持有
    // info（多窗口打开同一 .yuna-workspace 文件 / 同根目录）时只复制到新身份，不得清空共享槽
    const sharedSlot =
      Boolean(winRootEntry?.root) &&
      (identityBefore === readIdeWorkspaceIdentity() ||
        hasOtherWindowHoldingIdentity(identityBefore, yunaWinId));
    if (identityBefore !== identityAfter) {
      const refs = readRefsForIdentity(current, identityBefore);
      if (refs.length > 0) {
        if (!sharedSlot) {
          delete current.refsByProject[identityBefore];
        }
        current.refsByProject = { ...current.refsByProject, [identityAfter]: refs };
      }
      if (!sharedSlot) {
        runIdentityMigrationSinks(identityBefore, identityAfter);
      }
    }
    // info 最近列表全局共享（保存出的工作区文件对其它窗口同样可复用）
    current.recents = [targetPath, ...current.recents.filter((p) => p !== targetPath)].slice(
      0,
      recentsLimit(),
    );
    // info 窗口级隔离：有窗口身份只把自身挂载切到已保存文件（configPath 更新），不切换全局 root/identity/untitled 态
    if (winRootEntry) {
      writeSnapshot(current);
      const prevConfigPath = winRootEntry.configPath;
      registerWindowRoot(yunaWinId, root, targetPath);
      // info 旧 untitled 临时文件随保存作废：删除以免 userData/workspaces 累积孤儿文件
      if (
        prevConfigPath &&
        isUntitledConfigPath(prevConfigPath) &&
        normRootKey(prevConfigPath) !== normRootKey(targetPath)
      ) {
        await fs.rm(prevConfigPath, { force: true }).catch(() => undefined);
      }
      return { ok: true, configPath: targetPath };
    }
    // info 全局语义：保存后 untitled 临时态清除，身份转为稳定文件路径
    const prevUntitledPath = current.untitledConfigPath;
    current.untitledConfigPath = null;
    current.identity = identityAfter;
    writeSnapshot(current);
    // info 旧 untitled 临时文件随保存作废（与窗口分支对称）
    if (
      prevUntitledPath &&
      isUntitledConfigPath(prevUntitledPath) &&
      normRootKey(prevUntitledPath) !== normRootKey(targetPath)
    ) {
      await fs.rm(prevUntitledPath, { force: true }).catch(() => undefined);
    }
    return { ok: true, configPath: targetPath };
  },

  // info 原生保存对话框：untitled 组合工作区另存路径选择（默认主项目父目录/<主项目名>.yuna-workspace；
  // info 退出保存链路：Save 键 → 系统对话框选路径 → saveUntitled 落盘）
  'workspace:pickSaveUntitledPath': async ({ yunaWinId, root }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const parent = getYunaWindowById(yunaWinId) ?? undefined;
    const options = {
      title: '保存工作区',
      defaultPath: path.join(path.dirname(root), `${path.basename(root)}${WORKSPACE_FILE_EXT}`),
      filters: [{ name: 'Yuna Workspace', extensions: ['yuna-workspace'] }],
    };
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    return { ok: true, path: result.filePath };
  },
};
