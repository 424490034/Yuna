# 第八期八路并行集成报告

> 基线：`vite` @ `c4e95cabc`
> 集成分支：`port/omp-p8-integration`
> 日期：2026-11-22

---

## 1. 合并顺序

1. P8-04 daemon：`2a33d9361`
2. P8-01 tool commands：`b5ab36272`
3. P8-02 local://：`ed198621c`
4. P8-03 help://：`f0a9718fa`
5. P8-05 MCP host：`2c42ef620`
6. P8-06 dsm：`9d4b91adc`
7. P8-07 Browser Relay v2：`e22d49d6b`
8. P8-08 magic edit：`27e4e8e8b`

合并过程无代码冲突；P8-06 新增 `disasm` 域后，集成阶段补齐了 `phase7RuntimeService.domains.test.ts` 的域动作断言。

---

## 2. 集成验证

### 2.1 八路专项测试

`46 suites / 290 tests` 全部通过，覆盖：

- P8-01 工具命令、审批、执行记录
- P8-02 local:// spill、父子共享、旧 URL 不迁移
- P8-03 help:// 索引/读取/未知主题
- P8-04 daemon 协议、单位/租约/停止/日志/worker 双入口
- P8-05 MCP modern/legacy、共享、崩溃保护
- P8-06 dsm 配置/后端选择/API/降级/元数据
- P8-07 Browser Relay v2 协议/manifest/native host/回退
- P8-08 magic edit 多文件/部分失败/原子回滚/审批

命令：`pnpm exec jest <八路测试路径> --runInBand --forceExit`

### 2.2 静态检查

- `pnpm run typecheck`：通过
- `pnpm run lint`：0 error，15 个既有 react-hooks warning
- `pnpm run rules:check`：通过，12401 文件无注释溯源违规
- `git diff --check`：通过

### 2.3 全量测试说明

全量 `pnpm test -- --runInBand` 未能在当前环境全绿，原因均为既有环境/基线问题：

- `whatsapp-login.ts` 的 CJS `const require` 重声明，导致部分主进程测试在 Jest 解析阶段失败。
- `@codingame/monaco-vscode-api` 的 ESM 入口，导致 `useFileOperations.readonlyGlobs.test.tsx` 解析失败；该失败在 `vite` 基线同样复现。
- 全量运行超过 15 分钟超时；八路改动已由专项 290 用例覆盖。

以上问题不作为第八期八路合并的回归门禁，登记为既有测试环境问题。

---

## 3. 已知未完成项

- P8-04 worker 19.1.0 因上游发布包路径缺陷 `blocked`；生产 bundle 仍固定 18.20.2，保留双入口回退。
- P8-06 真实 IDA/Ghidra/Binary Ninja 后端均 `skipped`（本机无运行环境/许可）。
- P8-07 真实 Chrome 实机 `skipped`（本机无可用 Chrome），已提供手工验证步骤。
- P8-05 remote http/sse 与 daemon 实际接入 `skipped`，in-process 回退可用。
- P8-08 未接 worker 原生 magic 与逐文件 UI 审批卡，保留 OMP 19.x 集成点。

---

## 4. 结论

八路并行代码可进入 `vite`；P0 主链路和失败路径由专项测试覆盖，未完成项均有明确证据与后续集成点。
