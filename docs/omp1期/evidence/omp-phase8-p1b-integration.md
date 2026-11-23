# 第八期 P1 收尾八路集成报告

> 基线：`vite` @ `585bc1181`
> 集成分支：`port/omp-p1b-integration`
> 日期：2026-11-22

---

## 1. 合并顺序

1. P1-09 TTS：`b35d01515`
2. P1-10 IRC mesh：`70bfc5021`
3. P1-11 stats range：`7ded86604`
4. P1-12 正则/工具库：`927e39b5c`
5. P1-13 commit：`304894f67`
6. P1-14 spotlight：`9267fe8fb`
7. P1-15 LSP：`5bb59e02f`
8. P1-16 computer：`f5131fe41`

合并时仅 `daemon/unified/modules.ts` 出现内容冲突，已按并集保留 `agentMeshModule` 与 `speechDaemonModule`；另清理了 mesh 测试文件末尾空行。

---

## 2. 集成验证

### 2.1 专项测试

`67 suites / 515 tests` 通过，`4 tests / 3 suites` 为既有平台 opt-in skipped：

- TTS shell speech、daemon speech、checkpoint
- IRC mesh 握手、路由、实例隔离、单实例回归
- stats range client、DB 写锁、side-channel
- 线性时间正则、bounded-json、spill URL
- commit preview、line delta、reorder/replay
- spotlight intent/passage/邻接
- LSP completeness、nested root、symbol lookup
- computer covered/minimized、Windows 实机、Wayland/macOS 降级

命令：`pnpm exec jest <P1 收尾测试路径> --runInBand --forceExit`

### 2.2 静态检查

- `pnpm run typecheck`：通过
- `pnpm run lint`：0 error，15 个既有 react-hooks warning
- `pnpm run rules:check`：通过，12568 文件无注释溯源违规
- `git diff --check`：通过

---

## 3. 明确 skipped / 风险

- speech daemon worker 可执行文件未接入，当前默认进程内回退。
- IRC mesh 默认关闭，需显式 `irc.mesh=true`；远端子代理 URL 语义未扩展。
- stats 范围读为同步构建，超时不能中断已开始计算。
- 线性正则不支持环视/反向引用/Unicode 属性；TTSR 规则会跳过而非回退原生回溯。
- macOS/Linux 电脑控制真机读取 `skipped`（当前 Windows）；Wayland 原生协议未接入。
- 真实语言服务器冷启动 E2E 未执行。

---

## 4. 结论

P1 收尾八路可合入 `vite`；核心链路与失败路径由 515 个专项用例覆盖，未完成项均有明确证据和后续接线点。
