/**
 * Filee MCP server 真实工厂冒烟测试
 * 验证 createFileeServer 可真实创建（非 mock），13 个工具全部注册进 McpServer；
 * 内部依赖（CliManager/TaskManager）mock 隔离 electron 与子进程链。
 */

// info 隔离 electron app（paths.ts 顶层依赖）
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/yuna-filee-mcp-test'), isPackaged: false },
}));
// info 隔离 logger（electron-log 链）
jest.mock('../../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
// info 隔离 CliManager 状态（避免探测磁盘/注册表）
jest.mock('../../../../../filee/CliManager', () => ({
  getFileeCliSnapshot: jest.fn(() => ({ status: 'not_installed' })),
  startFileeDownload: jest.fn(() => ({ status: 'downloading' })),
  resolveFileeCliPath: jest.fn(() => null),
}));
// info 隔离 TaskManager（避免 spawn 链）
jest.mock('../../../../../filee/FileeTaskManager', () => ({
  getFileeTask: jest.fn(() => null),
  listFileeTasks: jest.fn(() => []),
  submitFileeConvert: jest.fn(() => ({ taskId: 'ft_x', status: 'queued' })),
  cancelFileeTask: jest.fn(() => true),
  submitFileeWatch: jest.fn(() => ({ taskId: 'ft_w', status: 'running' })),
  fileeTaskStatusText: jest.fn((s: string) => s),
}));

// info MCP SDK 注册表：捕获 registerTool 调用，校验工具清单
const registeredTools = new Map<string, { description: string }>();

// info 构造带 registerTool 记录能力的 server 替身（不真连 InMemoryTransport，聚焦注册面）
jest.mock('@modelcontextprotocol/sdk/server/mcp.js', () => ({
  McpServer: class {
    // info 工具注册记录表
    tools = registeredTools;
    // info 捕获 registerTool 调用
    registerTool(name: string, spec: { description?: string }) {
      registeredTools.set(name, { description: spec.description ?? '' });
    }
  },
}));

describe('filee MCP server 工厂冒烟', () => {
  beforeEach(() => {
    registeredTools.clear();
  });

  it('createFileeServer 真实创建成功', async () => {
    const { createFileeServer } = await import('../index');
    const server = await createFileeServer();
    expect(server).toBeDefined();
  });

  it('13 个 filee_* 工具全部注册', async () => {
    const { createFileeServer } = await import('../index');
    await createFileeServer();
    const expected = [
      'filee_status',
      'filee_install',
      'filee_list_formats',
      'filee_convert',
      'filee_convert_status',
      'filee_convert_cancel',
      'filee_merge_pdf',
      'filee_split_pdf',
      'filee_compress_pdf',
      'filee_extract_archive',
      'filee_create_archive',
      'filee_watch_folder',
      'filee_task_list',
    ];
    for (const name of expected) {
      expect(registeredTools.has(name)).toBe(true);
    }
    expect(registeredTools.size).toBe(expected.length);
  });

  it('读类工具（status/list_formats/task_list）描述完整', async () => {
    const { createFileeServer } = await import('../index');
    await createFileeServer();
    // info 与 defaults.ts defaultAutoApproveTools 白名单一致：纯读工具必有中文描述
    for (const name of ['filee_status', 'filee_list_formats', 'filee_task_list']) {
      const spec = registeredTools.get(name);
      expect(spec?.description.length).toBeGreaterThan(4);
    }
  });

  it('parseFormatsJson 动态解析与降级行为', async () => {
    const { parseFormatsJson } = await import('../index');
    // info 标准输出解析
    const ok = parseFormatsJson(
      JSON.stringify({ formats: [{ id: 'png', name: 'PNG', category: 'image', extensions: ['png'] }] }),
    );
    expect(ok).toHaveLength(1);
    // info 非法输出返回 null（工具层降级静态矩阵）
    expect(parseFormatsJson('broken')).toBeNull();
  });
});
