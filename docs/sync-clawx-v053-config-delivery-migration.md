# Config-Delivery 迁移模式（ClawX v0.5.3）

> 本文件是 ClawX v0.5.3 后端同步时，将旧的 `withConfigLock` + `readOpenClawConfig` + `writeOpenClawConfig`
> 模式迁移到新的 `mutateOpenClawConfig` CAS 模式的**唯一权威规范**。所有涉及的文件必须遵守。

## 目标模块

```
src/main/utils/openclaw/gateway/config-delivery.ts   （已创建，勿改）
```

核心 API：
- `mutateOpenClawConfig(mutator): Promise<boolean>` — mutator 直接收到 config 对象并就地修改；
  通过 deep-strict-equal 检测变化决定是否写盘。支持 async mutator。
- `readOpenClawConfigSnapshot(): Promise<{ config, exists }>` — 读取（运行时走 gateway RPC，否则读文件）。
- `registerOpenClawConfigCoordinator(manager)` — 运行时注册 gateway manager。

## 迁移规则（每条都必须遵守）

### 规则 1：mutator 必须是纯函数
mutator 在 CAS 冲突时会被**重放**。因此 mutator **内部禁止任何外部副作用**：
- ❌ 禁止 `logger.*`、`console.*`（移到 mutator 外）
- ❌ 禁止 `writeFile`/`mkdir`/`rm`/`deleteWeChatState()`/插件安装等外部写操作
- ❌ 禁止 `await ensurePluginAllowlist(...)` 之类读取外部状态且结果可能随重放变化的调用
  - 若必须用，先把外部读取结果算好放进闭包变量，再在 mutator 里用它
- ✅ 允许纯计算、对象修改

### 规则 2：返回值/副作用外提
旧模式：
```ts
return withConfigLock(async () => {
    const config = await readOpenClawConfig();
    ...mutate...
    await writeOpenClawConfig(config);
    return someValue;
});
```
新模式：
```ts
let result: SomeType | undefined;
await mutateOpenClawConfig((snapshot) => {
    const config = snapshot as OpenClawConfig;
    ...mutate...
    result = someValue;
});
if (result !== undefined) { /* 副作用：日志、外部调用放这里 */ }
return result;
```

### 规则 3：mutator 内 return 表示"本路径不写盘"
旧代码里的 `return`（提前退出不写）在 mutator 里直接 `return;`（或 return false）即可——
deep-strict-equal 检测到无变化就不会写盘。但**不要**把外部副作用放在 mutator 的 return 前。

### 规则 4：`snapshot as OpenClawConfig`
`mutateOpenClawConfig` 的 mutator 参数类型是 `OpenClawConfig`（config-delivery 里定义为
`Record<string, unknown>`）。channel-config 的 `OpenClawConfig` 是更具体的 interface。
统一写 `const config = snapshot as OpenClawConfig;`。

### 规则 5：`readOpenClawConfig` 保持导出签名
channel-config 的 `readOpenClawConfig()` 仍导出、签名不变，内部改为：
```ts
export async function readOpenClawConfig(): Promise<OpenClawConfig> {
    try {
        const snapshot = await readOpenClawConfigSnapshot();
        return snapshot.config as OpenClawConfig;
    } catch (error) {
        logger.error('Failed to read OpenClaw config', error);
        return {};
    }
}
```

### 规则 6：删除 `writeOpenClawConfig` 导出
v0.5.3 移除了 `writeOpenClawConfig`。删除后，**所有引用点必须改为 mutateOpenClawConfig**。
若 yuan 外部（nodeServer 路由等）仍 import 它，也要一并改。

### 规则 7：import 调整
- 删除 `import { withConfigLock } from './config-mutex';`（若不再用）
- 新增 `import { mutateOpenClawConfig, readOpenClawConfigSnapshot } from '../gateway/config-delivery';`
- `readOpenClawConfig` 若仍在同文件使用则保留自身定义（规则 5），不再直接读文件

## 校验清单（做完必须自查）
1. 文件内没有残留 `writeOpenClawConfig(`
2. mutator 内没有 `logger.` / `console.` / 文件写操作
3. 所有被 v0.5.3 删除的导出符号不再被引用（可用 `grep -rn` 全仓库检查）
4. 保留 yuan 的中文注释与本地定制逻辑（feishu/dingtalk/wecom 等），只迁移 I/O 层

## 参考：v0.5.3 的正确范例
用 `git -C /d/code/ClawX show HEAD:electron/utils/channel-config.ts` 查看 ClawX v0.5.3 的 channel-config，
其中 `deleteAgentChannelAccounts` / `setChannelEnabled` / `cleanupDanglingWeChatPluginState`
是 migrateOpenClawConfig 迁移的权威示例。也可看 `HEAD:electron/utils/openclaw-image-generation.ts` 的
`setImageGenerationConfig`（注意它把 `return readImageGenerationConfig()` 改为外提 `savedConfig`）。
