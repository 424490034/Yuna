# P13 平台原生包矩阵校验证据

> 范围：`scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs` 校验接入、`package.json` scripts、Jest 夹具与本文档。
> 约束：只读校验，不下载、不修改任何包；不改根 `pnpm-lock.yaml`、`build/**` 产物与业务源码。

---

## 1. 结论

- 新增独立矩阵校验脚本，覆盖 `win32-x64` / `win32-arm64` / `darwin-x64` / `darwin-arm64` / `linux-x64` / `linux-arm64` 六个目标。
- 校验三类布局：`build/ide/vendor`、`build/ide/dist/node_modules`、`build/ide-tool-poc/node_modules`；也支持显式 `--root`。
- `bundle-ide-tool.mjs` 在 `vendor → dist/node_modules` 映射完成后、握手自检前接入当前平台校验，失败立即终止。
- arm64 目标版本缺失时，只允许 `JS 19.2.1 + leaf 19.2.0` 的显式回退并输出告警；其他不一致一律失败。
- 本次未运行 pnpm、typecheck、lint、Jest；已用临时夹具直接执行脚本完成四类行为验证。

---

## 2. 校验规则

### 2.1 矩阵与条目

| 平台标签 | 平台 leaf 包 |
|---|---|
| `win32-x64` | `@oh-my-pi/pi-natives-win32-x64` |
| `win32-arm64` | `@oh-my-pi/pi-natives-win32-arm64` |
| `darwin-x64` | `@oh-my-pi/pi-natives-darwin-x64` |
| `darwin-arm64` | `@oh-my-pi/pi-natives-darwin-arm64` |
| `linux-x64` | `@oh-my-pi/pi-natives-linux-x64` |
| `linux-arm64` | `@oh-my-pi/pi-natives-linux-arm64` |

每个目标校验：

1. `@oh-my-pi/pi-natives/package.json` 存在且 `version` 非空。
2. `@oh-my-pi/pi-natives/native/index.js` 存在。
3. 对应平台 leaf 包目录与 `package.json` 存在。
4. leaf `version` 与 JS 主包 `version` 严格一致。
5. leaf `main` 声明的入口文件存在。
6. JS 版本与期望引擎版本一致（期望版本优先取已安装的 `@oh-my-pi/pi-coding-agent`，其次取最近布局清单中的精确依赖声明，再次取 `build/ide-tool-poc/package.json` 的精确 pin，最后回退为 JS 自身版本）。

### 2.2 根目录解析

显式 `--root` 依次尝试：

1. `<root>/@oh-my-pi`
2. `<root>/node_modules/@oh-my-pi`
3. `<root>/build/ide/vendor/@oh-my-pi`
4. `<root>/build/ide/dist/node_modules/@oh-my-pi`
5. `<root>/build/ide-tool-poc/node_modules/@oh-my-pi`

未传 `--root` 时按以下顺序自动探测仓库根：

1. `build/ide/vendor`
2. `build/ide/dist/node_modules`
3. `build/ide-tool-poc/node_modules`

找不到主包时返回失败，并列出已检查路径。

### 2.3 arm64 回退

| 条件 | 结果 |
|---|---|
| JS `19.2.1`，arm64 leaf `19.2.0` | 通过，`status=warn`，输出回退告警 |
| JS `19.2.1`，非 arm64 leaf `19.2.0` | 失败 |
| JS 其他版本，arm64 leaf `19.2.0` | 失败 |
| 任意平台版本不一致且不满足上述回退 | 失败 |

注意：矩阵通过仅表示包布局可发布；`19.2.0` 二进制与 `19.2.1` JS 在运行时仍会被 loader 版本戳拒绝（设计 B2），因此 arm64 回退告警不等于运行时可用性验收。

---

## 3. 本地命令

