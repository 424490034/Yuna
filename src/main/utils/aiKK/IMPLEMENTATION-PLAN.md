# aiKK 模块落地规划方案 (v2.0)

> 版本: v2.0.0
> 日期: 2026-04-02
> 目标: Gateway 启动时自动加载 aiKK 相关 skills
> 通信方式: **nodeServer HTTP API** (非 IPC)

---

## 一、需求背景

### 1.1 当前问题

| 问题 | 描述 | 影响 |
|------|------|------|
| Skills 未自动部署 | aiKK 相关技能需要用户手动配置后才加载 | 首次使用体验差 |
| 人设文件未自动生成 | AGENTS.md / SOUL.md / USER.md 需要手动触发 | Agent 无个性化 |
| 语音桥接未部署 | desktop-bridge.js 未复制到工作目录 | 无法语音交互 |

### 1.2 期望效果

```
Gateway 启动
    │
    ├── 自动部署 aiKK skills（首次）
    │   ├── 复制 desktop-bridge.js 到 ~/.openclaw/
    │   ├── 生成默认人设文件（AGENTS.md 等）
    │   └── 创建 memory/ 目录
    │
    ├── 加载已部署的 skills
    │   └── aikk-desktop-bridge skill 自动可用
    │
    └── 用户可随时通过 UI 调整配置
        └── 性格、称呼等（已实现的 nodeServer API）
```

---

## 二、现有架构分析 ✅ 已完成

### 2.1 nodeServer aiKK 模块结构

```
src/main/utils/nodeServer/server/ai/aiKK/
├── index.ts                          # 模块入口，导出所有 API
├── configGet.ts                      # GET /ai/aiKK/config/get
├── configSet.ts                      # POST /ai/aiKK/config/set
├── configReset.ts                    # POST /ai/aiKK/config/reset
├── personalityOptions.ts             # GET /ai/aiKK/personality/options
├── personalityTemplate.ts            # GET /ai/aiKK/personality/template
├── filesGenerate.ts                  # POST /ai/aiKK/files/generate
├── filesExisting.ts                  # GET /ai/aiKK/files/existing
│
├── constants/
│   └── personalityTemplates.ts       # 5种性格预设模板
│
├── generators/
│   ├── agentsMd.ts                   # AGENTS.md 生成器 ✅
│   ├── soulMd.ts                     # SOUL.md 生成器 ✅
│   ├── userMd.ts                     # USER.md 生成器 ✅
│   └── heartbeatMd.ts                # HEARTBEAT.md 生成器 ✅
│
└── services/
    ├── configService.ts              # 配置管理服务 ✅ (electron-store)
    └── fileGenerator.ts              # 文件生成服务 ✅
```

### 2.2 已注册的路由接口

```typescript
// src/main/utils/nodeServer/consts/router.ts
enum NodeIPCServerUrl {
  // aiKK 人格系统相关接口
  AIKKConfigGet = '/ai/aiKK/config/get',           // 获取配置
  AIKKConfigSet = '/ai/aiKK/config/set',           // 设置配置
  AIKKConfigReset = '/ai/aiKK/config/reset',       // 重置配置
  AIKKPersonalityOptions = '/ai/aiKK/personality/options',  // 获取性格选项
  AIKKPersonalityTemplate = '/ai/aiKK/personality/template', // 获取性格模板
  AIKKFilesGenerate = '/ai/aiKK/files/generate',   // 生成文件
  AIKKFilesExisting = '/ai/aiKK/files/existing',   // 检查文件存在
}
```

### 2.3 已实现的类型定义

```typescript
// src/main/utils/nodeServer/types/ai/aikkTypes.ts
interface AIKKConfig {
  petName: string;           // AI 名称
  userName: string;          // 用户称呼
  personality: PersonalityConfig;
  workspaceDir?: string;     // 工作目录路径
}

type PersonalityPreset = 'sweet' | 'professional' | 'funny' | 'cool' | 'custom';
```

---

## 三、待实现功能

### 3.1 核心缺失：Gateway 启动时自动部署

当前状态：用户必须手动调用 `configSet` 或 `filesGenerate` 才会生成文件。

