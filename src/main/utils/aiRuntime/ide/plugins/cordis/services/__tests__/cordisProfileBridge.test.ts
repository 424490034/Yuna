/**
 * cordisProfileBridge 测试：验证 configEditor 读写宿主组合行（ui-cua）并持久化。
 */
import { mountCordisProfileBridge } from '../cordisProfileBridge';
import { readHostRowConfig, resetHostRowConfigForTest } from '../../hostRowConfigStore';

/** 测试用 Loader 条目形状 */
interface FakeLoaderEntry {
  options: { id?: string; name?: string; config?: unknown };
  fiber?: { state?: number; resolveConfig: (config: unknown) => unknown };
  update: (options: { config?: unknown }) => Promise<void>;
}

/** 测试用 configEditor 形状 */
interface FakeConfigEditor {
  documentPath: string;
  entries: () => FakeLoaderEntry[];
  configuration: () => Array<{
    entry: FakeLoaderEntry;
    inherited: Record<string, unknown>;
    override: Record<string, unknown>;
    inserted: boolean;
  }>;
  edit: (
    entry: FakeLoaderEntry,
    change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>,
  ) => Promise<void>;
}

/** 构造仅含 provide 的根 Context 与已提供值表 */
function createRootContext(): {
  ctx: { provide: (name: string, value: unknown) => void };
  provided: Map<string, unknown>;
} {
  const provided = new Map<string, unknown>();
  return {
    ctx: {
      provide: (name: string, value: unknown): void => {
        provided.set(name, value);
      },
    },
    provided,
  };
}

/** 构造 ui-cua 宿主行条目（可覆盖字段） */
function createUiCuaEntry(patch: Partial<FakeLoaderEntry> = {}): {
  entry: FakeLoaderEntry;
  resolveConfig: jest.Mock;
  update: jest.Mock<Promise<void>, [{ config?: unknown }]>;
} {
  const resolveConfig = jest.fn((config: unknown): unknown => config);
  const update = jest.fn(async (_options: { config?: unknown }): Promise<void> => undefined);
  const entry: FakeLoaderEntry = {
    options: {
      id: 'ui-cua',
      name: '@deepseek-ai/dsh-cua',
      config: { enabled: false, blockSystemInput: true, blockPreview: false, blockAnimations: false },
    },
    fiber: { state: 2, resolveConfig },
    update,
    ...patch,
  };
  return { entry, resolveConfig, update };
}

describe('cordisProfileBridge', () => {
  beforeEach(() => {
    resetHostRowConfigForTest();
  });

  it('挂载后提供 profileContext 与 configEditor，configuration 返回条目配置', () => {
    const { entry } = createUiCuaEntry();
    const { ctx, provided } = createRootContext();
    const loader = { entries: (): FakeLoaderEntry[] => [entry] };
    mountCordisProfileBridge({ ...ctx, loader });
    expect(provided.has('profileContext')).toBe(true);
    const profile = provided.get('profileContext') as { name: string; installAnchor: string };
    expect(profile.name).toBe('yuna');
    expect(typeof profile.installAnchor).toBe('string');
    const editor = provided.get('configEditor') as FakeConfigEditor;
    expect(typeof editor.documentPath).toBe('string');
    expect(editor.entries()).toEqual([entry]);
    const rows = editor.configuration();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.entry).toBe(entry);
    expect(rows[0]?.override).toEqual(entry.options.config);
    expect(rows[0]?.inherited).toEqual({});
    expect(rows[0]?.inserted).toBe(true);
  });

  it('edit ui-cua 行：schema 校验后更新 Loader 并落盘宿主行配置', async () => {
    const { entry, resolveConfig, update } = createUiCuaEntry();
    const { ctx, provided } = createRootContext();
    mountCordisProfileBridge({ ...ctx, loader: { entries: (): FakeLoaderEntry[] => [entry] } });
    const editor = provided.get('configEditor') as FakeConfigEditor;
    await editor.edit(entry, (current) => ({ ...current, blockSystemInput: true }));
    const expected = { enabled: false, blockSystemInput: true, blockPreview: false, blockAnimations: false };
    expect(resolveConfig).toHaveBeenCalledWith(expected);
    expect(update).toHaveBeenCalledWith({ config: expected });
    expect(readHostRowConfig('ui-cua')).toEqual(expected);
  });

  it('edit schema 校验失败：抛错且不更新 Loader、不落盘', async () => {
    const { entry, resolveConfig, update } = createUiCuaEntry();
    resolveConfig.mockImplementation(() => {
      throw new Error('invalid config');
    });
    const { ctx, provided } = createRootContext();
    mountCordisProfileBridge({ ...ctx, loader: { entries: (): FakeLoaderEntry[] => [entry] } });
    const editor = provided.get('configEditor') as FakeConfigEditor;
    await expect(editor.edit(entry, (current) => ({ ...current, enabled: true }))).rejects.toThrow('invalid config');
    expect(update).not.toHaveBeenCalled();
    expect(readHostRowConfig('ui-cua')).toEqual({
      enabled: true,
      blockSystemInput: false,
      blockPreview: false,
      blockAnimations: false,
    });
  });

  it('edit 条目 fiber 已释放：抛错且不触发更新', async () => {
    const { entry, update } = createUiCuaEntry({ fiber: undefined });
    const { ctx, provided } = createRootContext();
    mountCordisProfileBridge({ ...ctx, loader: { entries: (): FakeLoaderEntry[] => [entry] } });
    const editor = provided.get('configEditor') as FakeConfigEditor;
    await expect(editor.edit(entry, (current) => current)).rejects.toThrow('Configuration entry is no longer available');
    expect(update).not.toHaveBeenCalled();
  });

  it('configuration 展开 volatile 活引用后再克隆（不抛 DataCloneError）', () => {
    const volatileValue = {
      [Symbol.for('cosmokit.volatile.write')]: (): void => undefined,
      get: (): boolean => true,
    };
    const { entry } = createUiCuaEntry();
    entry.options.config = {
      enabled: volatileValue,
      blockSystemInput: false,
      blockPreview: false,
      blockAnimations: false,
    };
    const { ctx, provided } = createRootContext();
    mountCordisProfileBridge({ ...ctx, loader: { entries: (): FakeLoaderEntry[] => [entry] } });
    const editor = provided.get('configEditor') as FakeConfigEditor;
    const rows = editor.configuration();
    expect(rows[0]?.override).toEqual({
      enabled: true,
      blockSystemInput: false,
      blockPreview: false,
      blockAnimations: false,
    });
  });

  it('重复挂载：以最新目录事实覆盖并提供服务', () => {
    const { entry } = createUiCuaEntry();
    const { ctx, provided } = createRootContext();
    const root = { ...ctx, loader: { entries: (): FakeLoaderEntry[] => [entry] } };
    mountCordisProfileBridge(root);
    const first = provided.get('profileContext');
    mountCordisProfileBridge(root);
    expect(provided.get('profileContext')).not.toBe(first);
    expect(typeof (provided.get('configEditor') as FakeConfigEditor).edit).toBe('function');
  });
});
