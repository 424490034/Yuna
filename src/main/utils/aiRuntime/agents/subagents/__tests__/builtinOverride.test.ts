/**
 * @jest-environment node
 */
// info builtinOverride 测试 — 验证内置Agent覆盖层的加载/保存/合并逻辑

const mockGetPath = jest.fn();
const mockReadFile = jest.fn();
const mockWriteFile = jest.fn();
const mockMkdir = jest.fn();

jest.mock('electron', () => ({
  app: { getPath: mockGetPath },
}));

jest.mock('fs/promises', () => ({
  readFile: mockReadFile,
  writeFile: mockWriteFile,
  mkdir: mockMkdir,
}));

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../builtinRegistry', () => ({
  BUILTIN_SUBAGENTS: [
    {
      id: 'builtin:test-agent',
      name: 'Test Agent',
      source: 'builtin',
      avatar: '🤖',
      description: 'Test agent description',
      systemPrompt: 'You are a test agent',
      whenToCall: 'When testing',
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      permissionMode: 'default',
      callableAsSubagent: true,
      apiCallable: false,
      heartbeatEnabled: false,
      disabledTools: [],
      mcps: [],
    },
    {
      id: 'builtin:another-agent',
      name: 'Another Agent',
      source: 'builtin',
      avatar: '🔧',
      description: 'Another test agent',
      systemPrompt: 'Another system prompt',
      whenToCall: 'Another scenario',
      modelRef: 'gpt-4',
      planModelRef: null,
      smallModelRef: null,
      permissionMode: 'default',
      callableAsSubagent: true,
      apiCallable: false,
      heartbeatEnabled: false,
      disabledTools: ['tool1'],
      mcps: [],
    },
  ],
}));

