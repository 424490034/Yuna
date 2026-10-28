// info 主进程保留模块方向性 import 守卫
// info 目的：防止保留模块反向依赖已删除的运行时驱动或旧域 Feature Agent，保证 P4 删除可收敛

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
  'utils/aiRuntime/agents/edge/edgePlaywright',
  'utils/aiRuntime/core/promptAssembler.ts',
  'utils/aiRuntime/core/chatStreamAdapter.ts',
  'utils/aiRuntime/core/stream/types.ts',
  'utils/aiRuntime/core/stream/finalMessageAccumulator.ts',
  'utils/aiRuntime/core/stream/StreamBuffer.ts',
  'utils/aiRuntime/core/stream/lifecycle/StreamLifecycle.ts',
  'utils/aiRuntime/core/session',
  'utils/aiRuntime/core/tools',
  'utils/aiRuntime/agents/subagents/subagentTurnSetup.ts',
  'utils/nodeServer/server/ai/codeCli',
  'utils/nodeServer/server/ai/sessions.ts',
  'utils/nodeServer/server/edge/ai/intent.ts',
  'utils/nodeServer/server/edge/ai/bookmarkMeta.ts',
  'utils/nodeServer/server/wallpaper/ai/skills.ts',
  'utils/nodeServer/server/desktop/ai/skills.ts',
];

// info G1/G2 已删除的运行时驱动、旧域 Agent / 旧 Edge 流装配面（相对 src/main）
const DELETED_PATHS = [
  'utils/aiRuntime/runtimes/claudeCode',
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
  'utils/aiRuntime/agents/edge/edgePlaywright/tools',
  'utils/aiRuntime/agents/edge/edgePlaywright/promptTemplates.ts',
  'utils/aiRuntime/agents/edge/edgePlaywright/elementContext.ts',
  'utils/aiRuntime/agents/edge/edgePlaywright/edgePrepareStep.ts',
  // G3b：旧 core/stream 执行链
  'utils/aiRuntime/core/stream/StreamManager.ts',
  'utils/aiRuntime/core/stream/index.ts',
  'utils/aiRuntime/core/stream/context/ChatContextProvider.ts',
  'utils/aiRuntime/core/stream/context/dispatch.ts',
  'utils/aiRuntime/core/stream/listeners/IpcWebContentsListener.ts',
  'utils/aiRuntime/core/stream/listeners/TraceFlushListener.ts',
  'utils/aiRuntime/core/stream/compactReplay.ts',
  'utils/aiRuntime/core/stream/chunkConverter.ts',
  'utils/aiRuntime/core/stream/AsyncQueue.ts',
  'utils/aiRuntime/core/stream/KeyedMutex.ts',
  // G3b：旧 core/tools 执行链路
  'utils/aiRuntime/core/tools/continueConversation.ts',
  'utils/aiRuntime/core/tools/streamConsumer.ts',
  'utils/aiRuntime/core/tools/approvalCompletionHandler.ts',
  'utils/aiRuntime/core/tools/toolExecutor.ts',
  // G3b：零引用文件清理
  'utils/aiRuntime/agents/shared/fileUtils.ts',
  'utils/aiRuntime/agents/shared/singleton.ts',
  'utils/aiRuntime/agents/app/appPrompt.ts',
  'utils/aiRuntime/agents/app/appTools.ts',
  'utils/aiRuntime/agents/desktop/desktopPrompt.ts',
  'utils/aiRuntime/agents/terminal/terminalPrompt.ts',
  'utils/aiRuntime/agents/wallpaper/wallpaperPrompt.ts',
  'utils/aiRuntime/agents/edge/topic.ts',
  // G3b：零引用提示词与孤儿目录清理
  'utils/aiRuntime/agents/app/prompts/system_prompt.md',
];

// 当前仍存在但已零源码引用的保留候补（相对 src/main），删除后应迁入 DELETED_PATHS
const ZERO_REF_LIST = ['utils/aiRuntime/runtimes/registerDrivers.ts'];

// 引用统计扫描根目录（覆盖渲染层与主进程全量源码）
const SRC_ROOT = path.resolve(REPO_ROOT, 'src');

// info G3a 已删除的旧 Edge 工具层依赖目标（含底座内相对引用写法）
const DELETED_EDGE_TOOL_LAYER_IMPORTS = [
  { label: '旧 Edge 工具层', pattern: /(?:^|\/)edgePlaywright\/tools(?:\/|$)|^\.\/tools(?:\/|$)/ },
  { label: '旧 Edge 提示模板', pattern: /(?:^|\/)edgePlaywright\/promptTemplates$|^\.\/promptTemplates$/ },
  { label: '旧 Edge 元素上下文', pattern: /(?:^|\/)edgePlaywright\/elementContext$|^\.\/elementContext$/ },
  { label: '旧 Edge prepare 层', pattern: /(?:^|\/)edgePlaywright\/edgePrepareStep$|^\.\/edgePrepareStep$/ },
];

