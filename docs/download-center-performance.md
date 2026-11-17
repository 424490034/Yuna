# 下载中心性能基准

本基准用于在固定机器上回归下载中心服务端历史与通知查询，覆盖 1 万任务、每任务 10 个文件、30 天活动与传输统计。桌面端列表滚动、虚拟列表与检查器交互不属于本脚本范围。

## 1. 运行

```bash
# 默认 1 万任务、每任务 10 个文件、5 轮
pnpm run bench:download-center

# 自定义规模与阈值
pnpm run bench:download-center -- \
  --tasks 10000 --files 10 --iterations 5 \
  --max-p95-ms 250 --max-write-ms 30000 --strict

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

`--strict` 默认要求查询 p95 不超过 250 ms、写入不超过 30000 ms；可用 `--max-p95-ms` 与 `--max-write-ms` 调整。阈值只用于同机回归，不作为跨机器绝对承诺。

## 3. 基线记录

本机 Node `24.13.0`、`node:sqlite` 回退驱动、1 万任务 / 每任务 10 文件 / 5 轮：

```text
write: ~9000 ms
history.first-page   p95 ~1.1 ms
history.complete-page p95 ~11.7 ms
history.deep-page    p95 ~17.8 ms
history.range        p95 ~1.1 ms
activity.30d         p95 ~5.1 ms
transfer.30d         p95 ~0.2 ms
notifications.page   p95 ~0.5 ms
RSS: ~350 MiB
```

写入包含 JSON 与 SQLite 双写，属于首次迁移或大批量导入路径；日常增量写入远小于该规模。

## 4. 边界

- 基准使用 `node:sqlite`；`better-sqlite3` ABI 匹配时数值会不同，应在相同驱动下对比。
- 不覆盖 aria2 实际下载吞吐、媒体转码、插件沙箱、浏览器渲染与桌面端虚拟列表。
- 大种子、千级 Peer 与长历史 UI 滚动仍需桌面端实机基准；本脚本只保证服务端查询路径没有明显退化。
