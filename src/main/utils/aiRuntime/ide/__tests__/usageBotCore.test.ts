import {
  computeLineDelta,
  countUnifiedDiffLines,
  applyAgentLineDelta,
  localDateKey,
} from '../chat/usageStatsCore';
import {
  validateBotIntegrationConfig,
  testBotIntegrationConnection,
} from '../chat/botConnectivityCore';

describe('usageStatsCore 用量统计', () => {
  it('computeLineDelta 按行多重集合差统计', () => {
    const before = ['a', 'b', 'c', 'b'].join('\n');
    const after = ['a', 'x', 'c', 'y', 'z'].join('\n');
    // info before 独有：b×2 计 del=2；after 独有：x/y/z 计 add=3
    expect(computeLineDelta(before, after)).toEqual({ add: 3, del: 2 });
  });

  it('computeLineDelta 新建文件全为 add', () => {
    expect(computeLineDelta('', 'l1\nl2')).toEqual({ add: 2, del: 0 });
  });

  it('countUnifiedDiffLines 忽略 diff 头', () => {
    const chunk = [
      '--- a/f.ts',
      '+++ b/f.ts',
      '@@ -1,2 +1,2 @@',
      '-old',
      '+new',
      '+new2',
    ].join('\n');
    expect(countUnifiedDiffLines(chunk)).toEqual({ add: 2, del: 1 });
  });

  it('localDateKey 产出 YYYY-MM-DD 本地日期', () => {
    expect(localDateKey(new Date(2026, 8, 6, 10, 30).getTime())).toBe('2026-09-06');
  });

  it('applyAgentLineDelta 按日累加且不改入参', () => {
    const at = new Date(2026, 8, 6).getTime();
    const initial = applyAgentLineDelta({}, at, { add: 5, del: 1 });
    expect(initial).toEqual({ '2026-09-06': { add: 5, del: 1 } });
    const merged = applyAgentLineDelta(initial, at, { add: 2, del: 0 });
    expect(merged['2026-09-06']).toEqual({ add: 7, del: 1 });
    expect(initial['2026-09-06']).toEqual({ add: 5, del: 1 });
    // info 零变更不产生新键
    expect(applyAgentLineDelta({}, at, { add: 0, del: 0 })).toEqual({});
  });
});

describe('botConnectivityCore Bot 连通性', () => {
  /** fetch stub 响应工厂（jest node 环境无 Response 全局，用最小形状对象） */
  const jsonResp = (body: unknown, status = 200): unknown => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  /** fetch stub 类型伪装（Core 仅消费 ok/status/json/signal 字段） */
  const asFetch = (fn: unknown): typeof fetch => fn as typeof fetch;

  it('配置预检：名称为空与凭据缺失分别拦截', () => {
    expect(validateBotIntegrationConfig({ name: '', platform: 'feishu' })).toEqual({
      ok: false,
      message: 'bot 名称不能为空',
    });
    expect(
      validateBotIntegrationConfig({ name: 'bot', platform: 'feishu', feishu: { appId: 'a' } }),
    ).toEqual({ ok: false, message: '飞书 appId/appSecret 未配置' });
    // info feishu 平台缺凭据时预检即拦截（连测都无法发起）
    expect(
      validateBotIntegrationConfig({ name: 'bot', platform: 'feishu' }),
    ).toEqual({ ok: false, message: '飞书 appId/appSecret 未配置' });
    // info 非 feishu 平台预检通过（返回 null 交给分派）
    expect(validateBotIntegrationConfig({ name: 'bot', platform: 'telegram' })).toBeNull();
  });

  it('飞书凭据验证：code=0 连通成功', async () => {
    const fetchImpl = asFetch(async () => jsonResp({ code: 0, msg: 'ok' }));
    const result = await testBotIntegrationConnection(
      { name: 'bot', platform: 'feishu', feishu: { appId: 'a', appSecret: 's' } },
      fetchImpl,
    );
    expect(result).toEqual({ ok: true, message: '飞书已连接，应用凭据有效。' });
  });

  it('飞书凭据验证：非 0 code 返回官方错误', async () => {
    const fetchImpl = asFetch(async () => jsonResp({ code: 10003, msg: 'invalid app_id' }));
    const result = await testBotIntegrationConnection(
      { name: 'bot', platform: 'feishu', feishu: { appId: 'bad', appSecret: 's' } },
      fetchImpl,
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain('invalid app_id');
  });

  it('HTTP 非 2xx 返回响应异常', async () => {
    const fetchImpl = asFetch(async () => jsonResp({}, 502));
    const result = await testBotIntegrationConnection(
      { name: 'bot', platform: 'feishu', feishu: { appId: 'a', appSecret: 's' } },
      fetchImpl,
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain('502');
  });

  it('网络异常返回失败而非抛出', async () => {
    const fetchImpl = asFetch(async () => {
      throw new Error('network down');
    });
    const result = await testBotIntegrationConnection(
      { name: 'bot', platform: 'feishu', feishu: { appId: 'a', appSecret: 's' } },
      fetchImpl,
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain('network down');
  });

  it('未支持平台诚实告知', async () => {
    const result = await testBotIntegrationConnection(
      { name: 'bot', platform: 'telegram' },
      asFetch(async () => jsonResp({})),
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain('telegram');
  });
});