**目标**：在 Gateway 启动前自动执行部署。

### 3.2 需要新增的代码

#### 新增文件清单

| 文件 | 用途 | 优先级 |
|------|------|--------|
| `server/ai/aiKK/services/deployService.ts` | 自动部署服务 | P0 |
| `server/ai/aiKK/deployCheck.ts` | 部署状态检查 API | P0 |
| `server/ai/aiKK/deployExecute.ts` | 手动触发部署 API | P1 |

#### 需修改的文件

| 文件 | 修改内容 | 优先级 |
|------|----------|--------|
| `gateway/manager.ts` | 启动时调用 deployService | P0 |
| `consts/router.ts` | 新增部署相关路由 | P0 |
| `router/ai/basics.ts` | 注册新路由 | P0 |

---

## 四、详细实施方案

### Phase 1: 创建部署服务 ⭐ 核心

#### 4.1.1 deployService.ts

```typescript
// server/ai/aiKK/services/deployService.ts

import fs from 'node:fs/promises';
import path from 'node:path';
import { ConfigService } from './configService';
import { FileGenerator } from './fileGenerator';
import { AI_KK_SKILLS_PATH } from '../../../../../../config/config';

/** 部署标记文件名 */
const DEPLOY_MARKER_FILE = '.aikk-deployed';

/** 部署服务 */
export class DeployService {
  private static instance: DeployService;

  private constructor() {}

  static getInstance(): DeployService {
    if (!DeployService.instance) {
      DeployService.instance = new DeployService();
    }
    return DeployService.instance;
  }

  /**
   * 检查是否需要部署
   * 条件：标记文件不存在 或 人设文件不完整
   */
  async needsDeployment(): Promise<boolean> {
    const workspaceDir = this.getWorkspaceDir();

    // 检查标记文件
    const markerPath = path.join(workspaceDir, DEPLOY_MARKER_FILE);
    try {
      await fs.access(markerPath);
      // 标记存在，检查关键文件
      const requiredFiles = ['AGENTS.md', 'SOUL.md', 'USER.md'];
      for (const file of requiredFiles) {
        const filePath = path.join(workspaceDir, file);
        try {
          await fs.access(filePath);
        } catch {
          return true; // 文件不存在，需要部署
        }
      }
      return false; // 全部就绪
    } catch {
      return true; // 标记不存在，需要部署
    }
  }

  /**
   * 执行部署
   * 在 Gateway 启动前调用
   */
  async deploy(options?: { force?: boolean }): Promise<DeployResult> {
    const workspaceDir = this.getWorkspaceDir();
    const force = options?.force ?? false;
    const result: DeployResult = {
      success: false,
      deployedAt: new Date().toISOString(),
      files: [],
      errors: [],
    };

    try {
      // 检查是否需要部署
      if (!force && !(await this.needsDeployment())) {
        result.success = true;
        result.skipped = true;
        return result;
      }

      // 确保工作目录存在
      await fs.mkdir(workspaceDir, { recursive: true });

      // 获取当前配置
      const configService = ConfigService.getInstance();
      const config = configService.getConfig();

      // 生成并写入人设文件
      const writeResult = await FileGenerator.ensureFiles(config);
      if (!writeResult.success) {
        result.errors.push(writeResult.error || '文件写入失败');
        return result;
      }
      result.files.push(...writeResult.written);

      // 复制 desktop-bridge.js
      const bridgeResult = await this.deployDesktopBridge(workspaceDir);
      if (bridgeResult.success) {
        result.files.push(bridgeResult.path!);
      } else {
        result.errors.push(bridgeResult.error || 'desktop-bridge.js 部署失败');
      }

      // 确保 memory 目录存在
      const memoryDir = path.join(workspaceDir, 'memory');
      await fs.mkdir(memoryDir, { recursive: true });
      result.files.push(memoryDir);

      // 写入部署标记
      const markerPath = path.join(workspaceDir, DEPLOY_MARKER_FILE);
      await fs.writeFile(markerPath, JSON.stringify({
        version: '1.0.0',
        deployedAt: result.deployedAt,
        files: result.files,
      }), 'utf-8');
      result.files.push(markerPath);

      result.success = result.errors.length === 0;
      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      result.errors.push(errorMessage);
      return result;
    }
  }

  /**
   * 部署 desktop-bridge.js
   * 从 assets/kkSkillls/ 复制到工作目录
   */
  private async deployDesktopBridge(targetDir: string): Promise<{
    success: boolean;
    path?: string;
    error?: string;
  }> {
    try {
      const sourcePath = path.join(AI_KK_SKILLS_PATH, 'desktop-bridge.js');
      const targetPath = path.join(targetDir, 'desktop-bridge.js');

      // 检查源文件是否存在
      try {
        await fs.access(sourcePath);
      } catch {
        return {
          success: false,
          error: `源文件不存在: ${sourcePath}`,
        };
      }

      // 复制文件
      await fs.copyFile(sourcePath, targetPath);
      return { success: true, path: targetPath };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 获取部署状态
   */
  async getDeployStatus(): Promise<DeployStatus> {
    const workspaceDir = this.getWorkspaceDir();
    const markerPath = path.join(workspaceDir, DEPLOY_MARKER_FILE);

    try {
      const content = await fs.readFile(markerPath, 'utf-8');
      const marker = JSON.parse(content);
      return {
        deployed: true,
        ...marker,
        files: await this.getExistingFiles(),
      };
    } catch {
      return {
        deployed: false,
        needsDeployment: await this.needsDeployment(),
        files: await this.getExistingFiles(),
      };
    }
  }

  /** 获取工作目录 */
  private getWorkspaceDir(): string {
    const configService = ConfigService.getInstance();
    const config = configService.getConfig();
    return config.workspaceDir || AI_KK_SKILLS_PATH;
  }

  /** 获取已存在的文件列表 */
  private async getExistingFiles(): Promise<string[]> {
    return FileGenerator.getExistingFiles();
  }
}

/** 部署结果 */
export interface DeployResult {
  success: boolean;
  deployedAt: string;
  files: string[];
  errors: string[];
  skipped?: boolean;
}

/** 部署状态 */
export interface DeployStatus {
  deployed: boolean;
  version?: string;
  deployedAt?: string;
  needsDeployment?: boolean;
  files: string[];
}
```

