# 第八期 P4 质量收口八路集成报告

> 基线：`vite` @ `9d2156204`
> 集成分支：`port/omp-p4-integration`
> 日期：2026-11-22

---

## 1. 合并顺序

1. P4-01 WhatsApp CJS：`1c2299715`
2. P4-02 Monaco ESM：`060328331`
3. P4-03 wiring 白名单：`4fc3e1ad4`
4. P4-04 性能拆分：`88800ef31`
5. P4-05 全量分片：`0dde5c148`
6. P4-06 UI 冒烟：`859ab38e1`
7. P4-07 浏览器真实 E2E：`39ad42be9`
8. P4-08 daemon 日志：`d28d0606b`

集成阶段额外修复：UI 冒烟改用 Ctrl+P 打开归档搜索入口，双主题 8/8 通过；清理 1 个测试文件末尾空行。

---

## 2. 集成验证

### 2.1 专项测试

`22 suites / 98 tests` 通过：

- WhatsApp 模块可导入、不再重复 require
- Monaco ESM 转译与 `useFileOperations.readonlyGlobs`
- `check:wiring` 白名单与失效检查
- 性能冒烟默认收集拆分
- 全量测试分片与报告
- UI 冒烟核心/面板
- 浏览器自动探测、native host 握手、真实 Edge tab 生命周期
- daemon 模块日志采集/脱敏/查询

### 2.2 外部验证

- `pnpm run test:perf:smoke`：`5 suites / 17 tests` 通过
- `pnpm run test:ui:smoke -- --theme=both`：`8/8` 通过
- `pnpm run check:wiring`：通过
- `pnpm run omp:shards -- --dry-run`：4 分片 / 3503 文件 / 29492 用例
- `pnpm run typecheck`：通过
- `pnpm run lint`：0 error，15 个既有 warning
- `pnpm run rules:check`：通过，12708 文件无注释溯源违规
- `git diff --check`：通过

---

## 3. 明确 skipped / 风险

- 全量 29492 用例未完整执行，仅 dry-run 分片 + 真实子集验证。
- Chrome Stable 157+ 移除 `--load-extension`，真实 E2E 在 Chromium 下会失败；已用 Edge 实测通过。
- Firefox 标签页生命周期仍显式 SKIP。
- UI 冒烟依赖现有 DOM class/testid 与中英文案，UI 调整后需同步维护。
- daemon 模块日志为内存环形缓冲，换届后历史日志不保留。

---

## 4. 结论

P4 质量收口八路可合入 `vite`；测试基础设施、真实浏览器 E2E、UI 冒烟与 daemon 日志均已落地。
