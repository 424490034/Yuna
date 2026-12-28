/**
 * @jest-environment node
 */
// info AA4 受限目录设置域接线测试：ideChatService 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式，同 costGateWiring.test.ts）；
// info 命中判定语义由 agentApprovalCore.test.ts / restrictedFolderCore.test.ts 真实单测覆盖
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 截取源码中 start 与 end 锚点之间的片段（缺失时抛错便于定位） */
function sliceBetween(start: string, end: string): string {
  const startIdx = chatServiceSource.indexOf(start);
  expect(startIdx).toBeGreaterThanOrEqual(0);
  const endIdx = chatServiceSource.indexOf(end, startIdx);
  expect(endIdx).toBeGreaterThan(startIdx);
  return chatServiceSource.slice(startIdx, endIdx);
}

describe('AA4 受限目录设置域接线（readIdeInteractionSettings 读取链）', () => {
  it('交互安全快照携带 restrictedFolders 设置值', () => {
    const block = sliceBetween(
      'export function readIdeInteractionSettings()',
      'readLiveToolPermissionRules',
    );
    // info 设置域读取：agent.restrictedFolders 数组归一（非数组回落空数组 = 缺省行为不变）
    expect(block).toContain('agent.restrictedFolders');
    expect(block).toContain('restrictedFolders:');
    expect(block).toContain('Array.isArray');
  });

  it('轮次交互上下文透传会话 cwd（受限目录相对解析与 cwd 判定基准）', () => {
    const block = sliceBetween(
      'function buildIdeInteractionContext(',
      '构建团队编排交互门上下文',
    );
    // info 上下文对象透传 cwd；受限目录相对条目按会话根解析，shell/无路径工具按 cwd 判定
    expect(block).toContain('restrictedFolderCwd');
  });

  it('工具自报 args.cwd 透传受限目录门（shell 与写类同判）', () => {
    const block = sliceBetween(
      'export function resolveToolGateDecision(',
      'if (isWallpaperWriteToolName(toolName))',
    );
    // info 调用级工作目录进入闸门：不再固定按会话工作区判定
    expect(block).toContain('args.cwd');
    expect(block).toContain('shouldGateShellCommand(safety, shellCommand, callCwd)');
    // info 写类多目标聚合：move/copy 的源与目标逐个过闸，任一命中即询问
    expect(block).toContain('shouldGateWriteTool(safety, target, callCwd)');
  });

  it('只读类工具也检查受限目录（官方 read/glob/grep 与旧 read_file）', () => {
    const block = sliceBetween('const RESTRICTED_READ_TOOL_NAMES', 'async function requestBuiltinWriteApproval');
    expect(block).toContain("'read'");
    expect(block).toContain("'read_file'");
    expect(block).toContain("'glob'");
    expect(block).toContain("'grep'");
    expect(block).toContain('resolveRestrictedFolderGateAction');
  });
});