describe('builtinOverride', () => {
  beforeEach(() => {
    jest.resetModules();
    mockGetPath.mockReturnValue('/mock/userData');
    mockReadFile.mockReset();
    mockWriteFile.mockReset();
    mockMkdir.mockReset();
    // 默认：文件不存在
    mockReadFile.mockRejectedValue(new Error('ENOENT: no such file or directory'));
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  // ─── loadOverrides ───

  describe('loadOverrides', () => {
    it('文件不存在时返回空对象', async () => {
      const { loadOverrides } = await import('../builtinOverride');
      const result = await loadOverrides();
      expect(result).toEqual({});
    });

    it('文件存在时返回解析后的覆盖数据', async () => {
      mockReadFile.mockResolvedValue(
        JSON.stringify({ overrides: { 'builtin:test-agent': { name: '覆盖名称' } } }),
      );
      const { loadOverrides } = await import('../builtinOverride');
      const result = await loadOverrides();
      expect(result).toEqual({ 'builtin:test-agent': { name: '覆盖名称' } });
    });

    it('文件内容为空时返回空对象', async () => {
      mockReadFile.mockResolvedValue('{}');
      const { loadOverrides } = await import('../builtinOverride');
      const result = await loadOverrides();
      expect(result).toEqual({});
    });

    it('缓存命中时不再读取文件', async () => {
      mockReadFile.mockResolvedValue(
        JSON.stringify({ overrides: { 'builtin:test-agent': { name: '覆盖名称' } } }),
      );
      const { loadOverrides } = await import('../builtinOverride');
      await loadOverrides(); // 第一次：读取文件
      mockReadFile.mockClear();
      const result = await loadOverrides(); // 第二次：命中缓存，不读文件
      expect(result).toEqual({ 'builtin:test-agent': { name: '覆盖名称' } });
      expect(mockReadFile).not.toHaveBeenCalled();
    });
  });

  // ─── getOverride ───

  describe('getOverride', () => {
    it('缓存未初始化时返回 null', async () => {
      const { getOverride } = await import('../builtinOverride');
      // 未调用 loadOverrides，缓存为 null
      expect(getOverride('builtin:test-agent')).toBeNull();
    });

    it('获取已存在的覆盖值', async () => {
      mockReadFile.mockResolvedValue(
        JSON.stringify({ overrides: { 'builtin:test-agent': { name: '覆盖名称' } } }),
      );
      const { loadOverrides, getOverride } = await import('../builtinOverride');
      await loadOverrides();
      const result = getOverride('builtin:test-agent');
      expect(result).toEqual({ name: '覆盖名称' });
    });

    it('不存在的 id 返回 null', async () => {
      mockReadFile.mockResolvedValue(
        JSON.stringify({ overrides: { 'builtin:test-agent': { name: '覆盖名称' } } }),
      );
      const { loadOverrides, getOverride } = await import('../builtinOverride');
      await loadOverrides();
      expect(getOverride('builtin:nonexistent')).toBeNull();
    });
  });

  // ─── setOverride ───

  describe('setOverride', () => {
    it('设置覆盖并持久化到磁盘', async () => {
      const { setOverride } = await import('../builtinOverride');
      await setOverride('builtin:test-agent', { name: '新名称' });

      // 验证写入文件
      expect(mockWriteFile).toHaveBeenCalledTimes(1);
      const writeArg = mockWriteFile.mock.calls[0][1];
      const parsed = JSON.parse(writeArg);
      expect(parsed.overrides['builtin:test-agent']).toEqual({ name: '新名称' });
    });

    it('多次设置同一 Agent 会合并覆盖', async () => {
      const { setOverride, getOverride, loadOverrides } = await import('../builtinOverride');
      await setOverride('builtin:test-agent', { name: '新名称' });
      await setOverride('builtin:test-agent', { systemPrompt: '新提示词' });
      await loadOverrides(); // 刷新缓存（实际已是最新）
      const result = getOverride('builtin:test-agent');
      expect(result).toEqual({ name: '新名称', systemPrompt: '新提示词' });
    });

    it('不同 Agent 的覆盖互不影响', async () => {
      const { setOverride, getOverride, loadOverrides } = await import('../builtinOverride');
      await setOverride('builtin:test-agent', { name: 'Agent A' });
      await setOverride('builtin:another-agent', { name: 'Agent B' });
      await loadOverrides();
      expect(getOverride('builtin:test-agent')).toEqual({ name: 'Agent A' });
      expect(getOverride('builtin:another-agent')).toEqual({ name: 'Agent B' });
    });
  });

  // ─── clearOverride ───

  describe('clearOverride', () => {
    it('清除指定覆盖后不再存在', async () => {
      const { setOverride, clearOverride, getOverride, loadOverrides } = await import('../builtinOverride');
      await setOverride('builtin:test-agent', { name: '待清除' });
      await clearOverride('builtin:test-agent');
      await loadOverrides();
      expect(getOverride('builtin:test-agent')).toBeNull();
    });

    it('清除不存在的覆盖不会报错', async () => {
      const { clearOverride } = await import('../builtinOverride');
      await expect(clearOverride('builtin:nonexistent')).resolves.toBeUndefined();
    });
  });

  // ─── saveOverrides ───

  describe('saveOverrides', () => {
    it('写入文件包含正确的路径和内容', async () => {
      const { loadOverrides, saveOverrides } = await import('../builtinOverride');
      await loadOverrides();
      mockWriteFile.mockClear();
      await saveOverrides();
      expect(mockWriteFile).toHaveBeenCalledTimes(1);
      expect(mockWriteFile.mock.calls[0][0]).toContain('builtinAgentOverrides.json');
      expect(mockMkdir).toHaveBeenCalledWith('/mock/userData', { recursive: true });
    });
  });

  // ─── getMergedConfig ───

  describe('getMergedConfig', () => {
    it('缓存未初始化时返回 null 并记录警告', async () => {
      const { getMergedConfig } = await import('../builtinOverride');
      const { aiLogger } = jest.requireActual('../../../../logger');
      expect(getMergedConfig('builtin:test-agent')).toBeNull();
      expect(aiLogger.warn).toHaveBeenCalled();
    });

    it('不存在的内置 Agent 返回 null', async () => {
      const { loadOverrides, getMergedConfig } = await import('../builtinOverride');
      await loadOverrides();
      expect(getMergedConfig('builtin:nonexistent')).toBeNull();
    });

    it('无覆盖时返回内置配置', async () => {
      const { loadOverrides, getMergedConfig } = await import('../builtinOverride');
      await loadOverrides();
      const result = getMergedConfig('builtin:test-agent');
      expect(result).not.toBeNull();
      expect(result!.id).toBe('builtin:test-agent');
      expect(result!.name).toBe('Test Agent');
      expect(result!.systemPrompt).toBe('You are a test agent');
    });

    it('有覆盖时返回合并后的配置（覆盖优先）', async () => {
      mockReadFile.mockResolvedValue(
        JSON.stringify({ overrides: { 'builtin:test-agent': { name: '覆盖名称', systemPrompt: '覆盖提示词' } } }),
      );
      const { loadOverrides, getMergedConfig } = await import('../builtinOverride');
      await loadOverrides();
      const result = getMergedConfig('builtin:test-agent');
      expect(result).not.toBeNull();
      // 覆盖字段优先
      expect(result!.name).toBe('覆盖名称');
      expect(result!.systemPrompt).toBe('覆盖提示词');
      // 未覆盖字段保留内置值
      expect(result!.id).toBe('builtin:test-agent');
      expect(result!.whenToCall).toBe('When testing');
    });
  });
});