# 下载中心性能基准

本基准用于在固定机器上回归下载中心服务端历史与通知查询，并复用桌面列表、滚动定位、筛选排序与检查器切片的真实纯函数，覆盖 1 万任务、每任务 10 个文件、1000 个节点、30 天活动与传输统计。桌面端实际渲染与交互仍以实机验收为准。

## 1. 运行

```bash
# 默认 1 万任务、每任务 10 个文件、1000 个节点、5 轮
pnpm run bench:download-center

# 自定义规模与阈值
pnpm run bench:download-center -- \
  --tasks 10000 --files 10 --peers 1000 --iterations 5 \
  --max-p95-ms 250 --max-write-ms 30000 --max-desktop-ms 100 --strict

# 机器可读输出
pnpm run bench:download-center -- --json
```

## 2. 指标

| 指标 | 含义 |
| --- | --- |
| `write` | 首次写入 1 万条历史并同步 SQLite 的耗时 |
| `history.first-page` | 第一页历史查询 |
| `history.complete-page` | 按完成状态筛选第一页 |
| `history.deep-page` | 接近末尾的深分页 |
| `history.range` | 7 天时间范围筛选 |
| `activity.30d` | 30 天活动日聚合 |
| `transfer.30d` | 30 天传输统计 |
| `notifications.page` | 通知分页 |
| `RSS` | 进程常驻内存 |
| `desktop.virtual-window` | 1 万任务虚拟窗口计算（每轮 2000 次） |
| `desktop.scroll-target` | 方向键/深链滚动定位计算（每轮 2000 次） |
| `desktop.filter-sort` | 1 万任务筛选与排序 |
| `desktop.inspector.files` | 大文件列表首屏切片（5000 个文件） |
| `desktop.inspector.peers` | 千级节点首屏切片（1000 个节点） |

`--strict` 默认要求服务端查询 p95 不超过 250 ms、写入不超过 30000 ms、桌面指标 p95 不超过 100 ms；可用 `--max-p95-ms`、`--max-write-ms` 与 `--max-desktop-ms` 调整。阈值只用于同机回归，不作为跨机器绝对承诺。`--peers` 控制节点规模，默认 1000；桌面文件切片固定按 5000 文件样本执行。

## 3. 基线记录

本机 Windows、Node `24.13.0`、`node:sqlite` 回退驱动、1 万任务 / 每任务 10 文件 / 1000 节点 / 5 轮。

改造前服务端基线：

```text
write: ~12786 ms
history.first-page   p95 2.3 ms
history.complete-page p95 15.2 ms
history.deep-page    p95 23.4 ms
history.range        p95 1.4 ms
activity.30d         p95 6.3 ms
transfer.30d         p95 0.6 ms
notifications.page   p95 0.7 ms
RSS: ~351.6 MiB
```

改造后服务端与桌面共享逻辑：

```text
write: ~12166 ms
history.first-page   p95 1.8 ms
history.complete-page p95 15.6 ms
history.deep-page    p95 26.7 ms
history.range        p95 1.4 ms
activity.30d         p95 6.8 ms
transfer.30d         p95 0.5 ms
notifications.page   p95 0.9 ms
RSS: ~320.4 MiB

桌面首屏挂载：任务 20 行 / 文件 100 行 / 节点 100 行
desktop.virtual-window  p95 0.73 ms
desktop.scroll-target   p95 0.70 ms
desktop.filter-sort     p95 5.04 ms
desktop.inspector.files p95 0.12 ms
desktop.inspector.peers p95 0.02 ms
```

服务端数值受磁盘、杀毒扫描与 SQLite 驱动影响，写入波动较大；桌面指标为纯计算耗时，用于观察窗口计算与切片是否退化。写入包含 JSON 与 SQLite 双写，属于首次迁移或大批量导入路径；日常增量写入远小于该规模。

### 3.1 2026-11-20 自动化验收复测

本机 Windows、Node `24.13.0`（低于 `engines.node` 的 `>=24.15.0`，正式发布仍需高版本复跑）、`node:sqlite` 回退驱动，执行 `pnpm run bench:download-center -- --strict --json`，退出码 0，服务端查询 p95 ≤ 250 ms、写入 ≤ 30000 ms、桌面指标 p95 ≤ 100 ms 全部达标：

```text
write: 9850.8 ms
history.first-page    p95 1.25 ms
history.complete-page p95 11.69 ms
history.deep-page     p95 17.82 ms
history.range         p95 1.13 ms
activity.30d          p95 5.31 ms
transfer.30d          p95 0.27 ms
notifications.page    p95 0.61 ms
RSS: 343.8 MiB

桌面首屏挂载：任务 20 行 / 文件 100 行 / 节点 100 行
desktop.virtual-window  p95 0.71 ms
desktop.scroll-target   p95 0.47 ms
desktop.filter-sort     p95 2.32 ms
desktop.inspector.files p95 0.05 ms
desktop.inspector.peers p95 0.01 ms
desktop RSS: 334.5 MiB
```

`scripts/bench-download-center-desktop.ts` 作为共享纯函数库被主基准脚本复用，未单独注册 npm 命令；桌面阈值通过主脚本 `--max-desktop-ms`（默认 100 ms）与 `--strict` 校验。本轮结果相对 3 节记录整体持平或更低，未发现窗口计算、滚动定位、筛选排序与检查器切片退化。

## 4. 桌面渲染边界

- 任务列表按固定行高虚拟化，1 万任务首屏只挂载约 20 行；方向键、深链、筛选后定位通过 `scrollToIndex` 滚动到目标行。
- 检查器文件列表首屏 100 行，每次追加 100 行；节点列表首屏 100 行，每次追加 100 行。筛选、全选、反选与保存仍作用于完整筛选结果，不受渲染上限影响。
- 本脚本验证窗口计算、滚动定位、筛选排序与切片耗时，不代替真实 Electron 渲染、DOM 布局、GPU 合成与 aria2 实际任务回报。
- 当前环境未建立 1 万条真实任务与千级 Peer 的桌面实机场景，也未在明暗主题下核对滚动与检查器视觉；相关验收项在 backlog 中保持 `[ ]`，发布前需在桌面端补验。

## 5. 边界

- 基准使用 `node:sqlite`；`better-sqlite3` ABI 匹配时数值会不同，应在相同驱动下对比。
- 不覆盖 aria2 实际下载吞吐、媒体转码、插件沙箱与浏览器渲染。
- 大种子、千级 Peer 与长历史 UI 滚动仍需桌面端实机基准；本脚本只保证服务端查询路径与桌面纯计算路径没有明显退化。
