// info 主进程保留模块方向性 import 守卫
// info 目的：防止保留模块反向依赖 Claude Code 驱动类型或已删除的旧域 Feature Agent，保证 P4 删除可收敛

import fs from 'fs';
import path from 'path';

// info 仓库根目录（当前文件位于 src/main/utils/aiRuntime/__tests__）
const REPO_ROOT = path.resolve(__dirname, '../../../../..');
// info 主进程源码根目录
const MAIN_ROOT = path.resolve(REPO_ROOT, 'src/main');

// info 需要校验的保留模块（相对 src/main）
const RETAINED_MODULE_PATHS = [
  'utils/aiRuntime/runtimes/types.ts',
  'utils/aiRuntime/runtimes/dsh',
  'utils/aiRuntime/codeCli',
  'utils/aiRuntime/agents/edge/types.ts',
  'utils/aiRuntime/agents/edge/edgePlaywright/types.ts',
  'utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightService.ts',
  'utils/aiRuntime/agents/edge/edgePlaywright/edgePrepareStep.ts',
  'utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire.ts',
  'utils/aiRuntime/agents/edge/edgePlaywright/edgeSession.ts',
  'utils/aiRuntime/core/promptAssembler.ts',
  'utils/aiRuntime/core/chatStreamAdapter.ts',
  'utils/aiRuntime/agents/subagents/subagentTurnSetup.ts',
  'utils/nodeServer/server/ai/codeCli',
  'utils/nodeServer/server/ai/sessions.ts',
  'utils/nodeServer/server/edge/ai/intent.ts',
  'utils/nodeServer/server/edge/ai/bookmarkMeta.ts',
  'utils/nodeServer/server/wallpaper/ai/skills.ts',
  'utils/nodeServer/server/desktop/ai/skills.ts',
];

// info G2 已删除的旧域 Agent / 旧 Edge 流装配面（相对 src/main）
const DELETED_MODULE_PATHS = [
  'utils/aiRuntime/agents/AppAiAgent.ts',
  'utils/aiRuntime/agents/DesktopAiAgent.ts',
  'utils/aiRuntime/agents/EdgeAiAgent.ts',
  'utils/aiRuntime/agents/TerminalAiAgent.ts',
  'utils/aiRuntime/agents/WallpaperAiAgent.ts',
  'utils/aiRuntime/agents/createFeatureAgent.ts',
  'utils/aiRuntime/agents/featureAgentModelResolution.ts',
  'utils/aiRuntime/agents/shared/featureAgent.ts',
  'utils/aiRuntime/agents/shared/featureChatParams.ts',
  'utils/aiRuntime/agents/terminal/types.ts',
  'utils/aiRuntime/core/stream/context/EdgeChatContextProvider.ts',
  'utils/aiRuntime/core/stream/context/edgeSteerContinuation.ts',
  'utils/nodeServer/server/ai/unifiedStreamChat.ts',
  'utils/nodeServer/server/ai/unifiedStreamApproval.ts',
  'utils/nodeServer/server/ai/shared/streamChat.ts',
  'utils/nodeServer/server/ai/shared/sseIntegrityStrip.ts',
  'utils/nodeServer/server/edge/ai/streamChat.ts',
  'utils/nodeServer/server/edge/ai/streamInspect.ts',
  'utils/nodeServer/server/edge/ai/skills.ts',
  'utils/nodeServer/server/edge/ai/sessions.ts',
  'utils/nodeServer/server/edge/ai/messages.ts',
  'utils/nodeServer/router/ai/stream.ts',
];

// info 禁止的依赖目标（旧驱动类型 / 已删除旧域 Agent / 旧 Edge 流装配）
const FORBIDDEN_IMPORTS = [
  { label: 'claudeCode/types', pattern: /(?:^|\/)claudeCode\/types$/ },
  { label: '旧域 AppAiAgent', pattern: /(?:^|\/)agents\/AppAiAgent$/ },
  { label: '旧域 DesktopAiAgent', pattern: /(?:^|\/)agents\/DesktopAiAgent$/ },
  { label: '旧域 EdgeAiAgent', pattern: /(?:^|\/)agents\/EdgeAiAgent$/ },
  { label: '旧域 TerminalAiAgent', pattern: /(?:^|\/)agents\/TerminalAiAgent$/ },
  { label: '旧域 WallpaperAiAgent', pattern: /(?:^|\/)agents\/WallpaperAiAgent$/ },
  { label: '旧域 createFeatureAgent', pattern: /(?:^|\/)agents\/createFeatureAgent$/ },
  {
    label: '旧域 featureAgentModelResolution',
    pattern: /(?:^|\/)agents\/featureAgentModelResolution$/,
  },
  { label: '旧域 shared/featureAgent', pattern: /(?:^|\/)agents\/shared\/featureAgent$/ },
  { label: '旧域 shared/featureChatParams', pattern: /(?:^|\/)agents\/shared\/featureChatParams$/ },
  { label: '旧域 terminal/types', pattern: /(?:^|\/)agents\/terminal\/types$/ },
  {
    label: '旧 Edge 流 Provider',
    pattern: /(?:^|\/)core\/stream\/context\/EdgeChatContextProvider$/,
  },
  {
    label: '旧 Edge steer 续跑',
    pattern: /(?:^|\/)core\/stream\/context\/edgeSteerContinuation$/,
  },
  {
    label: '旧统一流 handler',
    pattern: /(?:^|\/)nodeServer\/server\/ai\/unifiedStreamChat$/,
  },
  {
    label: '旧统一流审批 handler',
    pattern: /(?:^|\/)nodeServer\/server\/ai\/unifiedStreamApproval$/,
  },
  {
    label: '旧共享流装配',
    pattern: /(?:^|\/)nodeServer\/server\/ai\/shared\/streamChat$/,
  },
  {
    label: '旧 Edge 流路由服务',
    pattern: /(?:^|\/)nodeServer\/server\/edge\/ai\/(?:streamChat|streamInspect|skills|sessions|messages)$/,
  },
];

