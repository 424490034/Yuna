# Tasks: enhance-desktop-app-scan

## T1 扫描来源扩展（桌面 + 开始菜单）

- [x] T1.1 `desktopLnk.ts`：新增 `resolveScanSources()` 纯函数 — 返回 4 来源描述符（用户桌面 / 公共桌面 / 用户开始菜单 / 公共开始菜单）；桌面路径优先读注册表 `User Shell Folders\Desktop`（`reg query` 只读，失败降级 `os.homedir()/Desktop`），公共路径用 `%PUBLIC%`
- [x] T1.2 `desktopLnk.ts`：`getDesktopFiles`/`getDeskLnkList` 改异步 `fs.promises` 读取，开始菜单按 `depth` 递归；来源合并去重（lnkPath 唯一）
- [x] T1.3 单测（jest）：source 解析 4 来源 / OneDrive 回退 / 公共路径 / 去重（mock 注册表与环境变量）

## T2 扫描签名缓存

- [x] T2.1 新增 `nodeServer/store/desktopLnk/scanCache.ts`：`getScanSignature(lnkFiles)`（路径+mtime 排序哈希）、签名一致复用 / 不一致 diff 增量 / 首次全量三分支，基于 electron-store 持久化
- [x] T2.2 `trayLnk.ts` 接入缓存：启动先轻量列取构造签名比对，命中直接返回缓存富化数据，不再重跑解析提取
- [x] T2.3 单测：签名一致复用 / 不一致增量 diff 正确 / 首次全量（mock fs）

## T3 并发解析与图标提取

- [x] T3.1 `desktopLnk.ts`：`downloadDesktopLnkIcon` 改有界并发池（并发 4）+ 可选 `onProgress({done,total,currentName})` 回调；未传回调行为与旧版一致
- [x] T3.2 单测：并发数、进度回调递增顺序、单项失败容错（mock 图标提取）

## T4 扫描进度服务 + IPC 通道

- [x] T4.1 新增 `nodeServer/utils/desktopLnkScanProgress.ts` 单例：状态机（idle/running/done/error + phase scan/icon + done/total/percent/currentName）+ `report()` + `broadcastToAllWindows` 推送 + `ipcMainHandle` invoke 拉取
- [x] T4.2 `main/consts/index.ts`：`IpcMainKey` 新增 `DesktopLnkScanProgress`、`DesktopLnkScanState`
- [x] T4.3 `trayLnk.ts`/`index.ts` 扫描链路接入进度上报（scan → icon → done/error）
- [x] T4.4 单测：状态机流转 / broadcast payload / invoke 拉取当前状态

## T5 渲染侧开机进度 + 门控

- [x] T5.1 `components/containers/background/index.tsx` BootScreen：挂载 `invoke` 拉取状态（done 则立即 `WALLBOOTED`）；订阅进度事件渲染进度条 + 当前应用名；收到 done/error/20s 超时任一 → `WALLBOOTED`；`dir<0` 重启/关机分支保持原黑屏逻辑
- [x] T5.2 `features/home/pages/Board/index.tsx`：移除 `window.onload` 立即 `WALLBOOTED` 与 2s 兜底
- [x] T5.3 验证：typecheck / eslint 改动文件无报错

## T6 验证收尾

- [x] T6.1 回归：trayLnk/DesktopLnk 既有行为（无 onProgress 兼容）+ 全部新增单测通过
- [x] T6.2 冒烟指引：真实环境验证 开机动画显示进度→完成后进桌面、桌面新增 lnk 后重启→增量更新、删除 lnk→同步移除、异常 20s 兜底、dev 模式不受影响

## 验证证据

- 单测：5 套件 27 用例全通过（desktopLnkScan 9 / scanCache 6 / runLimit 4 / desktopLnkScanProgress 5 / desktopLnkDownload 3）
- typecheck：本次改动文件无报错（仅剩用户脏工作区 `aiRuntime/core/tools/meta/exec/ToolCallProxy.ts:52` 既有错误，非本次变更引入）
- eslint：全部改动源文件与测试文件通过（exit 0）
- 集成核对：`main.ts` 注册 `registerScanProgressIpc` + `DesktopTrayLnk.init()`（fire-and-forget）；BootScreen invoke/listener 接入 `DesktopLnkScanState/DesktopLnkScanProgress`；`WALLBOOTED` 仅由 BootScreen 门控触发
