# 六期 WS-CM CM4~CM5 验收证据

> 执行分支：`port/omp-w12-cm`
> 执行日期：2026-11-17
> 基线提交：`7281da430`
> 验收用例：
> - `src/main/utils/aiRuntime/ide/chat/commit/__tests__/selectiveUnicodeFidelity.test.ts`（CM4）
> - `src/main/utils/aiRuntime/ide/chat/commit/__tests__/selectivePatchFidelity.test.ts`（CM4 路径编码）
> - `src/main/utils/nodeServer/server/ideAsync/__tests__/gitOpsSelectiveE2E.test.ts`（CM5）
> - `src/main/utils/nodeServer/server/ideAsync/__tests__/gitOpsSelective.test.ts`（CM5 RPC 选项）
> 验证方式：全部使用系统临时目录中的真实 git 仓库，经 RPC/草稿/私有索引/共享索引真实提交链；仅“原生 diff 失败回退”用注入失败执行器触发故障，其余 git 操作均为真实命令。

## 1. 上一批审计结论

- CM1~CM3 已合并（`2fcf319a7`、`ed7c2ed54`、`11a7d8854`），每代理编辑日志、行级归属、私有索引 + CAS 提交、`noVerify`/repo/草稿保留、BOM/非 UTF-8/symlink/mode/首次提交均已存在，未重复实现。
- 既有选择性提交 API（`git:commitSelective` 的 `threadId`/`agentId`/`agents`/`mode`/`subject`/`body`/`fixes`/`amend`/`noVerify`/`repo`）与草稿摘要字段保持兼容；本批只做增量。
- 审计发现的真实缺口：
  1. 路径编码未覆盖“逐字头可回读”判定，未提供原生失败回退；
  2. HEAD 前移冲突只返回笼统错误，无法定位冲突路径；
  3. RPC 无任何显式选择入口，二进制等无行归属的整文件改动无法端到端提交；
  4. 缺少多代理 + 用户混合、首次提交、hooks 的 RPC 端到端用例与证据。
- 证据文档：本文件；用例落点见上。

## 2. CM4 场景覆盖

| 场景 | 验收内容 | 结果 |
|---|---|---|
| Unicode 文本文件名 | 中文、emoji、NFC/NFD 组合字符、ZWJ 家庭 emoji、含空格名逐字提交，`ls-tree` 与 `cat-file` 均保留原名 | 通过 |
| Unicode 二进制文件名 | `图片😀.png`、`assets/数据😀.bin`、含空格二进制经 native diff/patch 往返，文件名与字节一致 | 通过 |
| 路径编码 | 引号/反斜杠/制表/控制字节转 C 引号；Unicode 与空格保持逐字；头可回读 | 通过 |
| native diff 失败回退 | 带文本快照的整体改动在原生失败时回退逐字补丁（模式变更保持 100644→100755） | 通过 |
| native diff 失败无快照 | 二进制无文本快照时明确报错，不静默丢改动，HEAD 不变 | 通过 |
| 冲突可见 | HEAD 前移且选中行冲突时拒绝提交，错误指名 `a.txt`，HEAD 与工作区保持 | 通过 |

## 3. CM5 场景覆盖

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 多代理 + 用户混合 | `agents: '*'` 只提交 main 与子代理改动；用户同文件另一行与未跟踪文件保留；剩余草稿含 `a.txt`/`user.txt` 且无预选 | 通过 |
| 二进制 + 首次提交 | 无 HEAD 时经 `take` 选中 `logo.bin`，根提交只含 `first.txt` 与 `logo.bin`，`user.txt` 保留；二进制字节一致 | 通过 |
| hooks | 默认执行 `pre-commit` 并阻断提交；`noVerify: true` 跳过后成功提交且钩子未运行（marker 不存在） | 通过 |
| RPC 显式选择 | `only` 收敛路径、`drop` 移除选择后只提交保留内容 | 通过 |
| Unicode 经 RPC | `中文😀.txt`、`cafe\u0301.txt` 提交后路径与内容逐字一致 | 通过 |

## 4. 验证命令与结果

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/chat/commit \
  src/main/utils/nodeServer/server/ideAsync/__tests__/gitOpsSelective.test.ts \
  src/main/utils/nodeServer/server/ideAsync/__tests__/gitOpsSelectiveE2E.test.ts \
  --runInBand --forceExit
```

结果：9 套 / 40 用例通过。

```bash
pnpm exec eslint <本批改动文件>
pnpm run typecheck
pnpm run rules:check
```

结果：eslint 无报错；typecheck 通过；rules:check 通过（注释溯源扫描 10906 个文件无违规）。

## 5. Windows 跳过项

- 引号/反斜杠/控制字符文件名用例：Windows 文件系统不允许这些字符，用例内按平台返回（POSIX 生效）。
- mode/符号链接集成用例沿用 CM3 既有平台判定：Windows 不保留可执行位；符号链接需开发者模式或管理员权限（本机不可用）。
- 其余 Unicode（中文/emoji/组合字符/空格）与二进制用例均在 Windows 实机通过。

## 6. 残余风险

- 原生 diff 失败回退仅覆盖带文本快照的整体改动；二进制在原生失败时按设计明确报错，未内置二进制补丁自渲染。
- 注入失败执行器只替换 diff 生成步骤，提交链（apply/commit-tree/update-ref/共享索引）仍为真实 git。
- RPC 的 `take` 语义为“整路径全选”，部分归属文件若整路径 `take` 会包含他方行；按代理归属提交应使用 `agents` 作用域。
