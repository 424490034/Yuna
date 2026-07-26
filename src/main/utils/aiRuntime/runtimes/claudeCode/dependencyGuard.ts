// info 依赖隔离检测模块
// info 检测 shell 命令中是否包含会污染全局环境的包安装操作
// info 全局安装会写入共享目录（如 ~/.npm-global、~/.local），在多会话间泄漏
// info 项目本地安装（cwd 下的 node_modules / .venv）和临时执行器（npx / uvx）是安全的

import { aiLogger } from '../../../logger';

// info 模块日志实例
const logger = aiLogger;

// info 全局安装被拒绝时的统一原因说明
export const DENY_REASON_GLOBAL_INSTALL =
  '检测到全局/共享包安装命令，该操作会污染跨会话的全局环境，已拒绝执行';

// info 匹配作为独立 token 的全局标志（-g / --global），避免匹配到包名中的子串
// info 例如 some-g-pkg 不应被误判
const GLOBAL_FLAG_PATTERN = /(?:^|\s)(?:-g|--global)(?:\s|$)/;

// info 单条检测规则：对命令段执行 test，命中则返回对应原因
interface DependencyRule {
  // info 规则名称（用于日志）
  name: string;
  // info 段测试函数，命中返回 true
  test: (segment: string) => boolean;
}

// info 分割链式命令
// info 使用 &&、||、;、|、\n 分割命令段，避免一个段中的 flag 被错误归因到另一个段
function splitChainedCommands(command: string): string[] {
  const segments = command.split(/&&|\|\||;|\||\n/);
  return segments.map((s) => s.trim()).filter((s) => s.length > 0);
}

// info 全局安装检测规则集
// info 每条规则针对一种包管理器的全局安装形式
const RULES: DependencyRule[] = [
  {
    // info npm/pnpm/yarn/bun install -g/--global
    // info 覆盖主流 JS 包管理器的 -g/--global 全局安装形式
    name: 'npm/pnpm/yarn/bun global install',
    test: (s) =>
      /\b(?:npm|pnpm|yarn|bun)\b/.test(s) &&
      /\b(?:install|i|add)\b/.test(s) &&
      GLOBAL_FLAG_PATTERN.test(s),
  },
  {
    // info yarn global add <pkg>
    // info yarn 专有的 global 子命令形式（不带 -g 标志，需单独规则）
    name: 'yarn global add',
    test: (s) => /\byarn\s+global\s+add\b/.test(s),
  },
  {
    // info bun install -g <pkg>
    // info bun 全局安装的显式规则（与第一条规则重叠，但单独列出以增强健壮性）
    name: 'bun install -g',
    test: (s) => /\bbun\s+install\s+(-g|--global)\b/.test(s),
  },
  {
    // info uv tool install <pkg>（持久化全局工具，应使用 uvx 临时执行）
    name: 'uv tool install',
    test: (s) => /\buv\s+tool\s+install\b/.test(s),
  },
  {
    // info pipx install <pkg>（全局 Python 工具）
    name: 'pipx install',
    test: (s) => /\bpipx\s+install\b/.test(s),
  },
  {
    // info pip install --user / --system / --break-system-packages
    // info 这些标志会绕过项目虚拟环境，污染用户或系统级 Python 环境
    name: 'pip global install',
    test: (s) =>
      /\bpip3?\s+install\b/.test(s) &&
      /(?:^|\s)(?:--user|--system|--break-system-packages)(?:\s|$)/.test(s),
  },
  {
    // info uv pip install --system（强制写入系统 Python 环境）
    name: 'uv pip install --system',
    test: (s) =>
      /\buv\s+pip\s+install\b/.test(s) && /(?:^|\s)--system(?:\s|$)/.test(s),
  },
];

// info 检测是否执行全局安装
// info 解析 shell 命令段，检测是否执行全局安装
// info 先分割链式命令，再逐段检测
export function detectGlobalInstall(command: string): { isGlobalInstall: boolean; reason?: string } {
  // info 空命令直接放行
  if (!command || !command.trim()) {
    return { isGlobalInstall: false };
  }

  // info 分割链式命令
  const segments = splitChainedCommands(command);

  for (const segment of segments) {
    for (const rule of RULES) {
      if (rule.test(segment)) {
        logger.warn(
          `[DependencyGuard] 命令段命中全局安装规则: ${rule.name}`,
          { segment },
        );
        return { isGlobalInstall: true, reason: rule.name };
      }
    }
  }

  // info 所有段均为安全的本地安装或无关命令
  return { isGlobalInstall: false };
}

// info 兼容参考实现的 string | null 返回契约
// info null 表示安全（非全局安装），非空字符串表示命中的规则名称
// info 内部复用 detectGlobalInstall 的解析结果，保证两种 API 行为一致
export function dependencyGuardReason(command: string): string | null {
  // info 复用主检测函数，避免逻辑重复
  const detail = detectGlobalInstall(command);
  // info 未命中规则时返回 null，命中时返回原因字符串
  return detail.isGlobalInstall ? (detail.reason ?? DENY_REASON_GLOBAL_INSTALL) : null;
}