// info 禁止的依赖目标（已删除运行时驱动 / 旧驱动类型 / 已删除旧域 Agent / 旧 Edge 流装配 / 旧 Edge 工具层）
const FORBIDDEN_IMPORTS = [
  { label: '已删除运行时驱动', pattern: /(?:^|\/)runtimes\/claudeCode(?:\/|$)/ },
  { label: '已归退的 Agent SDK', pattern: /^@anthropic-ai\/claude-agent-sdk$/ },
  { label: '旧驱动类型', pattern: /(?:^|\/)claudeCode\/types$/ },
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
    label: '旧流执行链入口',
    pattern: /(?:^|\/)core\/stream(?:\/index)?$/,
  },
  {
    label: '旧流执行器',
    pattern: /(?:^|\/)core\/stream\/StreamManager$/,
  },
  {
    label: '旧流上下文 Provider',
    pattern: /(?:^|\/)core\/stream\/context\/(?:ChatContextProvider|dispatch)$/,
  },
  {
    label: '旧流监听器',
    pattern: /(?:^|\/)core\/stream\/listeners\/(?:IpcWebContentsListener|TraceFlushListener)$/,
  },
  {
    label: '旧流辅助模块',
    pattern: /(?:^|\/)core\/stream\/(?:compactReplay|chunkConverter|AsyncQueue|KeyedMutex)$/,
  },
  {
    label: '旧工具执行链路',
    pattern: /(?:^|\/)core\/tools\/(?:continueConversation|streamConsumer|approvalCompletionHandler|toolExecutor)$/,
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
  ...DELETED_EDGE_TOOL_LAYER_IMPORTS,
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

// info 递归收集 src 下全部源码文件（含测试，排除声明文件）
function collectSrcFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const child = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSrcFiles(child));
    } else if (
      entry.isFile() &&
      /\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith('.d.ts')
    ) {
      files.push(child);
    }
  }
  return files;
}

// info 将模块说明符解析为仓库根相对的正斜杠路径
function resolveSpecifier(fromFile: string, specifier: string): string | null {
  const clean = specifier.split('?')[0] ?? specifier;
  let base: string | null = null;
  if (clean.startsWith('.')) base = path.resolve(path.dirname(fromFile), clean);
  else if (clean.startsWith('@/')) base = path.join(SRC_ROOT, clean.slice(2));
  else if (clean.startsWith('src/')) base = path.join(REPO_ROOT, clean);
  if (!base) return null;
  return path.relative(REPO_ROOT, base).replace(/\\/g, '/');
}

// info 去除源码扩展名，忽略导入后缀差异
function stripSpecifierExtension(value: string): string {
  return value.replace(/\.(?:d\.)?[cm]?[jt]sx?$/, '');
}

// info 判断解析结果是否命中目标路径（文件全等或目录索引）
function matchesTarget(candidate: string, target: string): boolean {
  const resolved = stripSpecifierExtension(candidate);
  const expected = stripSpecifierExtension(target);
  return resolved === expected || `${resolved}/index` === expected || resolved === `${expected}/index`;
}

// info 统计相对 src/main 的目标文件被多少个源码文件引用
function countSourceReferences(relativePath: string, files: string[]): number {
  const target = `src/main/${relativePath}`;
  let refs = 0;
  for (const file of files) {
    const relativeFile = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
    if (relativeFile === target) continue;
    const source = fs.readFileSync(file, 'utf8');
    const hit = extractSpecifiers(source).some((specifier) => {
      const resolved = resolveSpecifier(file, specifier);
      return resolved !== null && matchesTarget(resolved, target);
    });
    if (hit) refs += 1;
  }
  return refs;
}

describe('主进程保留模块 import 方向守卫', () => {
  // info 保留模块路径必须真实存在，避免清单失效导致守卫空跑
  it('保留模块清单存在', () => {
    for (const relativePath of RETAINED_MODULE_PATHS) {
      expect(fs.existsSync(path.join(MAIN_ROOT, relativePath))).toBe(true);
    }
  });

  // info 保留模块不得 import 已删除运行时驱动或已删除旧域模块
  it('保留模块不得依赖已删除运行时驱动或已删除旧域模块', () => {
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

  // info G3a：保留浏览器底座不得反向引用已删除的旧 Edge 工具层
  it('保留浏览器底座不得引用已删除的旧 Edge 工具层', () => {
    const violations: string[] = [];
    for (const filePath of collectRetainedFiles()) {
      const source = fs.readFileSync(filePath, 'utf8');
      const relativeFile = path.relative(MAIN_ROOT, filePath).replace(/\\/g, '/');
      for (const specifier of extractSpecifiers(source)) {
        for (const forbidden of DELETED_EDGE_TOOL_LAYER_IMPORTS) {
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

  // info G1/G2/G3a/G3b 删除面必须保持删除，防止旧驱动、旧装配、旧工具层与旧流执行链回流
  it('旧运行时驱动、旧域 Agent、旧 Edge 工具层与旧流执行链文件保持删除', () => {
    const existing = DELETED_PATHS.filter((relativePath) =>
      fs.existsSync(path.join(MAIN_ROOT, relativePath)),
    );
    expect(existing).toEqual([]);
  });

  // info 零引用清单必须真实存在且无源码引用，证明其可安全删除且未被回流
  it('零引用清单文件保持存在且无源码引用', () => {
    const files = collectSrcFiles(SRC_ROOT);
    const violations: string[] = [];
    for (const relativePath of ZERO_REF_LIST) {
      if (!fs.existsSync(path.join(MAIN_ROOT, relativePath))) {
        violations.push(`${relativePath}（缺失）`);
        continue;
      }
      const refs = countSourceReferences(relativePath, files);
      if (refs !== 0) violations.push(`${relativePath}（引用数=${refs}）`);
    }
    expect(violations).toEqual([]);
  });

  // info G3b：main.ts 启动/退出不再装配旧流执行链，pending 清理语义由 SqliteBackend 直接承接
  it('main.ts 不引用旧流执行链且保留 pending 清理', () => {
    const mainSource = fs.readFileSync(path.join(MAIN_ROOT, 'main.ts'), 'utf8');
    expect(mainSource).not.toMatch(/getStreamManager|core\/stream/);
    expect(mainSource).toContain('findPendingMessages');
    expect(mainSource).toContain('markMessagesError');
  });
});