### Phase 2: 新增 API 接口

#### 4.2.1 deployCheck.ts - 检查部署状态

```typescript
// server/ai/aiKK/deployCheck.ts
import { LogicFuncProps } from '../../../router';
import { DeployService } from './services/deployService';
import type { DeployStatus } from './services/deployService';

type DeployCheckProps = LogicFuncProps<DeployStatus, void>;

/** 检查 aiKK 部署状态 */
export default async function (_requestData: DeployCheckProps) {
  const service = DeployService.getInstance();
  return service.getDeployStatus();
}
```

#### 4.2.2 deployExecute.ts - 手动触发部署

```typescript
// server/ai/aiKK/deployExecute.ts
import { LogicFuncProps } from '../../../router';
import { DeployService } from './services/deployService';
import type { DeployResult } from './services/deployService';

interface DeployExecuteRequest {
  force?: boolean;
}

type DeployExecuteProps = LogicFuncProps<DeployResult, DeployExecuteRequest>;

/** 执行 aiKK 部署 */
export default async function (requestData: DeployExecuteProps) {
  const {
    requestBody: { body },
  } = requestData;

  const service = DeployService.getInstance();
  return service.deploy({ force: body.force });
}
```

### Phase 3: 注册新路由

#### 4.3.1 更新 router.ts 常量

```typescript
// 在 NodeIPCServerUrl 枚举中新增
AIKKDeployCheck = '/ai/aiKK/deploy/check',
AIKKDeployExecute = '/ai/aiKK/deploy/execute',
```

#### 4.3.2 更新 basics.ts 路由注册

```typescript
// router/ai/basics.ts 中新增导入和注册
import AIKKDeployCheckFunc from '../../server/ai/aiKK/deployCheck';
import AIKKDeployExecuteFunc from '../../server/ai/aiKK/deployExecute';

// 在 export default 中新增
[NodeIPCServerUrl.AIKKDeployCheck]: AIKKDeployCheckFunc,
[NodeIPCServerUrl.AIKKDeployExecute]: AIKKDeployExecuteFunc,
```

