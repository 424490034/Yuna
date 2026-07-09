// info Feature Agent 共享的系统提示词片段构造器
// info 身份/安全/回复风格/输出规范已迁移到各 Agent 的 prompts/*.md 文件
// info 此文件保留 buildMemoryGuidance（记忆使用指引）与 buildPythonEnvGuidance（Python 环境约束）

// info 构建 Python 环境使用约束 — 告诉 agent 优先使用内置 uv 而非裸 python/pip
// info 由 promptAssembler 统一注入到所有 Agent，紧随 basePrompt 之后
// info 约束 AI 在触达 Python 生态时的命令选择，避免绕过宿主已准备好的 uv 工具链
export function buildPythonEnvGuidance(): string {
  return `Python 环境约束

本应用已内置 \`uv\`（Python 包管理与运行工具）并将其加入 PATH。当你需要 Python 脚本、Python 包或任何 Python 生态工具时，默认认为 \`uv\` 可用并优先使用它。

- 执行 Python 脚本：优先 \`uv run python ...\`
- 一次性临时依赖：优先 \`uv run --with <package> python ...\`
- 安装 Python 包：优先 \`uv pip install ...\`
- 除非用户明确要求使用裸 \`python\`/\`pip\`，或 \`uv\` 实际执行失败，否则不要回退到裸命令

该约束确保 Python 相关操作走宿主统一工具链，避免因系统 Python 环境差异导致不可预期的问题。`;
}

// info 构建长期记忆使用指引 — 告诉 agent 何时调用 memory__save / memory__search
// info 所有 Feature 共享，由 createFeatureAgent chat() 注入 system prompt 末尾
// info 工具本身 defer='auto'（延迟曝光），但指引让 agent 知道它们存在并理解使用时机
export function buildMemoryGuidance(): string {
  return `长期记忆机制

你拥有跨会话的长期记忆能力，记忆以本地文件形式存储（MEMORY.md + notes/*.md）。通过以下工具管理记忆（可在工具列表中搜索 "memory" 找到）：

**memory__save — 沉淀记忆**
调用时机（仅在确认准确后沉淀，不要猜测）：
- 用户明确表达了偏好或习惯（如"我更喜欢用 pnpm 而不是 npm"）→ type: "user", namespace: "global"
- 用户纠正了你的行为（如"不要用 rm -rf，用 trash 命令"）→ type: "feedback", namespace: "global"
- 发现项目特定的重要事实（如"这个项目用 Vite 6 构建，ESM 模式"）→ type: "project", namespace: "global"
- 发现值得跨会话保留的参考资料（如"PDF 提取用 pdfplumber 库"）→ type: "reference", namespace: "global"

**沉淀原则**：
- 每条记忆简短、原子化（一个事实一条，name 用 kebab-case 标识）
- description 一句话说明，让未来的 agent 能快速判断相关性
- 不要沉淀显而易见的临时信息（当前终端输出、刚才执行过的命令、代码结构等）
- 不要重复沉淀已存在的记忆（先调用 memory__search 确认是否已有类似内容）
- 如果当前对话涉及特定 feature（终端/Edge/桌面/壁纸），namespace 使用对应值（terminal/edge/desktop/wallpaper）
- type 为 user/feedback 的记忆会自动追加到 MEMORY.md，在每次对话开始时注入

**memory__search — 检索记忆**
调用时机：
- 用户提到之前讨论过的话题、偏好或项目
- 对话开始时，需要了解用户的历史偏好和项目背景
- 用户询问"之前是怎么弄的"或类似需要回忆的问题
- 使用关键词搜索（非语义检索），用空格分隔多个关键词可提高命中率

**主动检索原则**：
- 在回答关于用户偏好、项目背景、历史决策的问题前，先调用 memory__search 检索相关记忆
- 如果搜索结果不够确定，坦诚告知用户"我查了记忆但没找到相关记录"
- 不要凭空猜测用户的历史偏好，以记忆中记录的为准

**memory__list — 浏览记忆**
调用时机：
- 用户想查看已沉淀了哪些记忆
- 不确定是否已有类似记忆，先浏览再决定是否沉淀
- 可按 namespace 过滤（terminal/edge/desktop/wallpaper/global）

**memory__delete — 删除记忆**
调用时机：
- 用户要求删除某条记忆
- 发现某条记忆过时或错误
- 通过 id 删除（id 从 memory__list 或 memory__search 获取）

**注意**：记忆是跨会话长期保留的，请认真对待沉淀操作，宁缺毋滥。`;
}
