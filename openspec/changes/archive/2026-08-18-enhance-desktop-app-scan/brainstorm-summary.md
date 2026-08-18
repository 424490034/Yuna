# Brainstorm Summary: enhance-desktop-app-scan

> Design 阶段 brainstorming 恢复检查点（design 完成后归档）。

## 变更目标

增强桌面应用扫描：覆盖完成度（累加开始菜单）、启动加速（签名缓存免重复扫描）、开机体验（IPC 进度展示 + 门控）。

## 已确认设计决策（全部经用户确认）

1. **多来源扫描**：用户桌面 + 公共桌面（仅顶层）+ 用户开始菜单 + 公共开始菜单（递归 Programs 子目录）；桌面路径优先读注册表 `User Shell Folders\Desktop`（降级 `os.homedir()/Desktop`，兼容 OneDrive 重定向）；公共路径用 `%PUBLIC%`。
2. **桌面优先去重**：同一应用（`targetPath` 相同）同时存在桌面与开始菜单时仅保留桌面项；`lnkPath` 天然唯一。
3. **签名缓存**：electron-store 持久化 `{ signature, lnkFiles, updatedAt }`；签名 = 各来源 `.lnk` 文件 `[{path, mtimeMs}]` 排序哈希；一致直接复用富化数据（iconPath/targetPath），不一致按文件粒度增量 diff（新增→解析、变更→重解析、删除→两端移除）。
4. **并发提取**：有界并发池（并发 4）+ 可选 `onProgress({done,total,currentName})`，无回调行为与旧版一致；目录读取改 `fs.promises` 异步。
5. **IPC 进度 + 开机门控**：`DesktopLnkScanProgress` 单例状态机（idle/running/done/error）+ `broadcastToAllWindows` 推送 + `ipcMainHandle` 拉取（防漏订阅竞态）；BootScreen 展示进度条 + 当前应用名；**严格等全部扫描 + PNG 生成完成**才 `WALLBOOTED`，done/error/**20s 超时**兜底；`dir<0` 重启/关机分支与 dev 模式不受影响。
6. **UI 模式**：taste-skill。
7. **性能范围**：并发优化，不做目录监听增量。进入桌面门控：严格等全部完成；超时兜底 20s。

## 用户在 open 阶段的附加输入

- 桌面应用当前大量"不在桌面"未扫描到 → 累加开始菜单快捷应用（完整性）。
- 扫描一次后不必每次启动重复扫描（缓存）。
- 性能：扫描同时不能影响应用启动；BootScreen 直接展示当前扫描进度。
- 后续页面依赖桌面图标 icon → 必须等全部扫描 + 对应 png 生成后再进桌面。

## 流程状态

- phase: design（design.md 已定稿，delta spec 已同步）
- 下一步：设计 guard --apply → 流转 build