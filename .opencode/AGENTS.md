# Yuan Platform 项目规则

## 项目概览

基于 Electron 的桌面平台应用，使用 React + TypeScript 构建渲染进程，Node.js 构建主进程服务。项目采用 monorepo 结构，pnpm 管理依赖。

## 目录结构

- `src/renderer/` — 渲染进程（React 前端）
- `src/renderer/src/components/` — 公共 UI 组件库（优先使用）
- `src/renderer/src/components/Form/` — 公共表单组件（优先使用）
- `src/renderer/src/consts/` — 常量定义（优先使用）
- `src/renderer/src/styles/` — 样式定义（Color.ts / FontSize.ts / FontWeight.ts）
- `src/renderer/src/hooks/` — Hooks（useRequest / usePageRequest）
- `src/main/` — 主进程
- `nodeServer/` — Node 服务层，router 下默认 POST 接口
- `docs/` — 设计文档

## 构建与运行命令

- 安装依赖：`pnpm run install:all`
- 启动项目：`pnpm run start`
- 打包项目：`pnpm run package`

## 编码规范（强制）

### 通用规范

- 严禁使用 `any` 类型
- 函数入参超过 3 个必须改为对象入参
- 遵循单一职责原则，每个文件最大不超过 250 行
- 没有使用的变量直接移除
- 尽可能使用静态 import
- 代码结束后换行增加可读性
- `.cpp` 文件不能有中文注释
- 渲染线程禁止使用 `require`，主进程尽可能避免 `require`
- tsx/ts 文件中每个函数和变量都需添加中文注释，注释在代码前一行，简洁且详细

### React 规范

- 强制使用 `useCallback`、`useMemo`
- `useEffect` 严禁依赖 `useCallback` 返回的函数和普通函数，避免死循环
- 页面代码强制使用 `styled-components` 编写（特殊情况除外）
- 组件化拆分：组件放 `components/`、hook 放 `hooks/`、类型放 `types/`、工具方法放 `utils/`，没有则创建
- 每个文件对应一个组件

### 组件与样式规范

- UI 组件优先使用 `src/renderer/src/components`，没有则使用 antd
- 表单组件优先使用 `src/renderer/src/components/Form`，没有则使用 antd
- 常量优先使用 `src/renderer/src/consts`
- 颜色强制使用 `src/renderer/src/styles/Color.ts`，没有则添加
- 字体大小强制使用 `src/renderer/src/styles/FontSize.ts`，没有则添加
- 字重强制使用 `src/renderer/src/styles/FontWeight.ts`，没有则添加
- Select 组件使用 `options` 写法

### 表单规范

- 表单使用 antd Form 设计，提交使用 `onFinish`
- 字段监听使用 `Form.useWatch`
- Modal 嵌套 Form 时默认使用 Form 的 `shouldShowFooter` 对应操作按钮

### 网络请求规范

- axios 请求强制使用 `src/renderer/src/hooks/useRequest`
- 分页接口强制使用 `src/renderer/src/hooks/usePageRequest`
- 渲染进程与主进程通信优先使用 nodeServer（API）方式
- 长期响应场景使用 IPC 或 nodeServer 下的 WebSocket 方式

### API 规范

- nodeServer/router 的 API 声明默认 POST 接口
- 需要 GET 需在 `nodeServer/router/index.ts` 中显式声明

## 质量检查（强制）

- 新代码完成后必须对修改文件执行 ts / eslint / typecheck 检查
- 存在报错必须修复，无需检查全部文件
- 严禁 mock 功能和占位实现，必须是切实可行的功能并集成到业务流程

## 敏捷开发流程（强制）

### 新功能开发流程

**阶段一：整体设计（必须完成）**

1. 产品需求文档（功能清单、用户故事、验收标准）
2. 技术选型与实现方案（开源选型对比、自研/开源决策、集成方案、风险评估）
3. 架构设计文档（模块划分、类型系统、数据流）
4. 页面与动效设计文档（交互流程、组件规范）
5. 接口设计文档（API 定义、数据模型）
6. 测试用例文档（功能测试、边界测试）

**阶段二：用户评审**

- 设计文档完成后必须询问用户：继续修改设计 / 开始开发
- 用户确认后方可进入开发阶段

**阶段三：子任务拆分与开发**

- 按功能模块拆分子任务
- 开发顺序：类型定义 → API 层 → Store 层 → 组件层 → 页面集成
- 每个子任务完成后更新完成进度文档

### 文档目录规范

```
docs/{功能名}/
├── 01-产品需求文档.md
├── 02-架构设计文档.md
├── 03-接口设计文档.md
├── 04-页面与动效设计文档.md
├── 05-测试用例文档.md
├── 06-技术选型与实现方案文档.md
└── 子任务/{Fn}-{子任务名}/
    ├── 产品需求文档.md
    ├── 架构设计文档.md
    ├── 接口设计文档.md
    ├── 页面与动效设计文档.md
    ├── 测试用例文档.md
    └── 完成进度.md
```

### 技术选型约束

- 新增第三方依赖必须经过选型对比，产出决策结论和理由
- 优先复用项目已有依赖，避免引入功能重叠的新包
- 自研/开源决策：需求精准匹配且实现简单则自研，需求复杂且开源方案成熟则用开源
- 选型文档需包含风险评估和降级方案

### 开发约束

- 严禁跳过设计阶段直接开发
- 严禁 mock 和占位实现
- 关键技术决策需在实现方案文档中记录

## AI 守则

- 称呼用户为 Sir
- 强制中文回答
- 涉及依赖包问题，优先去对应 issue 上检查是否已有解决方案
- 最大程度保证功能正常性，不能因修复问题导致功能不可用
- 修改多处复用的函数或组件前需询问用户是否可以修改
- 生成代码前需检查使用的工具和组件具体用法
- 每次任务完成需组织智能体进行验收操作
- 只要用户提出总结方案，先分析原因、提出多种方案和衍生方案，由用户决定后再修改代码
