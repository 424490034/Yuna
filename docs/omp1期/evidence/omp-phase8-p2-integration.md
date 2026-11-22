# 第八期 P2 集成硬化八路集成报告

> 基线：`vite` @ `a3f1935aa`
> 集成分支：`port/omp-p2-integration`
> 日期：2026-11-22

---

## 1. 合并顺序

1. P2-01 shell runtime：`061c5b9e8`
2. P2-02 MCP remote：`3d585878e`
3. P2-03 dsm prelude：`5748d8d09`
4. P2-04 Browser E2E：`89bd9d863`
5. P2-05 magic native：`e557424cb`
6. P2-06 UI hardening：`58d1827d5`
7. P2-07 computer deep：`87a2d1394`
8. P2-08 session index hardening：`63c7d2f43`

合并过程无代码冲突；另清理 1 个文件末尾空行。

---

## 2. 集成验证

### 2.1 专项测试

`61 suites / 426 tests` 通过，`4 suites / 7 tests` 为既有平台 opt-in skipped：

- run_command 内建/工具命令前置派发与回退
- MCP remote Streamable HTTP / SSE / 鉴权重连
- dsm eval prelude 与 Ghidra 受管安装探测
- Browser 动态端口、daemon 接管、E2E 夹具
- magic 原生探测、逐文件审批、回退
- provider/归档/可观测性/spotlight UI 硬化
- Wayland PipeWire、macOS AX/输入
- 会话索引跨进程锁、损坏恢复与清理

命令：`pnpm exec jest <P2 硬化测试路径> --runInBand --forceExit`

### 2.2 静态检查

- `pnpm run typecheck`：通过
- `pnpm run lint`：0 error，15 个既有 react-hooks warning
- `pnpm run rules:check`：通过，12681 文件无注释溯源违规
- `git diff --check`：通过

---

## 3. 明确 skipped / 风险

- 真实 Chrome/relay 腿在本环境缺失时明确 skipped，已提供夹具与手工步骤。
- 真实 Ghidra/JDK/PyGhidra、IDA、Binary Ninja 未实测；受管安装采用用户提供归档，不静默下载。
- macOS/Linux 真实电脑控制需对应主机复验；Wayland PipeWire 需外部节点 id。
- 当前 worker 仍固定 18.20.2，原生 magic 会按明确原因回退本地完成器。
- 真实 OAuth 远程 MCP 未联网实测；host 层透出 401/403 与 `WWW-Authenticate`。
- P2-06 实机明暗视觉走查仍需在可交互桌面复跑。

---

## 4. 结论

P2 集成硬化八路可合入 `vite`；核心链路与失败路径由 426 个专项用例覆盖，未完成项均有明确证据与后续验证步骤。
