import {
  writeSnapshot,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  folderIdentityOf,
  readRefsForIdentityWithFile,
} from './workspaceSnapshot';
import { readIdeIdentityForWindow } from './workspaceWindowRoots';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import { reorderReferencePaths } from './workspaceGuardCore';
import { normRootKey, MAIN_ROOT_KEY } from '../../types/ide/workspaceFolders';
import {
  syncWorkspaceRefsFile,
  resolveWorkspaceCarrierPath,
  readRewritableCarrier,
  rewriteWorkspaceCarrier,
} from './workspaceReferenceCore';

/** 参考项目移除与排序动作 */
export const referenceHandlers: WorkspaceHandlerMap = {
  // info 移除参考项目（主项目禁止移除；未知键拒绝；记忆按当前身份键收缩；身份单向不降级）
  'workspace:removeReference': async ({ root, args, yunaWinId, winRootEntry, snapshot }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const key = asString(argAt(args, 0)).trim();
    if (!key) {
      return { ok: false, error: 'invalid-path' };
    }
    if (key === MAIN_ROOT_KEY) {
      return { ok: false, error: 'cannot-remove-main' };
    }
    // info 身份键必须与 addReference / folders 组装同口径：按调用窗口解析（editor 窗口独立项目下
    // info 窗口身份 ≠ 全局身份，读全局身份会落到错误的 refs 键，导致「看得见却删不掉」报 not-referenced）
    const mainKey = readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(root);
    // info 基底清单文件优先：另一实例写入文件的项在当前实例同样可见可删（防 store 分叉后 not-referenced）
    const existing = readRefsForIdentityWithFile(snapshot, mainKey);
    const next = existing.filter((p) => normRootKey(p) !== key);
    if (next.length === existing.length) {
      return { ok: false, error: 'not-referenced' };
    }
    snapshot.refsByProject = { ...snapshot.refsByProject, [mainKey]: next };
    // info 清单文件双写：folder 目录身份时落盘收缩后清单（空清单也显式落盘，防被移除项经文件通道复活）；
    // info untitled/file 身份不接管（载体回写负责）
    await syncWorkspaceRefsFile(mainKey, next);
    // info 单向语义：移除全部子项目不降级身份（untitled 临时文件保留，可继续保存或继续编辑）
    writeSnapshot(snapshot);
    // info 记忆载体回写：把收缩后的参考列表写回载体文件（.yuna-workspace），否则重开/冷启动
    // info 按旧文件内容恢复，被移除项复活；文件与记忆分叉（用户手工编辑过）时放弃回写
    const carrierConfigPath = resolveWorkspaceCarrierPath({
      windowConfigPath: winRootEntry?.configPath,
      windowRegistered: Boolean(winRootEntry),
      globalUntitledPath: snapshot.untitledConfigPath,
      yunaWinId,
    });
    const carrierParsed = carrierConfigPath
      ? await readRewritableCarrier(carrierConfigPath, root, existing)
      : null;
    if (carrierConfigPath && carrierParsed) {
      await rewriteWorkspaceCarrier({
        carrierPath: carrierConfigPath,
        parsed: carrierParsed,
        mainRoot: root,
        refPaths: next,
      });
    }
    // info 参考项目移除后广播：其它窗口（如 editor 窗口）据此刷新资源管理器根清单
    broadcastToYunaWindows('yuna-shell:workspaceRefsChanged');
    return { ok: true };
  },

  // info 参考项目排序（多根资源管理器拖拽重排；仅参考项目可重排，主项目恒置首）
  'workspace:reorderReferences': async ({ root, args, yunaWinId, winRootEntry, snapshot }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const orderRaw = argAt(args, 0);
    if (!Array.isArray(orderRaw)) {
      return { ok: false, error: 'invalid-order' };
    }
    const orderedKeys = orderRaw
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
    const mainKey = readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(root);
    const existing = readRefsForIdentityWithFile(snapshot, mainKey);
    const reordered = reorderReferencePaths(existing, orderedKeys);
    if (!reordered.ok) {
      return { ok: false, error: reordered.error };
    }
    const next = reordered.refs;
    if (reordered.unchanged) {
      return { ok: true };
    }
    snapshot.refsByProject = { ...snapshot.refsByProject, [mainKey]: next };
    await syncWorkspaceRefsFile(mainKey, next);
    writeSnapshot(snapshot);
    // info 载体文件回写：保持文件顺序与内存记忆一致
    const carrierConfigPath = resolveWorkspaceCarrierPath({
      windowConfigPath: winRootEntry?.configPath,
      windowRegistered: Boolean(winRootEntry),
      globalUntitledPath: snapshot.untitledConfigPath,
      yunaWinId,
    });
    const carrierParsed = carrierConfigPath
      ? await readRewritableCarrier(carrierConfigPath, root, existing)
      : null;
    if (carrierConfigPath && carrierParsed) {
      await rewriteWorkspaceCarrier({
        carrierPath: carrierConfigPath,
        parsed: carrierParsed,
        mainRoot: root,
        refPaths: next,
      });
    }
    broadcastToYunaWindows('yuna-shell:workspaceRefsChanged');
    return { ok: true };
  },
};