#### 4.3.3 更新 index.ts 导出

```typescript
// server/ai/aiKK/index.ts 新增
export { default as deployCheck } from './deployCheck';
export { default as deployExecute } from './deployExecute';
export { DeployService } from './services/deployService';
```

### Phase 4: Gateway 启动集成 ⭐ 关键

#### 4.4.1 修改 gateway/manager.ts

在 `start()` 方法中添加自动部署调用：

```typescript
// gateway/manager.ts 的 start() 方法中

async start(): Promise<void> {
  // ... 现有的 startLock 和状态检查 ...

  try {
    // === 新增：确保 aiKK skills 已部署 ===
    const { DeployService } = require('../utils/nodeServer/server/ai/aiKK/services/deployService');
    const deployService = DeployService.getInstance();
    const deployResult = await deployService.deploy({ force: false });

    if (!deployResult.success && !deployResult.skipped) {
      console.warn('[aiKK] 部署警告:', deployResult.errors);
      // 不阻塞启动，仅记录警告
    } else if (deployResult.success && !deployResult.skipped) {
      console.log(`[aiKK] 首次部署成功，已创建 ${deployResult.files.length} 个文件`);
    }

    // ... 继续原有的启动流程 ...
    await runGatewayStartupSequence({ ... });
  }
}
```

---

## 五、数据流图

