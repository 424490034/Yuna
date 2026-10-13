# advisor 端到端（CDP）验证清单

> 目的：验证 C2 advisor 全链路（配置 → 主轮后第二模型审阅 → 下一轮注入旁注 → UI 提示）。
> 前置 SOP 见 [agent-debug.md](./agent-debug.md)。本清单为**人工/脚本可执行**步骤（需真实第二模型账号）。

---

## 一、前置

1. `pnpm start:debug:ide`（CDP 9223，ready-ide.json）。
2. 至少配置两个模型：主对话模型 + 一个**不同的**第二模型（建议便宜/快，如 deepseek-flash），并确保其 API Key 可用。
3. `node scripts/cdp-driver.mjs` 可驱动。

---

## 二、步骤与断言

| # | 操作 | 断言 |
|---|------|------|
| 1 | 设置 → **通用 → 辅助角色模型 → 旁路审阅**，选第二模型 | 下拉项出现「旁路审阅」；选择后 `settings:get` 的 `roleModels.advisor` 非空 |
| 2 | 发起一轮**多步任务**（如「读取 package.json 并总结」触发 read/grep） | 主轮正常完成 |
| 3 | 观察轮末 | 出现 toast「旁路审阅：N 条旁注 — …」；主进程日志出现 `[ide-agent] advisor 审阅完成: threadId=…, notes=N` |
| 4 | 观察**下一轮** | 主进程日志出现 `[ide-agent] advisor 旁注注入: threadId=…, notes=N`；下一轮请求 messages 末尾含 `<advisor-notes>…</advisor-notes>` |
| 5 | 同一轮内多 step | 旁注仅注入一次（原子取出），后续 step 复用同一文本（`consumedAdvisorNoteTexts`） |
| 6 | 不再需要时清空「旁路审阅」 | 后续轮**无** advisor 日志、**无** toast（零开销分支） |
| 7 | advisor 只读性 | 观察 advisor 若调用工具，仅为 read/grep/glob/ast_grep/list_dir；**不得**出现 write/edit/bash |

### 自动化断言（可选，CDP）
- DOM：`document.querySelector('.ref-uterm-notice-toast')?.textContent` 含「旁路审阅」。
- 日志：主进程日志文件（`~/.yuna/logs` 或 aiLogger 输出）grep `[ide-agent] advisor`。
- 请求：CDP 拦截/读取下一轮 provider 请求体，断言 messages 含 `<advisor-notes>`。

---

## 三、已知边界

- UI 为**轻量 toast**（非持久卡片）；旁注的"持久可见"由注水到主模型上下文间接体现。
- advisor 默认**不授予**写/命令工具（只读核验）。
- 每轮都会触发审阅（A2=a）；对长会话有第二模型的成本影响，未配置角色即零开销。
- 若第二模型报错/超时：静默 fail-open（不产生旁注，不影响主轮）。
