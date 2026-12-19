/**
 * @jest-environment node
 */
// info 记忆/计划接线契约（条7 local 迁移 / 条10 会话注册表 / 条14 结构化命中 / 后端同口径）：
// info chatRpc 顶层依赖无法在 jest 直接加载，接线断言走源码契约（既有范式，同 urlSchemeGroundWiring）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info chatRpc 源码（接线契约断言数据源）
const chatRpcSource = readFileSync(join(__dirname, '..', 'chatRpc.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时断言失败便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatRpcSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('memory:// 会话注册表接线（投影活跃会话四字段）', () => {
  it('ensureMemoryWired 注入 setMemorySessionRegistry 并投影 sessionId/sessionFile/cwd/backendId', () => {
    const idx = indexOfOrThrow('setMemorySessionRegistry({');
    const block = chatRpcSource.slice(idx, idx + 1400);
    expect(block).toContain('sessionId: thread.id');
    expect(block).toContain('sessionFile: sessionFilePath(');
    expect(block).toContain("stored.startsWith('folder:')");
    expect(block).toContain('backendId: resolveBackendId()');
  });

  it('提供方与 SchemeHost 后端同源（backendId 复用同一解析器）', () => {
    expect(chatRpcSource).toContain('const resolveBackendId = ');
    expect(chatRpcSource).toContain('setSchemeHostMemoryBackendReader(resolveBackendId)');
    expect(chatRpcSource).toContain('backendId: resolveBackendId');
  });
});

describe('mnemopi 结构化命中接线（条14）', () => {
  it('findById 切换为 findMnemopiHitById（结构化 bank/store/时间戳）', () => {
    const idx = indexOfOrThrow('findById: (cwd, id) => findMnemopiHitById(');
    expect(idx).toBeGreaterThanOrEqual(0);
    // info 旧的纯正文串适配不再作为数据源（normalizeMnemopiHit 兼容双形状保留）
    expect(chatRpcSource).not.toContain('findMnemopiById(agentDir()');
  });
});

describe('计划批准转执行的 local:// 工件迁移接线（条7）', () => {
  it('planExecute 分支调用 migrateLocalArtifactsForOptions（一次性迁移，同根无操作）', () => {
    const idx = indexOfOrThrow('void migrateLocalArtifactsForOptions(');
    const block = chatRpcSource.slice(idx - 600, idx + 300);
    expect(block).toContain('if (planExecute) {');
    expect(block).toContain('{ sessionId: threadId }');
  });
});
