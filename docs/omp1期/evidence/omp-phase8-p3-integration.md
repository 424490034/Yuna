# 第八期 P3 发布准备八路集成报告

> 基线：`vite` @ `10a934dae`
> 集成分支：`port/omp-p3-integration`
> 日期：2026-11-22

---

## 1. 合并顺序

1. P3-01 worker staging：`8d8626b78`
2. P3-02 native host 打包：`8bbe3183f`
3. P3-03 MCP OAuth：`faead7d1a`
4. P3-04 索引 FTS 降级：`f705da811`
5. P3-05 daemon E2E：`1a26236dd`
6. P3-06 UI a11y：`b703ca801`
7. P3-07 性能冒烟：`097154d7d`
8. P3-08 打包资源校验：`dc2fa952d`

合并过程无代码冲突；另清理 1 个证据文件末尾空行。

---

## 2. 集成验证

### 2.1 专项测试

`28 suites / 168 tests` 通过，`1 test` 为引擎包缺失 skipped：

- worker 19.0.1 staging 构建/握手/native
- native host exe 优先、`.cmd` 回退、安装/升级/回滚
- MCP OAuth 刷新、401/403 重新附加、脱敏
- 会话索引 FTS 探测、LIKE 降级、损坏恢复
- 五类 daemon 模块 E2E
- 新面板 a11y/键盘/i18n
- shell/index/stats/browser 性能冒烟
- 打包资源清单与安装布局

### 2.2 静态检查

- `pnpm run typecheck`：通过
- `pnpm run lint`：0 error，15 个既有 react-hooks warning
- `pnpm run rules:check`：通过，12703 文件无注释溯源违规
- `git diff --check`：通过
- `pnpm run check:package-resources`：通过
- `pnpm run test:perf:smoke`：`5 suites / 17 tests` 通过

---

## 3. 明确 skipped / 风险

- worker 19.1.0 仍被上游发布包路径缺陷阻断；生产 pin 保持 18.20.2 未变。
- 未提交 native host `.exe` 二进制或签名，发布流水线需放入 `resources/browser-relay/native-host/bin/win32-<arch>/`。
- 真实 OAuth、真实 Chrome 注册、真实 Ghidra/IDA/Binja 未联网/实机验证。
- FTS 降级通过注入真实探测路径验证，未在 Electron 运行时复验。
- 真实浏览器 relay E2E 因缺少引擎包 skipped。
- 实机明暗 UI 走查仍需可交互桌面复跑。

---

## 4. 结论

P3 发布准备八路可合入 `vite`；发布前检查、回归和资源布局已就绪，剩余项均为环境/上游阻断。
