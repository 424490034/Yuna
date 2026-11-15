import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  writeSnapshot,
  hasWindowScope,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  folderIdentityOf,
  workspaceFileIdentityOf,
  readRefsForIdentityWithFile,
} from './workspaceSnapshot';
import {
  registerWindowRoot,
  readIdeIdentityForWindow,
} from './workspaceWindowRoots';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import { serializeUntitledFolders } from './workspaceFileCore';
import { buildFolder, isNestedPath, normRootKey } from '../../types/ide/workspaceFolders';
import {
  syncWorkspaceRefsFile,
  untitledWorkspacesDir,
  runIdentityMigrationSinks,
  resolveWorkspaceCarrierPath,
  readRewritableCarrier,
  rewriteWorkspaceCarrier,
} from './workspaceReferenceCore';

/** 参考项目添加动作 */
export const referenceAddHandlers: WorkspaceHandlerMap = {
  // info 添加参考项目（校验：绝对路径/存在/目录/与主根及既有参考根无嵌套/去重；按主项目记忆持久化）
  'workspace:addReference': async ({ root, args, yunaWinId, winRootEntry, snapshot }) => {
    // info args[1]=mainPath（可选）：为历史主项目绑定参考项目；缺省回落当前 root（既有语义）
    const mainPathRaw = asString(argAt(args, 1)).trim();
    let baseMain = root;
    if (mainPathRaw) {
      if (!path.isAbsolute(mainPathRaw)) {
        return { ok: false, error: 'invalid-path' };
      }
      const mainAbs = path.resolve(mainPathRaw);
      try {
        const mainStat = await fs.stat(mainAbs);
        if (!mainStat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      baseMain = mainAbs;
    }
    if (!baseMain) {
      return { ok: false, error: 'no-workspace' };
    }
    const raw = asString(argAt(args, 0)).trim();
    if (!raw) {
      return { ok: false, error: 'invalid-path' };
    }
    if (!path.isAbsolute(raw)) {
      return { ok: false, error: 'invalid-path' };
    }
    const abs = path.resolve(raw);
    try {
      const stat = await fs.stat(abs);
      if (!stat.isDirectory()) {
        return { ok: false, error: 'not-a-directory' };
      }
    } catch {
      return { ok: false, error: 'path-not-found' };
    }
    if (normRootKey(abs) === normRootKey(baseMain)) {
      return { ok: false, error: 'same-as-main' };
    }
    if (isNestedPath(abs, baseMain)) {
      return { ok: false, error: 'nested-with-main' };
    }
    // info 参考记忆按身份键读取（folder 态清单文件优先，存量裸键兼容回退）；查重/嵌套/写入统一用同一份列表。
    // info mainPath 指定历史主项目时用其 folder 键（历史项目自身身份，与当前挂载身份无关）
    // info 身份键按调用窗口解析（editor 窗口按自身根身份绑定参考记忆）
    const currentKey = mainPathRaw
      ? folderIdentityOf(baseMain)
      : readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(baseMain);
    const existing = readRefsForIdentityWithFile(snapshot, currentKey);
    if (existing.some((p) => normRootKey(p) === normRootKey(abs))) {
      return { ok: false, error: 'already-referenced' };
    }
    if (existing.some((p) => isNestedPath(abs, p))) {
      return { ok: false, error: 'nested-with-reference' };
    }
    // info 操作前的载体文件（身份升级前解析）：添加成功后同步回写，保持文件与记忆一致；
    // info 否则文件停留在旧列表，后续移除会因文件与记忆分叉而放弃回写，被移除项在重开时复活
    const carrierConfigPath = mainPathRaw
      ? null
      : resolveWorkspaceCarrierPath({
          windowConfigPath: winRootEntry?.configPath,
          windowRegistered: Boolean(winRootEntry),
          globalUntitledPath: snapshot.untitledConfigPath,
          yunaWinId,
        });
    const carrierParsed = carrierConfigPath
      ? await readRewritableCarrier(carrierConfigPath, baseMain, existing)
      : null;
    const refsAfterAdd = [...existing, abs];
    snapshot.refsByProject = {
      ...snapshot.refsByProject,
      [currentKey]: refsAfterAdd,
    };
    // info 清单文件双写：folder 目录身份时落盘主项目内 .yuna/references.json（跨实例共享权威）；
    // info 身份升级搬键不清文件（文件保留为目录态持久记忆，重开目录时参考项目按主项目记忆复活）
    await syncWorkspaceRefsFile(currentKey, refsAfterAdd);
    // info 单向身份升级（仅作用于当前挂载工作区；mainPath 历史绑定不升级当前身份）：
    // folder 态绑定首个子项目 → 创建 untitled 临时工作区文件，身份随之切换；
    // refs 记忆同步从 folder 键搬到 untitled 键（身份即存储边界）；
    // untitled 态再添加 → 同步重写临时文件内容（保持 refs 与文件一致，保存时不丢）
    // info 窗口级：本窗口挂载切到临时文件（身份随 configPath 派生）；全局快照同步标记（镜像/重启种子）
    // info 仅「纯目录态」升级：已保存工作区文件身份（file:）在原文件上继续维护记忆，不再另建
    // info untitled 临时文件，否则身份漂移到临时文件后，移除只回写临时文件、原文件残留已删项而复活
    const currentIsFolderIdentity = currentKey === folderIdentityOf(baseMain);
    // info 活跃 untitled 载体：窗口级取本窗口挂载来源，全局级取快照标记
    const activeUntitledPath = hasWindowScope(yunaWinId)
      ? winRootEntry?.configPath ?? null
      : snapshot.untitledConfigPath;
    if (currentIsFolderIdentity && !mainPathRaw && !activeUntitledPath) {
      const dir = untitledWorkspacesDir();
      await fs.mkdir(dir, { recursive: true });
      const configPath = path.join(
        dir,
        `${Date.now()}-${randomUUID().slice(0, 8)}.yuna-workspace`,
      );
      const nextRefs = snapshot.refsByProject[currentKey] ?? [];
      await fs.writeFile(
        configPath,
        serializeUntitledFolders([baseMain, ...nextRefs]),
        'utf-8',
      );
      const identityAfter = workspaceFileIdentityOf(configPath);
      if (hasWindowScope(yunaWinId)) {
        // info 窗口级：本窗口挂载切到临时文件（全局 root/identity/untitled 态保持不变）
        registerWindowRoot(yunaWinId, baseMain, configPath);
      } else {
        // info 无窗口身份（legacy 调用）：写入全局快照
        snapshot.untitledConfigPath = configPath;
        snapshot.identity = identityAfter;
      }
      if (currentKey !== identityAfter) {
        delete snapshot.refsByProject[currentKey];
        snapshot.refsByProject[identityAfter] = nextRefs;
        // info 升级即迁移：主项目 folder 键下的会话等归属数据随身份切换搬到 untitled 键
        // （用户决策：绑定子项目升级为工作区，对话记录绑定新工作区，与原主项目独立）
        runIdentityMigrationSinks(currentKey, identityAfter);
      }
    } else if (!mainPathRaw && root && activeUntitledPath) {
      await fs.writeFile(
        activeUntitledPath,
        serializeUntitledFolders([root, ...snapshot.refsByProject[currentKey] ?? []]),
        'utf-8',
      );
    }
    // info 载体回写：把含新增项的记忆写回载体文件（保留文件中已有的条目自定义名）
    if (carrierConfigPath && carrierParsed) {
      await rewriteWorkspaceCarrier({
        carrierPath: carrierConfigPath,
        parsed: carrierParsed,
        mainRoot: baseMain,
        refPaths: refsAfterAdd,
      });
    }
    writeSnapshot(snapshot);
    // info 参考项目新增后广播：其它窗口（如 editor 窗口）据此刷新资源管理器根清单
    broadcastToYunaWindows('yuna-shell:workspaceRefsChanged');
    return { ok: true, folder: buildFolder('reference', abs) };
  },
};
