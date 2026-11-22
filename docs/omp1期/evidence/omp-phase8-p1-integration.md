# 第八期 P1 八路并行集成报告

> 基线：`vite` @ `bd4c7d5f9`
> 集成分支：`port/omp-p1-integration`
> 日期：2026-11-22

---

## 1. 合并顺序

1. P1-01 会话索引：`45933ca21`
2. P1-02 异步通知：`2aebd7b63`
3. P1-03 审批记录：`c801477d0`
4. P1-04 provider refusal：`eb8ef2e4e`
5. P1-05 用量账本：`58e9db9ce`
6. P1-06 shell 执行：`69c28ed3c`
7. P1-07 provider/catalog：`807c0a1fb`
8. P1-08 worktree/OVNFS：`2cd2ad6ee`

八条分支按顺序合并，无代码冲突。

---

## 2. 集成验证

### 2.1 专项测试

`70 suites / 439 tests` 全部通过，覆盖：

- 会话索引、archive 搜索、中文分词
- 异步通知、stalled waiters、loop-end wire
- 审批记录、回放、拒绝/取消
- provider refusal 分类与重试门控
- 用量账本、聚合、side channels
- shell 进程、命令宿主、patch URL
- Kiro/Devin/Modal/Bifrost provider 目录、凭据门控、OAuth 骨架
- worktree backend、OVNFS checkout/task record、Windows 路径降级

命令：`pnpm exec jest <P1 测试路径> --runInBand --forceExit`

### 2.2 静态检查

- `pnpm run typecheck`：通过
- `pnpm run lint`：0 error，15 个既有 react-hooks warning
- `pnpm run rules:check`：通过，12504 文件无注释溯源违规
- `git diff --check`：通过

---

## 3. 明确 skipped / 风险

- 真实 Kiro/Devin OAuth、Modal/Bifrost 凭据未实测，按 `skipped` 处理；无凭据返回明确错误。
- P1-06 使用真实系统 shell，未接入 OMP 嵌入 bash 引擎与全量 builtins。
- P1-08 无 OVNFS 二进制，真实 daemon 链路未实测；本机 CoW 返回 `ENOSYS`，明确降级 `rcopy`。
- 会话索引未在真实 Electron 运行时验证 FTS5；缺失时降级 `unavailable`，不崩溃。
- 审批记录、用量账本、provider catalog 的 UI/RPC 接线留待集成后切片。

---

## 4. 结论

P1 八路代码可合入 `vite`；核心链路和失败路径由 439 个专项用例覆盖，未完成项均有明确证据和后续接线点。