```powershell
# 当前平台快速检查（自动探测根目录）
node scripts/natives-matrix.mjs

# 指定布局根与平台
node scripts/natives-matrix.mjs --root build/ide/vendor --platform win32-x64

# CI 门禁：未指定 --platform 时校验全部六个平台
node scripts/natives-matrix.mjs --root build/ide/vendor --check

# 结构化输出
node scripts/natives-matrix.mjs --root build/ide/vendor --platform win32-x64 --check --json

# 包脚本（当前平台快速检查）
pnpm run natives:matrix
```

`--platform` 可重复或逗号分隔，支持 `all` 与 `current`。未指定平台且未开启 `--check` 时默认校验当前运行平台；开启 `--check` 时默认校验全部六个平台。

### 3.1 退出码

| 退出码 | 含义 |
|---|---|
| `0` | 所选平台全部通过（允许 arm64 回退告警） |
| `1` | 根目录、主包、leaf、入口文件缺失，或版本不一致 |
| `2` | 参数错误（未知参数、未知平台、缺少参数值） |

`--json` 输出字段：`ok`、`root`、`rootSource`、`scopeDir`、`checkedRoots`、`jsVersion`、`expectedVersion`、`expectedVersionSource`、`platforms[]`、`warnings[]`、`failures[]`。

---

## 4. bundle 接入点

`scripts/bundle-ide-tool.mjs`：

- 导入 `validateNativesMatrix` / `formatMatrixReport` / `NATIVE_PLATFORMS`。
- 在 5.1 完成 `staging/vendor → dist/node_modules` 拷贝后执行校验。
- 仅校验当前运行平台（`${process.platform}-${process.arch}`），因为 `vendor` 只包含当前平台 leaf。
- 校验失败打印结构化报告并 `process.exit(1)`，发生在握手自检之前，避免带着坏包启动 worker。
- 当前平台不在矩阵内时输出告警并跳过，不改变原有构建成功路径。
- 校验只读，不触发下载、安装或修复。

---

## 5. CI 矩阵建议

推荐六个平台各跑一个 job，确保每个 job 的原生包由对应平台安装/构建：

| Job | Runner | 校验命令 |
|---|---|---|
| `win32-x64` | Windows x64 | `node scripts/natives-matrix.mjs --root build/ide/vendor --platform win32-x64 --check --json` |
| `win32-arm64` | Windows arm64 | `node scripts/natives-matrix.mjs --root build/ide/vendor --platform win32-arm64 --check --json` |
| `darwin-x64` | macOS x64 | `node scripts/natives-matrix.mjs --root build/ide/vendor --platform darwin-x64 --check --json` |
| `darwin-arm64` | macOS arm64 | `node scripts/natives-matrix.mjs --root build/ide/vendor --platform darwin-arm64 --check --json` |
| `linux-x64` | Linux x64 | `node scripts/natives-matrix.mjs --root build/ide/vendor --platform linux-x64 --check --json` |
| `linux-arm64` | Linux arm64 | `node scripts/natives-matrix.mjs --root build/ide/vendor --platform linux-arm64 --check --json` |

前置步骤建议：

1. `pnpm install --frozen-lockfile`。
2. 执行 `node scripts/bundle-ide-tool.mjs`，或从缓存恢复对应平台的 `build/ide/vendor`。
3. 执行上表校验命令，并保留 `--json` 产物作为日志。

聚合门禁（同一目录内已放置六个平台 leaf）可执行：

```powershell
node scripts/natives-matrix.mjs --root build/ide/vendor --check --json
```

单平台 runner 不应直接运行无 `--platform` 的 `--check`，否则其他平台 leaf 缺失会被判失败。

---

## 6. 失败处理

