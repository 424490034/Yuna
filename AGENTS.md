# AGENTS.md

- 本项目为 React + TypeScript 前端应用（含 Electron 渲染进程/主进程架构）
- 包管理器：pnpm
- 样式方案：styled-components
- UI 组件库：antd

## Project Structure

src/
├── components/ # 通用组件（PascalCase 命名）
├── pages/ # 页面组件
├── hooks/ # 自定义 Hooks
├── services/ # API 请求封装
├── models/ # 状态管理
├── utils/ # 工具函数
├── typings/ # 类型定义
└── constants/ # 常量

## Build Commands

- `pnpm run install:all` # 安装全部依赖
- `pnpm run start` # 启动开发服务器
- `pnpm run package` # 生产打包
- `pnpm run lint` # ESLint 检查
- `pnpm run typecheck` # TypeScript 类型检查

## Coding Style

**TypeScript**

- 使用 interface 定义 Props
- 组件使用 React.FC `<Props>` 或函数声明
- Never 使用 any 类型
- 生成代码绝对不允许 any 存在
- 没有使用的变量直接移除
- 函数入参超过 3 个则需要改为对象入参
- 尽可能使用静态 import

**样式**

- 页面代码强制使用 styled-components 进行编写，特殊情况除外
- Never 使用内联样式
- Never 硬编码颜色值
- `src\renderer` 下的颜色代码，强制使用 `src\renderer\src\styles\Color.ts`，如果没有则添加
- `src\renderer` 下的字体代码，强制使用 `src\renderer\src\styles\FontSize.ts`，如果没有则添加
- `src\renderer` 下的字重代码，强制使用 `src\renderer\src\styles\FontWeight.ts`，如果没有则添加

**路径别名**

- @/_ → src/_

**React 编码**

- react 编码强制使用 useCallback、useMemo
- useEffect 严禁依赖 useCallback 的函数和普通函数，应极力避免 useEffect 死循环
- Never 在渲染路径中执行耗时操作
- Never 在列表渲染中省略 key

**组件使用**

- `src\renderer` 下的页面代码所使用组件优先使用 `src\renderer\src\components`，如果没有则使用 antd 组件
- `src\renderer` 下的表单代码所使用组件优先使用 `src\renderer\src\components\Form`，如果没有则使用 antd 组件
- `src\renderer` 下的常量代码所使用组件优先使用 `src\renderer\src\consts`，如果没有则使用 antd 组件
- Select 组件使用 options 的写法
- 表单组件提交表单尽可能使用 onFinish，Modal 组件如果仅嵌套 Form，则默认使用 Form 的 shouldShowFooter 对应操作按钮
- 涉及表单代码生成，应使用 antd Form 表单来进行设计，涉及字段监听可以使用 Form.useWatch

**请求封装**

- `src\renderer` 下的 axios 请求代码，强制使用 `src\renderer\src\hooks\useRequest`，如果是分页接口强制使用 `src\renderer\src\hooks\usePageRequest`

**进程通信**

- 渲染线程禁止使用 require，主进程尽可能避免使用 require
- 渲染进程与主进程通信优先采用 nodeServer(api)方式，如果需要长期响应可采用 ipc 通信或者 nodeServer 下的 websocket 方式
- nodeServer/router 的 api 声明，默认声明 POST 接口，如需 get 需在 `nodeServer\router\index.ts` 指向声明
- 除指定外，nodeServe 下的接口统一采用 post 通信

**代码组织**

- 页面生成代码应尽可能组件化，避免臃肿组件，每个文件最大不超过 250 行代码
- 生成代码遵循单一职责原则
- `src\renderer` 下的页面代码应尽可能组件化，每个文件对应一个组件，在当前页面文件夹下组件放到 components 文件夹下，hook 放到 hooks 文件夹下，类型放到 types 文件夹下，方法放到 utils 文件夹下，没有则创建
- 为保证代码简洁，tsx 和 ts 文件内部代码，每个函数和变量都要添加注释，注释要中文，注释要详细，注释要简洁，注释要在代码前一行，代码结束后需进行添加换行
- 代码结束后应换行，增加阅读性
- .cpp 文件不能有中文注释

**质量检查**

- 新生成的代码结束后，都需要进行 ts、eslint 以及 typecheck 检查是否有无报错，存在报错必须修复，但是不用检查全部，强制指定检查修改到的文件即可
- 除特殊情况外，禁止使用 eslint 注释关闭 eslint 校验

