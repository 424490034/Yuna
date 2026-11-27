// searchPlugins 模型工具单元测试：市场与已装插件的关键词检索（只读，无安装动作）
jest.mock('../../../../aiRuntime/ide/plugins/PluginManagerService', () => ({
  listMarketplaces: jest.fn(),
  scanInstalledPlugins: jest.fn(),
}));

import { searchPlugins } from '../searchPlugins';
import { listMarketplaces, scanInstalledPlugins } from '../../../../aiRuntime/ide/plugins/PluginManagerService';

const mockedList = listMarketplaces as jest.Mock;
const mockedScan = scanInstalledPlugins as jest.Mock;

// info 工具 execute 契约返回 unknown：统一收窄为 JSON 文本再解析
const runTool = async (params: { query: string; limit?: number }): Promise<string> =>
  (await searchPlugins.execute(params)) as string;

/** 构造市场视图夹具 */
function marketView(name: string, plugins: Array<Record<string, unknown>>) {
  return {
    name,
    description: `${name} market`,
    sourceKind: 'directory',
    sourceLabel: name,
    installLocation: `D:/mp/${name}`,
    manifestPath: `D:/mp/${name}/.claude-plugin/marketplace.json`,
    isLocal: true,
    canRefresh: false,
    pluginCount: plugins.length,
    error: null,
    plugins: plugins.map((p) => ({
      name: String(p.name ?? ''),
      description: String(p.description ?? ''),
      version: p.version ?? null,
      category: p.category ?? null,
      tags: Array.isArray(p.tags) ? p.tags : [],
      sourceKind: 'relative',
      installs: [],
    })),
  };
}

/** 构造已装插件记录夹具 */
function installedRecord(name: string, opts: { enabled?: boolean; marketplace?: string | null } = {}) {
  return {
    id: `${name}@mp`,
    dirName: name,
    pluginName: name,
    displayName: name,
    marketplaceName: opts.marketplace ?? null,
    scope: 'user',
    installDir: `D:/plugins/${name}`,
    enabled: opts.enabled ?? true,
    version: '1.0.0',
    description: `${name} installed`,
    sourceKind: opts.marketplace ? 'marketplace' : 'local',
  };
}

beforeEach(() => {
  mockedList.mockReset();
  mockedScan.mockReset();
});

describe('searchPlugins', () => {
  it('按名称命中市场插件并标注未安装', async () => {
    mockedList.mockResolvedValue([
      marketView('main', [
        { name: 'postman-runner', description: 'Run Postman collections', tags: ['api', 'testing'] },
        { name: 'figma-reader', description: 'Read Figma design files', tags: ['design'] },
      ]),
    ]);
    mockedScan.mockResolvedValue([]);

    const result = JSON.parse(await runTool({ query: 'postman' }));

    expect(result.query).toBe('postman');
    expect(result.total).toBe(1);
    expect(result.results[0].name).toBe('postman-runner');
    expect(result.results[0].installed).toBe(false);
    expect(result.results[0].marketplace).toBe('main');
  });

  it('描述与标签也参与匹配', async () => {
    mockedList.mockResolvedValue([
      marketView('main', [
        { name: 'db-inspector', description: 'Inspect database table schema', tags: ['sql'] },
        { name: 'web-fetcher', description: 'Fetch web pages', tags: ['http'] },
      ]),
    ]);
    mockedScan.mockResolvedValue([]);

    const result = JSON.parse(await runTool({ query: 'database' }));

    expect(result.total).toBe(1);
    expect(result.results[0].name).toBe('db-inspector');
  });

  it('已安装插件合并进结果且标注来源', async () => {
    mockedList.mockResolvedValue([
      marketView('main', [{ name: 'figma-reader', description: 'Read Figma files', tags: [] }]),
    ]);
    mockedScan.mockResolvedValue([installedRecord('figma-reader', { marketplace: 'main' })]);

    const result = JSON.parse(await runTool({ query: 'figma' }));

    expect(result.total).toBe(1);
    const hit = result.results[0];
    expect(hit.installed).toBe(true);
    expect(hit.enabled).toBe(true);
    expect(hit.scope).toBe('user');
  });

  it('已装但市场无清单的插件仍可被检索到', async () => {
    mockedList.mockResolvedValue([]);
    mockedScan.mockResolvedValue([installedRecord('local-tool', { marketplace: null })]);

    const result = JSON.parse(await runTool({ query: 'local' }));

    expect(result.total).toBe(1);
    expect(result.results[0].installed).toBe(true);
    expect(result.results[0].marketplace).toBeNull();
  });

  it('停用的已装插件在结果中如实标注 enabled=false', async () => {
    mockedList.mockResolvedValue([]);
    mockedScan.mockResolvedValue([installedRecord('paused-plugin', { enabled: false })]);

    const result = JSON.parse(await runTool({ query: 'paused' }));

    expect(result.results[0].enabled).toBe(false);
  });

  it('limit 截断结果数量', async () => {
    mockedList.mockResolvedValue([
      marketView('main', [
        { name: 'api-a', description: 'api tool a', tags: [] },
        { name: 'api-b', description: 'api tool b', tags: [] },
        { name: 'api-c', description: 'api tool c', tags: [] },
      ]),
    ]);
    mockedScan.mockResolvedValue([]);

    const result = JSON.parse(await runTool({ query: 'api', limit: 2 }));

    expect(result.total).toBe(3);
    expect(result.results).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });

  it('无命中时返回空结果且不抛错', async () => {
    mockedList.mockResolvedValue([marketView('main', [{ name: 'x', description: 'x', tags: [] }])]);
    mockedScan.mockResolvedValue([]);

    const result = JSON.parse(await runTool({ query: 'nonexistent-thing' }));

    expect(result.total).toBe(0);
    expect(result.results).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  it('市场读失败时降级继续检索已装插件', async () => {
    mockedList.mockRejectedValue(new Error('manifest unreadable'));
    mockedScan.mockResolvedValue([installedRecord('survivor', { marketplace: null })]);

    const result = JSON.parse(await runTool({ query: 'survivor' }));

    expect(result.total).toBe(1);
    expect(result.warnings).toContain('部分市场清单读取失败，仅返回已安装插件');
  });
});