```
┌─────────────────────────────────────────────────────────────────┐
│                        应用启动流程                              │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  app.on('ready')                                                │
│      │                                                           │
│      ▼                                                           │
│  ┌──────────────────────────────────────┐                        │
│  │  GatewayManager.start()             │                        │
│  │                                      │                        │
│  │  ┌──────────────────────────────┐   │                        │
│  │  │  DeployService.deploy()     │ ◄── 新增                   │
│  │  │  - needsDeployment()?       │   │                        │
│  │  │  - FileGenerator.ensureFiles()│  │                        │
│  │  │  - deployDesktopBridge()    │   │                        │
│  │  │  - 写入 .aikk-deployed 标记  │   │                        │
│  │  └──────────────────────────────┘   │                        │
│  │                                      │                        │
│  │  ┌──────────────────────────────┐   │                        │
│  │  │  prepareGatewayLaunchContext()│ ◄── 已有                   │
│  │  └──────────────────────────────┘   │                        │
│  └──────────────────────────────────────┘                        │
│      │                                                           │
│      ▼                                                           │
│  OpenClaw Gateway 启动                                           │
│      │                                                           │
│      ▼                                                           │
│  加载 ~/.openclaw/skills/ 和人设文件                               │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                     渲染进程通信 (HTTP API)                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  渲染进程                                                        │
│      │                                                           │
│      │ fetch('/api/ai/aiKK/...')                                │
│      ▼                                                           │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                    nodeServer                           │   │
│  │                                                         │   │
│  │  GET  /ai/aiKK/config/get         → 获取配置             │   │
│  │  POST /ai/aiKK/config/set         → 设置配置             │   │
│  │  POST /ai/aiKK/config/reset       → 重置配置             │   │
│  │  GET  /ai/aiKK/personality/options → 获取性格选项        │   │
│  │  GET  /ai/aiKK/personality/template → 获取性格模板       │   │
│  │  POST /ai/aiKK/files/generate     → 生成文件             │   │
│  │  GET  /ai/aiKK/files/existing     → 检查文件存在         │   │
│  │  GET  /ai/aiKK/deploy/check       → 检查部署状态  🆕     │   │
│  │  POST /ai/aiKK/deploy/execute     → 手动部署    🆕     │   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## 六、API 接口汇总

### 6.1 已有接口 ✅

| 方法 | 路径 | 说明 | 状态 |
|------|------|------|------|
| GET | `/ai/aiKK/config/get` | 获取 aiKK 配置 | ✅ 已实现 |
| POST | `/ai/aiKK/config/set` | 设置配置（自动触发生成） | ✅ 已实现 |
| POST | `/ai/aiKK/config/reset` | 重置配置为默认值 | ✅ 已实现 |
| GET | `/ai/aiKK/personality/options` | 获取性格预设列表 | ✅ 已实现 |
| GET | `/ai/aiKK/personality/template` | 获取指定性格模板详情 | ✅ 已实现 |
| POST | `/ai/aiKK/files/generate` | 生成并写入人设文件 | ✅ 已实现 |
| GET | `/ai/aiKK/files/existing` | 获取已存在的文件列表 | ✅ 已实现 |

### 6.2 新增接口 🆕

| 方法 | 路径 | 说明 | 优先级 |
|------|------|------|--------|
| GET | `/ai/aiKK/deploy/check` | 检查部署状态 | P0 |
| POST | `/ai/aiKK/deploy/execute` | 手动触发部署 | P1 |

---

## 七、实施时间表

| 阶段 | 任务 | 文件 | 工时 | 优先级 |
|------|------|------|------|--------|
| Phase 1 | 创建 DeployService | `services/deployService.ts` | 2h | **P0** |
| Phase 2 | 创建 deployCheck API | `deployCheck.ts` | 0.5h | **P0** |
| Phase 2 | 创建 deployExecute API | `deployExecute.ts` | 0.5h | P1 |
| Phase 3 | 注册新路由常量 | `consts/router.ts` | 0.25h | **P0** |
| Phase 3 | 注册路由处理 | `router/ai/basics.ts` | 0.25h | **P0** |
| Phase 3 | 更新模块导出 | `index.ts` | 0.25h | **P0** |
| Phase 4 | Gateway 集成 | `gateway/manager.ts` | 1h | **P0** |
| Phase 5 | 测试验证 | - | 2h | P1 |
| **合计** | | | **~7h** | |

---

## 八、风险与缓解

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| 部署阻塞启动 | Gateway 无法启动 | try-catch 包裹，仅 warn 不抛异常 |
| 文件冲突 | 用户自定义被覆盖 | 仅首次创建策略 + 标记机制 |
| 路径问题 | assets 路径在不同环境不一致 | 使用已有的 `AI_KK_SKILLS_PATH` 常量 |
| electron-store 初始化顺序 | ConfigService 依赖 electron 就绪 | 在 app ready 后才调用 |

---

## 九、验收标准

### 功能验收

- [ ] 首次启动后，工作目录下存在 AGENTS.md / SOUL.md / USER.md / HEARTBEAT.md
- [ ] desktop-bridge.js 从 assets/kkSkillls/ 复制到工作目录
- [ ] memory/ 目录已创建
- [ ] `.aikk-deployed` 标记文件已写入
- [ ] 重复启动不会重新生成已有文件
- [ ] `GET /ai/aiKK/deploy/check` 返回正确的部署状态
- [ ] Gateway 正常启动，无错误日志

### 性能验收

- [ ] 首次部署耗时 < 500ms
- [ ] 后续启动检测耗时 < 50ms（命中缓存）

---

## 十、参考文件

| 文件 | 路径 | 用途 |
|------|------|------|
| aiKK 模块入口 | `src/main/utils/nodeServer/server/ai/aiKK/index.ts` | 现有模块结构参考 |
| 配置服务 | `.../aiKK/services/configService.ts` | electron-store 配置管理 |
| 文件生成服务 | `.../aiKK/services/fileGenerator.ts` | 文件生成与写入 |
| 性格模板 | `.../aiKK/constants/personalityTemplates.ts` | 5种性格预设 |
| 类型定义 | `.../types/ai/aikkTypes.ts` | 完整类型定义 |
| 路由常量 | `.../consts/router.ts` | API 路径枚举 |
| 路由注册 | `.../router/ai/basics.ts` | 路由映射表 |
| 路径配置 | `src/main/config/config.ts` | `AI_KK_SKILLS_PATH` 定义 |
| Gateway 管理 | `.../openclaw/gateway/manager.ts` | 需要集成部署调用 |
| assets 模板 | `assets/kkSkillls/` | 默认人设文件模板源 |

---

*文档版本: v2.0.0*
*更新内容: 通信方式从 IPC 改为 nodeServer HTTP API*
*最后更新: 2026-04-02*
