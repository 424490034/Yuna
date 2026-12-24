// info 工具身份验证器，共享使得渲染进程可以在发送安装请求前拒绝格式错误的
// info 自定义工具 — 不仅仅是主进程安装路径
export const TOOL_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
export const TOOL_KEY_RE = /^(?!.*\.\.)(?!.*\/\/)[a-zA-Z0-9@][a-zA-Z0-9@:/_.-]*$/;

// info BinaryManager 独立 mise 安装环境的高级设置
export const BINARY_INSTALL_PREFERENCE_KEY = 'feature.binary.install_settings' as const;

// info mise 为包后端自动安装的解释器
export const RUNTIME_INTERPRETERS = ['node', 'python'] as const;
export type RuntimeInterpreter = (typeof RUNTIME_INTERPRETERS)[number];

// info 判断工具规格是否为运行时解释器
export function isRuntimeDependency(toolSpec: string): boolean {
  const spec = toolSpec.startsWith('core:') ? toolSpec.slice('core:'.length) : toolSpec;
  if (spec.includes(':')) return false;
  const base = spec.split('@')[0];
  return (RUNTIME_INTERPRETERS as readonly string[]).includes(base);
}

// info 工具定义验证器检查的最小语法形状
type BinaryToolGrammar = { name: string; tool: string; requestedVersion?: string };

// info 验证工具定义语法
export function validateBinaryToolDefinition(tool: BinaryToolGrammar): void {
  if (!tool.name || !TOOL_NAME_RE.test(tool.name)) {
    throw new Error(`Invalid tool name: ${tool.name}`);
  }
  if (!tool.tool || !TOOL_KEY_RE.test(tool.tool)) {
    throw new Error(`Invalid tool key: ${tool.tool}`);
  }
  if (tool.requestedVersion && !TOOL_KEY_RE.test(tool.requestedVersion)) {
    throw new Error(`Invalid tool version: ${tool.requestedVersion}`);
  }
}

// info 内置代码拥有的预设工具定义
export interface BinaryToolPreset {
  name: string;
  tool: string;
  displayName: string;
  icon?: string;
  repoUrl: string;
  homepage?: string;
}

// info 预设二进制工具列表
export const PRESETS_BINARY_TOOLS: BinaryToolPreset[] = [
  {
    name: 'uv',
    displayName: 'uv',
    tool: 'uv',
    icon: 'simple-icons:uv',
    repoUrl: 'https://github.com/astral-sh/uv',
    homepage: 'https://docs.astral.sh/uv/',
  },
  {
    name: 'bun',
    displayName: 'Bun',
    tool: 'bun',
    icon: 'simple-icons:bun',
    repoUrl: 'https://github.com/oven-sh/bun',
    homepage: 'https://bun.sh',
  },
  {
    name: 'fd',
    displayName: 'fd',
    tool: 'fd',
    repoUrl: 'https://github.com/sharkdp/fd',
  },
  {
    name: 'rg',
    displayName: 'ripgrep',
    tool: 'rg',
    repoUrl: 'https://github.com/BurntSushi/ripgrep',
  },
  {
    name: 'rtk',
    displayName: 'RTK',
    tool: 'rtk',
    repoUrl: 'https://github.com/rtk-ai/rtk',
    homepage: 'https://www.rtk-ai.app/',
  },
  {
    name: 'lark-cli',
    displayName: 'Lark CLI',
    tool: 'github:larksuite/cli',
    repoUrl: 'https://github.com/larksuite/cli',
  },
  {
    name: 'gh',
    displayName: 'GitHub CLI',
    tool: 'gh',
    icon: 'simple-icons:github',
    repoUrl: 'https://github.com/cli/cli',
    homepage: 'https://cli.github.com',
  },
  {
    name: 'ntn',
    displayName: 'Notion CLI',
    tool: 'npm:ntn',
    icon: 'simple-icons:notion',
    repoUrl: 'https://github.com/makenotion/cli',
    homepage: 'https://ntn.dev',
  },
  {
    name: 'pi',
    displayName: 'Pi',
    tool: 'pi',
    repoUrl: 'https://github.com/earendil-works/pi',
    homepage: 'https://pi.dev',
  },
];