| 现象 | 处理 |
|---|---|
| 未找到根目录 | 先执行 `node scripts/bundle-ide-tool.mjs`，或用 `--root` 指向已有 `vendor`/`node_modules` |
| 平台 leaf 缺失 | 重新安装/重建当前平台原生包；不要手工复制其他版本 leaf |
| leaf 版本不一致 | 统一 JS 主包、平台 leaf 与引擎版本；矩阵脚本不会自动降级或升级 |
| leaf 入口缺失 | 检查 leaf 包是否完整，重建安装产物 |
| JS 与引擎期望版本不一致 | 检查 `build/ide/package.json` / `build/ide-tool-poc/package.json` 的引擎 pin 与安装产物 |
| 参数错误（退出码 2） | 执行 `node scripts/natives-matrix.mjs --help` 查看可用参数 |

设计上不做自动修复：矩阵脚本只给出可操作失败信息，修复动作交由构建/安装流程执行。

---

## 7. 测试

新增 Jest 用例：`scripts/__tests__/natives-matrix.test.ts`。

| 用例 | 断言 |
|---|---|
| 正常平台包 | 退出码 0，`ok=true`，平台 `pass` |
| 平台 leaf 缺失 | 退出码 1，失败信息包含 leaf 缺失 |
| leaf 版本不一致 | 退出码 1，失败信息包含版本不一致 |
| arm64 回退 | 退出码 0，平台 `warn`，告警包含回退 |
| `--check` 默认六平台 | 退出码 0，平台列表长度为 6 |
| JS 与引擎期望版本不一致 | 退出码 1 |
| 未知平台参数 | 退出码 2 |

夹具全部使用系统临时目录构造，不依赖真实六平台包，不访问网络。

运行命令（本次按任务约束未执行）：

```powershell
pnpm exec jest scripts/__tests__/natives-matrix.test.ts --runInBand
```

### 7.1 本次已执行的本地夹具验证

使用临时目录直接执行 `node scripts/natives-matrix.mjs`（未运行 pnpm/typecheck/lint/Jest）：

| 场景 | 退出码 | 结果 |
|---|---|---|
| JS/leaf 均为 `19.2.1`，`win32-x64` | `0` | `pass` |
| 缺少 `win32-x64` leaf | `1` | 失败信息为 leaf 缺失 |
| JS `19.2.1` + leaf `19.2.0`（x64） | `1` | 失败信息为版本不一致 |
| JS `19.2.1` + arm64 leaf `19.2.0` | `0` | `warn` 回退告警 |

---

## 8. 未验证项（skipped）

| 项 | 原因 | 后续 |
|---|---|---|
| 六个平台真实 CI job | 当前无 CI 环境 | 按第 5 节接入后补齐运行记录 |
| 真实 `build/ide/vendor` 布局 | 本工作区未生成 `build/ide` 产物 | 执行 `node scripts/bundle-ide-tool.mjs` 后复验 |
| bundle 内矩阵接入实际执行 | 依赖上述产物与捆绑 Bun | 随打包流程执行 |
| arm64 回退包运行时加载 | 属主进程 natives 加载专项 | 由 L2 集成用例在对应平台验证 |
| `.node` 二进制哈希/签名 | 本脚本只校验存在性与版本 | 由发布资源校验与签名流程负责 |

---

## 9. 风险

| 风险 | 说明 | 缓解 |
|---|---|---|
| 期望版本来源误判 | 布局内存在无关 `package.json` 时可能读到非引擎声明 | 优先使用已安装引擎 `package.json`；仅接受精确三段版本声明 |
| arm64 回退被误当可用 | 矩阵 `warn` 通过但运行时 loader 仍可能拒绝 | 告警文案明确运行时约束；发布前单独决定是否放行 arm64 |
| 只校验当前平台 | bundle 接入只覆盖当前 runner | CI 使用六平台矩阵，或聚合目录跑 `--check` |
| 仅存在性/版本校验 | 不校验 ABI、哈希、签名与真实 `dlopen` | 与 worker 握手、打包资源校验和实机加载共同验收 |
| 新版本再次缺 leaf | 回退条件固定为 `19.2.1 → 19.2.0` | 升级引擎时同步更新常量与告警文案，评审后放行 |
