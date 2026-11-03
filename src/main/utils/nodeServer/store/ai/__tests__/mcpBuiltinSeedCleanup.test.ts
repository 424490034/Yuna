/**
 * @jest-environment node
 */
// info 内置 MCP seed 存量废弃行清理测试
// info 覆盖：ensureBuiltinServers 对已从 seed 移除的废弃 builtin 行（brave-search/dify-knowledge/didi-mcp）
// info 的物理删除、正常行保留、非内置行不误删、幂等与 seed 缺失防护
import type { BuiltinSeedRow } from '../../../../aiRuntime/mcp/builtins/types';
import { BUILTIN_SEED } from '../../../../aiRuntime/mcp/builtins/seed';
import { McpServerStore } from '../mcp';
import type { McpServerConfig } from '../../../../aiRuntime/mcp/types';

// info 已废弃的内置 serverId 清单（随本次清理从 seed 移除）
const DEPRECATED_SERVER_IDS = [
  'builtin.brave-search',
  'builtin.dify-knowledge',
  'builtin.didi-mcp',
];

// info 构造存量库配置行（形状符合 McpServerConfig）
function makeConfig(id: string, overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id,
    name: id,
    transport: 'inMemory',
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: true,
    isBuiltin: true,
    builtinId: id,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

// info 由当前 seed 生成正常内置存量行（serverId/name 取自 seed，避免触发 name/serverId 修复写入；
// info yuna-tools 等行历史上 serverId 与 builtinId 不同，所以按 seed 的 serverId 建行）
const SEED_ROWS: McpServerConfig[] = BUILTIN_SEED.map((row) =>
  makeConfig(row.serverId, {
    name: row.name,
    autoStart: row.autoStart ?? true,
  }),
);

// info 存量库行：当前 seed 全部正常行 + 三个废弃 builtin 行 + 用户自建行
const LEGACY_ROWS: McpServerConfig[] = [
  ...SEED_ROWS,
  makeConfig('builtin.brave-search'),
  makeConfig('builtin.dify-knowledge'),
  makeConfig('builtin.didi-mcp'),
  makeConfig('user-manual-server', {
    isBuiltin: false,
    builtinId: undefined,
    transport: 'stdio',
    autoStart: false,
  }),
];

// info 收集 deleteSql 捕获的 serverId
function deletedServerIds(spy: jest.SpyInstance): string[] {
  return spy.mock.calls.map((call) => (call[0] as { where: [string, string] }).where[1]);
}

describe('ensureBuiltinServers 废弃 builtin 行清理', () => {
  // info 各替身
  let getAllSpy: jest.SpyInstance;
  let deleteSpy: jest.SpyInstance;
  let insertSpy: jest.SpyInstance;
  let updateSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    getAllSpy = jest.spyOn(McpServerStore, 'getAll').mockResolvedValue(LEGACY_ROWS);
    deleteSpy = jest.spyOn(McpServerStore, 'deleteSql').mockResolvedValue(true);
    insertSpy = jest.spyOn(McpServerStore, 'insertSql').mockResolvedValue(undefined as never);
    updateSpy = jest.spyOn(McpServerStore, 'updateSql').mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // info seed 防线：三个废弃 builtinId 必须已从 seed 移除（防止回归复活）
  it('BUILTIN_SEED 不再包含 brave-search / dify-knowledge / didi-mcp', () => {
    const ids = BUILTIN_SEED.map((row) => row.builtinId);
    for (const deprecated of DEPRECATED_SERVER_IDS) {
      expect(ids).not.toContain(deprecated);
    }
  });

  // info 核心行为：存量废弃行被物理删除，正常行与用户自建行保留
  it('存量库含废弃行时调用后废弃行被清、正常行保留', async () => {
    const added = await McpServerStore.ensureBuiltinServers(BUILTIN_SEED);

    // info 三个废弃行按确定性 serverId 被删除
    const deleted = deletedServerIds(deleteSpy);
    for (const serverId of DEPRECATED_SERVER_IDS) {
      expect(deleted).toContain(serverId);
    }
    // info 正常内置行与用户自建行不被误删
    expect(deleted).not.toContain('user-manual-server');
    for (const row of SEED_ROWS) {
      expect(deleted).not.toContain(row.id);
    }
    // info 废弃行不会被重新插入
    const insertedIds = insertSpy.mock.calls.map(
      (call) => (call[0] as { data: { serverId: string } }).data.serverId,
    );
    for (const serverId of DEPRECATED_SERVER_IDS) {
      expect(insertedIds).not.toContain(serverId);
    }
    // info 正常行与 seed 完全一致，不产生新增与修复更新
    expect(added).toEqual([]);
    expect(updateSpy).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();
    expect(getAllSpy).toHaveBeenCalled();
  });

  // info 幂等：废弃行已清理后重复调用不再产生删除或插入
  it('重复调用幂等，不重复清理也不误删', async () => {
    await McpServerStore.ensureBuiltinServers(BUILTIN_SEED);
    const firstDeleted = deletedServerIds(deleteSpy).length;

    // info 模拟清理完成后的库状态（仅剩 seed 正常行与用户自建行）
    getAllSpy.mockResolvedValue([...SEED_ROWS, LEGACY_ROWS[LEGACY_ROWS.length - 1]]);
    deleteSpy.mockClear();
    insertSpy.mockClear();
    updateSpy.mockClear();

    await McpServerStore.ensureBuiltinServers(BUILTIN_SEED);

    // info 无删除、无插入、无更新
    expect(deletedServerIds(deleteSpy)).toEqual([]);
    expect(insertSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();
    expect(firstDeleted).toBe(3);
  });

  // info seed 加载失败防护：defs 为空时跳过清理，不误删全部内置行
  it('seed 缺失（defs 为空）时跳过清理', async () => {
    await McpServerStore.ensureBuiltinServers([] as BuiltinSeedRow[]);

    expect(deleteSpy).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();
  });
});
