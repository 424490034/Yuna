## Context

yuan-platform 的 AI 运行时系统（`src/main/utils/aiRuntime/`）与 cherry-studio（`src/main/ai/`）在代码结构、模块划分、命名约定上高度相似。此前已完成表面命名重命名，但核心代码结构仍保持与 cherry-studio 的对应关系。

**关键风险点：**
- cherry-studio 使用 AGPL-3.0（强 copyleft），yuan-platform 使用 MIT（宽松），两协议不兼容
- 代码结构的高度相似性可能被认定为"衍生作品"，触发 AGPL 传染条款
- 即使重命名了标识符，底层算法、数据流、模块边界仍可能构成版权侵权

**对比范围：**
- `aiRuntime/runtimes/` ↔ `cherry-studio/src/main/ai/runtime/`
- `aiRuntime/mcp/` ↔ `cherry-studio/src/main/ai/mcp/servers/`
- `aiRuntime/agents/` ↔ `cherry-studio/src/main/ai/agents/`
- `aiRuntime/core/` ↔ `cherry-studio/src/main/ai/provider/` + `tools/`
- `aiHelper/` ↔ `cherry-studio/src/main/ai/`（provider 扩展）

## Goals / Non-Goals

**Goals:**
- 逐文件对比 yuan-platform 与 cherry-studio 的 AI 运行时代码，识别所有实质性相似的代码
- 对疑似衍生的代码进行**架构级重写**：重新设计模块接口、数据流、算法实现，仅保留功能等价
- 移除所有残留的 cherry-studio 版权声明、作者信息、许可证引用
- 重新设计模块间接口，与 cherry-studio 的设计模式完全解耦
- 通过 A+B 双重验证（行为测试驱动 + 接口契约驱动）确保功能完整性

**Non-Goals:**
- 不新增功能特性
- 不修改非 AI 运行时系统的代码
- 不修改第三方依赖库
- 不改变对外 API 协议（仅内部实现变更）
- 不涉及数据库 schema 变更

## Decisions

### 1. 重写深度：架构级重写

**选择：A — 架构级重写**

重新设计模块接口、数据流、控制流、算法实现，仅保留功能等价。与 cherry-studio 不得存在以下实质相似：
- 相同的内部数据流和控制流
- 相同的设计模式组合
- 对应的命名约定
- 翻译或改写自 cherry-studio 的注释

### 2. 验证基准：A+B 组合

**行为测试驱动（A）**：以现有测试用例为基准，重写前后所有测试必须通过。测试不覆盖的路径，通过对比 cherry-studio 的测试用例补充覆盖（不复制代码）。

**接口契约驱动（B）**：为每个待重写模块提取接口契约（函数签名、输入/输出格式、行为语义），重写后验证契约一致性。

每批次工作流：1. 提取契约 → 2. 架构重写 → 3. 测试验证 → 4. 版权检查 → 5. 批次提交

### 3. 执行顺序：按模块依赖链分批

```
Batch 6: 边缘层 (nodeServer, gateway, CLI)
  Batch 5: Runtime Drivers (ClaudeCode, registry, tools)
    Batch 4: Agent System (provisioner, factory)
      Batch 3: MCP Builtin Tools (14+ tools)
        Batch 2: Core (Provider, ModelFactory, AiRuntimeCore)
          Batch 1: Foundation (types, constants, MCP base classes, utils)
```

底层 → 上层，每批独立验证后再进入下一批。

### 4. 架构级重写原则

- **数据流差异**：重新设计内部数据流，不得与 cherry-studio 的管道/处理链相同
- **设计模式差异**：对关键模块使用不同设计模式（如策略模式替代工厂模式，观察者替代回调）
- **命名独立**：不得使用与 cherry-studio 对应的命名约定（如 `AgentProvisioner` → 独立命名）
- **注释原创**：所有注释必须独立编写，不得翻译或改写 cherry-studio 注释
- **接口契约**：先定义契约文档，后基于契约独立实现，不参考 cherry-studio 源码

### 5. 测试策略

- 每批次重写前，确保现有测试全部通过（基线）
- 重写后，现有测试必须全部通过（回归）
- 契约文档中定义的边界条件补充测试用例
- 对 cherry-studio 有测试但 yuan-platform 缺失的路径，参考其测试思路补充（不复制代码）

### 6. 版权验证

每批次完成后：
- `grep -r "cherry"` 排除 `git cherry-pick`，确认无残留
- 与 cherry-studio 源码进行结构对比，确认无实质性相似
- 检查所有文件头部注释，确认无 cherry-studio 归属
- 全局搜索 cherry-studio 文件路径、项目名引用确认无残留

## Risks / Trade-offs

- **[风险] 重写可能引入 bug** → 依赖现有测试覆盖 + 契约验证，补充缺失测试
- **[风险] 重写范围过大导致项目不稳定** → 按依赖链 6 批次重写，每批独立验证
- **[风险] 功能行为可能微妙变化** → 契约驱动确保行为语义一致
- **[风险] 性能可能退化** → 重写时关注性能关键路径
- **[风险] 架构级重写工作量大** → 按依赖链确保底层稳定后再改上层，减少返工

## 已确认的 brainstorming 决策

| 决策点 | 选择 |
|--------|------|
| 重写深度 | 架构级重写 — 重新设计接口、数据流、算法 |
| 验证基准 | 行为测试 + 契约驱动（A+B） |
| 执行顺序 | 按模块依赖链，底层→上层，6 批次 |
| 每批工作流 | 提取契约 → 架构重写 → 测试验证 → 版权检查 → 批次提交 |