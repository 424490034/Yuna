# 第八期接线与平台收尾八路集成报告

> 基线：`vite` @ `31865222e`
> 集成分支：`port/omp-p1c-integration`
> 日期：2026-11-22

---

## 1. 合并顺序

1. P1-17 内建 coreutils：`2d53ac437`
2. P1-18 Browser 原生能力：`543643157`
3. P1-19 Browser 面板：`a323798f5`
4. P1-20 provider UI：`0ad6dea41`
5. P1-21 会话搜索 UI：`9d4312178`
6. P1-22 observability UI：`30fb986e9`
7. P1-23 daemon 模块：`7a9323e9c`
8. P1-24 computer 平台：`85ee62ebe`

冲突处理：`features/yuna/styles/index.css` 同时新增归档搜索与可观测性样式，已并集保留并关闭 CSS 块；另清理 3 个文件末尾空行。

---

## 2. 集成验证

### 2.1 专项测试

`66 suites / 433 tests` 通过，`4 suites / 7 tests` 为既有平台 opt-in skipped：

- 内建 coreutils 派发、跨平台与回退
- Browser 原生窗口、page-shot、select-options、unit-lease、scratch-page
- Browser side panel、overlay、teach
- provider 账户与模型目录 RPC/UI
- 会话归档搜索 RPC/UI
- 审批回放、用量账本范围统计、spotlight 片段
- MCP/dsm/browser/speech/agents daemon 模块
- computer Wayland 探测与 macOS 读取

命令：`pnpm exec jest <P1 收尾测试路径> --runInBand --forceExit`

### 2.2 静态检查

- `pnpm run typecheck`：通过
- `pnpm run lint`：0 error，15 个既有 react-hooks warning
- `pnpm run rules:check`：通过，12638 文件无注释溯源违规
- `git diff --check`：通过

---

## 3. 明确 skipped / 风险

- 真实 Chrome 面板/overlay/teach 未实机验证，已提供手工步骤。
- 真实 Kiro/Devin OAuth、Modal/Bifrost 凭据未实测，返回明确 `skipped`。
- P1-22 实机 UI 走查受 Electron GPU/网络进程崩溃限制，仅完成 jsdom 组件验证。
- Wayland PipeWire 原生消费端、窗口枚举、AT-SPI/AX 注入未接入；macOS AX/输入注入仍为只读。
- 内建 shell 尚未接入 `run_command` 执行链（属 P1-06 接线范围）。
- daemon 模块不暴露统一 logs；MCP 换届为惰性重建，未跨 re-exec 保留上游进程。

---

## 4. 结论

接线与平台收尾八路可合入 `vite`；核心链路和失败路径由 433 个专项用例覆盖，未完成项均有明确证据与后续接线点。