// info 禁止在保留模块中出现的旧装配类型标识符
const FORBIDDEN_IDENTIFIERS = [
  { label: 'FeatureChatParams', pattern: /\bFeatureChatParams\b/ },
  { label: 'EdgeChatParams', pattern: /\bEdgeChatParams\b/ },
];

// info 提取 import / export / 动态 import / require 的模块说明符
const SPECIFIER_PATTERNS = [
  /(?:import|export)\s+(?:type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]/g,
  /import\(\s*['"]([^'"]+)['"]\s*\)/g,
  /require\(\s*['"]([^'"]+)['"]\s*\)/g,
];

// info 递归收集生产代码 .ts 文件（跳过测试目录与测试文件）
function collectTypeScriptFiles(targetPath: string): string[] {
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    return targetPath.endsWith('.ts') && !targetPath.endsWith('.test.ts')
      ? [targetPath]
      : [];
  }

  const files: string[] = [];
  const entries = fs.readdirSync(targetPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '__tests__') continue;
    const entryPath = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTypeScriptFiles(entryPath));
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts')
    ) {
      files.push(entryPath);
    }
  }
  return files;
}

// info 提取单个文件中的模块说明符
function extractSpecifiers(source: string): string[] {
  const specifiers = new Set<string>();
  for (const pattern of SPECIFIER_PATTERNS) {
    pattern.lastIndex = 0;
    let match = pattern.exec(source);
    while (match) {
      specifiers.add(match[1]);
      match = pattern.exec(source);
    }
  }
  return Array.from(specifiers);
}

// info 收集保留模块下的全部生产代码文件
function collectRetainedFiles(): string[] {
  const files: string[] = [];
  for (const relativePath of RETAINED_MODULE_PATHS) {
    const absolutePath = path.join(MAIN_ROOT, relativePath);
    files.push(...collectTypeScriptFiles(absolutePath));
  }
  return files;
}

describe('主进程保留模块 import 方向守卫', () => {
  // info 保留模块路径必须真实存在，避免清单失效导致守卫空跑
  it('保留模块清单存在', () => {
    for (const relativePath of RETAINED_MODULE_PATHS) {
      expect(fs.existsSync(path.join(MAIN_ROOT, relativePath))).toBe(true);
    }
  });

  // info 保留模块不得 import claudeCode/types 或已删除旧域模块
  it('保留模块不得依赖 claudeCode/types 或已删除旧域模块', () => {
    const violations: string[] = [];
    for (const filePath of collectRetainedFiles()) {
      const source = fs.readFileSync(filePath, 'utf8');
      const relativeFile = path.relative(MAIN_ROOT, filePath).replace(/\\/g, '/');
      for (const specifier of extractSpecifiers(source)) {
        for (const forbidden of FORBIDDEN_IMPORTS) {
          if (forbidden.pattern.test(specifier)) {
            violations.push(`${relativeFile} -> ${specifier}（${forbidden.label}）`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  // info 保留模块不得再引用旧装配参数类型
  it('保留模块不得引用 FeatureChatParams / EdgeChatParams', () => {
    const violations: string[] = [];
    for (const filePath of collectRetainedFiles()) {
      const source = fs.readFileSync(filePath, 'utf8');
      const relativeFile = path.relative(MAIN_ROOT, filePath).replace(/\\/g, '/');
      for (const forbidden of FORBIDDEN_IDENTIFIERS) {
        if (forbidden.pattern.test(source)) {
          violations.push(`${relativeFile}（${forbidden.label}）`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  // info G2 删除面必须保持删除，防止旧装配文件回流
  it('旧域 Agent 与旧 Edge 流装配文件保持删除', () => {
    const existing = DELETED_MODULE_PATHS.filter((relativePath) =>
      fs.existsSync(path.join(MAIN_ROOT, relativePath)),
    );
    expect(existing).toEqual([]);
  });
});
