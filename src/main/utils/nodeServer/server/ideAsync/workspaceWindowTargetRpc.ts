import path from 'node:path';
import { clearGitContextCacheForRoot } from '../../../aiRuntime/ide/chat/gitContextBlock';
import { disposeSettingsScopedRuntime } from '../../../aiRuntime/ide/settings/settingsScopedService';
import {
  getYunaWindowSurfaceById,
  focusYunaWindowById,
  createAsyncEditorWindow,
  resolveYunaWindowHostId,
} from '../../../routerWin/ide/yunaAppWindow';
import {
  readSnapshot,
  writeSnapshot,
  hasWindowScope,
  isEditorSurfaceWindow,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  registerWindowRoot,
  unregisterWindowRoot,
  readIdeRootForWindow,
  resolveWorkspaceOpenTarget,
  resolveFileOpenTarget,
} from './workspaceWindowRoots';
import { notifyWorkspaceRootChanged } from './workspaceRootChangeNotifier';
import { bindingBlock } from './osaBindingGuard';
import { guardWorkspaceRoot } from './workspaceRootGuard';

/** 跨窗口打开决策与关闭工作区动作 */
export const windowTargetHandlers: WorkspaceHandlerMap = {
  // info editor 窗口独立语义：打开工作区目标决策（同根去重 / 聚焦持有窗口 / 调用方自行挂载）
  'workspace:openWorkspaceTarget': async ({ args, yunaWinId, root }) => {
    const target = asString(argAt(args, 0));
    if (!target) {
      return { ok: false, error: 'invalid-open-path' };
    }
    const guard = guardWorkspaceRoot(target);
    if (!guard.ok) {
      return { ok: false, error: guard.error };
    }
    const decision = resolveWorkspaceOpenTarget({
      targetAbs: target,
      callerWinId: yunaWinId,
      callerRoot: root,
      // info 仅 editor 持有窗口触发聚焦；agent/host 持有的项目允许 editor 窗口共存打开（双开主场景）
      holderSurfaceOf: getYunaWindowSurfaceById,
    });
    if (decision.action === 'focus') {
      const focused = await focusYunaWindowById(decision.winId);
      // info 持有窗口已销毁但注册表未及时注销：回退调用方自行挂载
      if (!focused) {
        return { ok: true, action: 'open' };
      }
    }
    return { ok: true, action: decision.action };
  },

  // info editor 窗口独立语义：打开文件目标决策（当前项目内 / 聚焦归属窗口并推送 / 以父目录新开项目窗口）
  'workspace:openFileTarget': async ({ args, yunaWinId, root }) => {
    const fileAbs = asString(argAt(args, 0));
    if (!fileAbs) {
      return { ok: false, error: 'invalid-open-path' };
    }
    // info 新开窗口会以文件所在目录作为工作区根：该目录同样受安装目录/数据目录守卫约束
    const fileDirGuard = guardWorkspaceRoot(path.dirname(path.resolve(fileAbs)));
    if (!fileDirGuard.ok) {
      return { ok: false, error: fileDirGuard.error };
    }
    const decision = resolveFileOpenTarget({
      fileAbs,
      callerWinId: yunaWinId,
      callerRoot: root,
    });
    if (decision.action === 'focus') {
      const focused = await focusYunaWindowById(decision.winId, {
        openFileAbs: path.resolve(fileAbs),
      });
      if (!focused) {
        // info 持有窗口销毁竞态：注销脏条目并回退新建窗口语义（保证操作必有归属）
        unregisterWindowRoot(decision.winId);
        const hostWinId = resolveYunaWindowHostId(yunaWinId) ?? yunaWinId;
        const windowAction = createAsyncEditorWindow(hostWinId, {
          projectPath: path.dirname(path.resolve(fileAbs)),
          filePath: path.resolve(fileAbs),
        });
        return { ok: true, action: 'created', windowAction };
      }
      return { ok: true, action: 'focused' };
    }
    if (decision.action === 'new') {
      // info 始终新建 editor 窗口承载目标项目（聚焦复用语义已由 focus 分支处理）
      const hostWinId = resolveYunaWindowHostId(yunaWinId) ?? yunaWinId;
      const windowAction = createAsyncEditorWindow(hostWinId, {
        projectPath: decision.projectRoot,
        filePath: path.resolve(fileAbs),
      });
      return { ok: true, action: 'created', windowAction };
    }
    return { ok: true, action: 'current', relPath: decision.relPath };
  },

  // info 关闭工作区（保留最近列表；联动清理该根的 git 上下文快照缓存）；被 SA 助手绑定的工作区硬拦截
  'workspace:closeFolder': async ({ yunaWinId }) => {
    // info 先查绑定（窗口级与全局两种根都拦）；被绑定时拒绝并给出名单
    const closingPath = hasWindowScope(yunaWinId) ? readIdeRootForWindow(yunaWinId) : readSnapshot().root;
    if (closingPath) {
      const bots = await bindingBlock(closingPath);
      if (bots) {
        return { ok: false, error: 'bound-by-bots', paths: [closingPath], bots: bots.map((b) => b.name) };
      }
    }
    // info 窗口级工作区：仅清本窗口根（不动其他窗口）；全局「上次工作区」种子同步清空（仅供重启恢复）
    if (hasWindowScope(yunaWinId)) {
      const closingRoot = readIdeRootForWindow(yunaWinId);
      if (closingRoot) {
        clearGitContextCacheForRoot(closingRoot);
        disposeSettingsScopedRuntime(closingRoot);
      }
      registerWindowRoot(yunaWinId, null);
      // info 项目级插件贡献随窗口根变化：关闭工作区也广播（运行态回落全局插件集）
      notifyWorkspaceRootChanged(null, yunaWinId);
      // info 非 editor 窗口沿用既有全局语义：全局根同步清空（未迁移的全局读者与重启种子依赖）
      if (!isEditorSurfaceWindow(yunaWinId)) {
        const seed = readSnapshot();
        seed.root = null;
        writeSnapshot(seed);
      }
      return { ok: true };
    }
    const snapshot = readSnapshot();
    if (snapshot.root) {
      clearGitContextCacheForRoot(snapshot.root);
      disposeSettingsScopedRuntime(snapshot.root);
    }
    snapshot.root = null;
    writeSnapshot(snapshot);
    return { ok: true };
  },
};
