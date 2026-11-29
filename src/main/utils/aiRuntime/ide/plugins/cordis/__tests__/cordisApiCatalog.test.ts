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
  resetServiceCatalog,
  setProvidedServiceKeys,
  summarizeApiCoverage,
} from '../cordisServiceCatalog';

afterEach(() => {
  resetServiceCatalog();
});

describe('cordisApiCatalog', () => {
  it('服务键全集与 DSH api-catalog 口径一致（120 个且无重复）', () => {
    expect(DSH_SERVICE_KEYS).toHaveLength(120);
    expect(new Set(DSH_SERVICE_KEYS).size).toBe(120);
  });

  it('事件键全集与 DSH api-catalog 口径一致（100 个且无重复）', () => {
    expect(DSH_EVENTS).toHaveLength(100);
    expect(new Set(DSH_EVENTS.map((event) => event.name)).size).toBe(100);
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
});

describe('summarizeApiCoverage', () => {
  it('未登记任何服务时覆盖率为 0 且缺口为全集', () => {
    const summary = summarizeApiCoverage(DSH_SERVICE_KEYS, DSH_EVENTS.length);
    expect(summary.serviceTotal).toBe(120);
    expect(summary.serviceProvided).toBe(0);
    expect(summary.serviceCoverage).toBe(0);
    expect(summary.eventTotal).toBe(100);
  });

  it('已提供但目录未分级时列入 serviceUncatalogued', () => {
    setProvidedServiceKeys(['tools', 'agentTeams']);
    const summary = summarizeApiCoverage(DSH_SERVICE_KEYS, DSH_EVENTS.length);
    expect(summary.serviceProvided).toBe(2);
    expect(summary.serviceUncatalogued).toEqual(['agentTeams']);
    expect(summary.serviceCoverage).toBeCloseTo(2 / 120);
  });

  it('本仓扩展键（不在权威目录）列入 serviceExtra', () => {
    setProvidedServiceKeys(['tools']);
    const summary = summarizeApiCoverage(DSH_SERVICE_KEYS, DSH_EVENTS.length);
    // info loader 为 cordis 原生服务名，不在 DSH 的 120 键目录内
    expect(summary.serviceExtra).toContain('loader');
  });
});

describe('listExplicitlyMissingServices', () => {
  it('返回分级 L3 且未提供的服务键', () => {
    const missing = listExplicitlyMissingServices(DSH_SERVICE_KEYS);
    expect(missing).toEqual(expect.arrayContaining(['subagents', 'compaction', 'credentials']));
  });

  it('服务已提供时不再列入缺失', () => {
    setProvidedServiceKeys(['subagents']);
    const missing = listExplicitlyMissingServices(DSH_SERVICE_KEYS);
    expect(missing).not.toContain('subagents');
    expect(missing).toContain('compaction');
  });
});
