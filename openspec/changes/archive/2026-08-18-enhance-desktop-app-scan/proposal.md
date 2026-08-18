# Proposal: enhance-desktop-app-scan

## Why

当前桌面应用扫描仅覆盖桌面目录的 `.lnk`（用户桌面 + 公共桌面），存在三个体验问题：

1. **完整性不足**：大量应用只注册在开始菜单（`Start Menu\Programs`），未出现在桌面 → Launchpad/Dock/托盘「桌面应用」列表缺应用。
2. **每次启动重复扫描**：启动时即便结果未变化，也全量执行目录扫描、lnk 解析与图标提取，拖慢开机流程、开机画面无进度反馈、桌面图标晚出现。
3. **无开机进度门控**：`BootScreen` 在页面 `onload` 即进入桌面，与扫描完成时机脱节，后续页面依赖桌面图标 PNG，图标未生成完就进桌面会短暂空白。

## What Changes

### 1. 扫描来源扩展（完整性）

- 扫描来源合并为 4 个：**用户桌面 + 公共桌面 + 用户开始菜单 + 公共开始菜单**（开始菜单按需递归子目录）
- 桌面路径解析修正：支持 OneDrive 重定向（读取 `User Shell Folders` 注册表的 Desktop 值），公共桌面使用 `%PUBLIC%` 而非硬编码路径
- 去重：同一目标/名称的重复快捷方式合并，保证列表唯一

### 2. 扫描缓存（避免每次启动全量扫描）

- 持久化「来源签名 + 富化结果」：签名基于各来源目录的 `.lnk` 文件清单（路径 + mtime）
- 启动时先做轻量目录列取，签名一致 → 直接复用缓存富化数据（含 iconPath/targetPath），**不重跑** lnk 解析与图标提取
- 签名不一致 → 增量同步：仅对新增/变更的 lnk 做解析与图标提取，复用未变项缓存；完成后回写签名
- 现有 png 图标哈希缓存（`EXE_ICON_PATH/<hash>.png`）继续复用

### 3. 扫描性能优化（不阻塞启动）

- 目录读取改异步 `fs.promises`，消除同步阻塞主进程事件循环
- `downloadDesktopLnkIcon` 由串行 for 改为**有界并发池**（并发 4~6），lnk 解析并行、图标提取受控并发
- 启动链路保持 fire-and-forget，不 await 在启动序列中

### 4. 扫描进度 IPC + 开机门控（体验）

- 新增 IPC 通道：主进程推送 `desktop-lnk-scan-progress`（phase/done/total/percent/currentName），渲染侧可 `invoke` 拉取当前状态（避免漏订阅竞态）
- `BootScreen` 展示实时进度（百分比 + 当前应用名），收到 `done` 后才 `WALLBOOTED` 进入桌面
- 兜底：扫描 `error` 或 **20s 超时**强制放行；dev 模式与重启/关机流程行为不变

## Capabilities

### New Capabilities

- `desktop-app-scan`: 桌面应用扫描的全链路能力（多来源扫描、签名缓存、增量同步、并发解析、进度上报与开机门控）

### Modified Capabilities

- 无（现有 `openspec/specs/` 中无桌面扫描相关 spec）

## Impact

- 影响文件（预估）：主进程 `src/main/utils/desktopLnk.ts`、`nodeServer/store/desktopLnk/`（trayLnk/index）、`nodeServer/types/desktopLnk/`、`main/consts/index.ts`（IpcMainKey）、新增扫描进度服务；渲染层 `components/containers/background/index.tsx`（BootScreen）、`features/home/pages/Board/index.tsx`、`utils/ipcRenderer/` 复用
- 复用面：`getDeskLnkList`/`downloadDesktopLnkIcon` 被 trayLnk/DesktopLnk 复用，改动需保持兼容（可选参数、行为不变）
- 风险：中低——门控等待引入最长 20s 等待（有兜底）；增量同步为渐进增强；并发提取受文件系统 IO 与原生能力限制
- 验证：主进程新增逻辑 jest 单测（source 解析/签名比对/增量 diff/并发池）、typecheck/eslint、开机冒烟