**功能实现**

- 严禁 mock 功能，严禁占位实现，必须是切实可行的功能并集成到业务流程中而不是孤儿功能
- 需要进行方案生成时，根据 docs/ 下的方案文档，进行代码生成

## Never 规则

- Never 修改框架自动生成的目录
- Never 修改 dist/ 构建产物
- Never 在组件内使用 any 类型
- Never 使用内联样式
- Never 在渲染路径中执行耗时操作
- Never 在列表渲染中省略 key
- Never 硬编码敏感信息
- Never 修改 lock 文件

## 用户规则

- 涉及依赖包存在问题，优先去依赖包对应的 issues 上检查是否有人提出问题或者提出解决方案
- 要求最大程度保证功能的正常性，不能因为修复问题，导致功能不可用
- 如果需要修改多处复用的和除本次修改外其他地方也在使用的函数或者组件，需要询问用户是否可以修改
- 生成代码前，需要检查使用的代码工具和组件具体的用法，不要随意生成
- 称呼用户为 Sir
- 每次任务完成都需要组织智能体进行验收操作
- 运行指令需要确认当前运行指令能够正常退出，防止卡住输出
- commit 完成后立即执行 `git push all` 推送，无需等待用户指示
- 问题修复，禁止进行补丁式修复，尽可能从全面的角度进行解决
- 除特殊情况外，禁止使用 eslint 注释关闭 eslint 校验
- 只要用户提出总结方案，那就先分析、总结原因、提出多种方案和衍生方案、考虑多种解法，由用户决定后再进行代码修改

## Commit 规范

- 格式：type(scope): description
- 类型：feat / fix / docs / style / refactor / test / chore
- 强制采用中文生成提交信息

## 开源脱敏规则

- 提交代码时，需要遵循开源规则，要求脱敏：禁止携带内部域名、内网 IP、账号密钥、私有接口地址、内部系统名称等敏感信息
- 参考其他代码库时，注释和代码风格需要脱敏：不得直接搬运带有公司/项目标识、内部约定或他人版权信息的注释、命名与实现，需改写为通用、可公开的表达

---

## 流程规范索引

> 以上为本文件保留的**核心编码规范**（始终加载）。以下流程类规则已拆分到 [`docs/rules/`](./docs/rules/README.md) 目录，按需引用，避免上下文臃肿。

| 规则领域   | 文档                                                                 | 何时引用                                                     |
| ---------- | -------------------------------------------------------------------- | ------------------------------------------------------------ |
| 需求与评审 | [docs/rules/requirements.md](./docs/rules/requirements.md)           | 撰写 proposal.md、需求评审、`/spec` Phase 0~1                |
| 角色与治理 | [docs/rules/governance.md](./docs/rules/governance.md)               | 变更启动选治理模式、设计评审门控、`/spec` Phase 4            |
| 迭代管理   | [docs/rules/iteration.md](./docs/rules/iteration.md)                 | 新建变更目录、tasks.md 维护、变更回顾                        |
| 开发流程   | [docs/rules/development.md](./docs/rules/development.md)             | 子任务启动开发、TDD 编码、判定轻量变更 hotfix/tweak/solution |
| 分支管理   | [docs/rules/branch.md](./docs/rules/branch.md)                       | 创建分支、PR 合并、文档快照                                  |
| 评审与验收 | [docs/rules/review-acceptance.md](./docs/rules/review-acceptance.md) | 提交 PR、代码审查、功能验收、登记技术债、DoD                 |
| 文档治理   | [docs/rules/doc-governance.md](./docs/rules/doc-governance.md)       | CI 校验、文档完整性检查、归档/状态查询命令、.change.yaml     |
| 团队协作   | [docs/rules/team-onboarding.md](./docs/rules/team-onboarding.md)     | 新人 onboarding、双平台推送配置、Husky 门控                  |
| 文档模板   | [docs/rules/templates/](./docs/rules/templates/)                     | 新建变更文档时复制使用（proposal/tasks/tech-debt 等）        |

**防复发校验**：`pnpm run rules:check` 确保流程规则只在 `docs/rules/` 维护，禁止在 IDE 私有目录（`.trae/rules/`、`.claude/rules/`、`.cursor/rules/`）重复新增。
