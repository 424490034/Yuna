/**
 * @jest-environment node
 */
/**
 * cordisApiCatalog 与覆盖度统计单元测试：权威目录完整性与缺口计算。
 */
import {
  DSH_EVENTS,
  DSH_SERVICE_KEYS,
  type CordisEventDispatchMode,
} from '../cordisApiCatalog';
import {
  listExplicitlyMissingServices,
  listServiceCatalog,
  resetServiceCatalog,
  setProvidedServiceKeys,
  summarizeApiCoverage,
} from '../cordisServiceCatalog';

afterEach(() => {
  resetServiceCatalog();
});

describe('cordisApiCatalog', () => {
  it('服务键全集与 DSH api-catalog 口径一致（140 个且无重复）', () => {
    expect(DSH_SERVICE_KEYS).toHaveLength(140);
    expect(new Set(DSH_SERVICE_KEYS).size).toBe(140);
  });

  it('事件键全集与 DSH api-catalog 口径一致（113 个且无重复）', () => {
    expect(DSH_EVENTS).toHaveLength(113);
    expect(new Set(DSH_EVENTS.map((event) => event.name)).size).toBe(113);
  });

  it('事件派发模式取值合法', () => {
    const allowed: CordisEventDispatchMode[] = ['emit', 'parallel', 'serial', 'bail', 'waterfall'];
    for (const event of DSH_EVENTS) {
      expect(allowed).toContain(event.mode);
    }
  });

  it('关键高频事件在目录中（工具三瀑布与提问/审批）', () => {
    const names = new Set(DSH_EVENTS.map((event) => event.name));
    for (const key of [
      'tools/pre-execute',
      'tools/execute',
      'tools/post-execute',
      'approval/request',
      'user-questions/request',
      'working-directory/access',
      'system-prompt/assemble',
      'fs/write-intent',
    ]) {
      expect(names.has(key)).toBe(true);
    }
  });

  it('新版服务分隔符、辅助模型与请求结束事件进入目录，旧事件已移除', () => {
    expect(DSH_SERVICE_KEYS).toContain('connection:authentication');
    expect(DSH_SERVICE_KEYS).toContain('auxiliaryModel');
    expect(DSH_SERVICE_KEYS).not.toContain('connection.authentication');
    expect(DSH_SERVICE_KEYS).not.toContain('workflowEngine');
    const requestFinish = DSH_EVENTS.find((event) => event.name === 'agent/request-finish');
    expect(requestFinish?.mode).toBe('waterfall');
    expect(DSH_EVENTS.some((event) => event.name === 'agent/request-error')).toBe(false);
  });
});

describe('服务目录全量分级', () => {
  it('DSH 权威服务键全部已在目录中分级（无遗漏）', () => {
    const catalogKeys = new Set(listServiceCatalog().map((entry) => entry.key));
    const ungraded = DSH_SERVICE_KEYS.filter((key) => !catalogKeys.has(key));
    expect(ungraded).toEqual([]);
  });

  it('L3 目录项全部未提供，L1 目录项构成宿主声明能力集', () => {
    const catalog = listServiceCatalog();
    const l3 = catalog.filter((entry) => entry.level === 'L3').map((entry) => entry.key);
    const l1 = catalog.filter((entry) => entry.level === 'L1').map((entry) => entry.key);
    expect(l3.length).toBeGreaterThan(0);
    expect(l1.length).toBeGreaterThan(0);
    // info 声明能力集（用于安装期判定）应覆盖本仓实际挂载的核心服务
    for (const key of ['tools', 'fs', 'shell', 'subagents', 'workingDirectory']) {
      expect(l1).toContain(key);
    }
  });
});

describe('summarizeApiCoverage', () => {
  it('未登记任何服务时覆盖率为 0 且缺口为全集', () => {
    const summary = summarizeApiCoverage(DSH_SERVICE_KEYS, DSH_EVENTS.length);
    expect(summary.serviceTotal).toBe(140);
    expect(summary.serviceProvided).toBe(0);
    expect(summary.serviceCoverage).toBe(0);
    expect(summary.eventTotal).toBe(113);
  });

  it('已提供但目录未分级时列入 serviceUncatalogued', () => {
    // info 目录已覆盖 DSH 全集，未分级场景用目录外的自定义键验证（本仓扩展挂载）
    const keys = [...DSH_SERVICE_KEYS, 'customRuntimeKey'];
    setProvidedServiceKeys(['tools', 'customRuntimeKey']);
    const summary = summarizeApiCoverage(keys, DSH_EVENTS.length);
    expect(summary.serviceProvided).toBe(2);
    expect(summary.serviceUncatalogued).toEqual(['customRuntimeKey']);
    expect(summary.serviceCoverage).toBeCloseTo(2 / keys.length);
  });

  it('本仓扩展键（不在权威目录）列入 serviceExtra', () => {
    setProvidedServiceKeys(['tools']);
    const summary = summarizeApiCoverage(DSH_SERVICE_KEYS, DSH_EVENTS.length);
    // info loader 为 cordis 原生服务名，不在 DSH 的 140 键目录内
    expect(summary.serviceExtra).toContain('loader');
  });
});

describe('listExplicitlyMissingServices', () => {
  it('返回分级 L3 且未提供的服务键', () => {
    const missing = listExplicitlyMissingServices(DSH_SERVICE_KEYS);
    expect(missing).toEqual(expect.arrayContaining(['terminals', 'sandboxPolicy']));
  });

  it('服务已提供时不再列入缺失', () => {
    setProvidedServiceKeys(['sandboxPolicy']);
    const missing = listExplicitlyMissingServices(DSH_SERVICE_KEYS);
    expect(missing).not.toContain('sandboxPolicy');
    expect(missing).toContain('terminals');
  });
});
