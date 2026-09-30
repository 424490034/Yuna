/**
 * channelRestoreCore.test — 渠道启动期恢复决策测试
 *
 * 覆盖：SQLite 覆盖 store 快照 / 停用项不启动 / 未注册类型跳过 /
 * agentId 列优先 / 脏数据剔除 / 空输入降级
 */
import { planChannelRestore } from '../channelRestoreCore';

/** 已注册适配器工厂的类型集合 */
const SUPPORTED = new Set(['telegram', 'feishu', 'qq', 'wechat', 'slack', 'discord']);

/** 构造一条 SQLite 行 */
function dbRow(
  channelType: string,
  accountId: string,
  isActive: boolean,
  extra: Record<string, unknown> = {},
  agentId?: string | null,
) {
  return {
    type: channelType,
    isActive,
    config: { channelType, accountId, ...extra },
    agentId,
  };
}

describe('planChannelRestore', () => {
  it('SQLite 单条启用配置可启动', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [dbRow('qq', 'bot-1', true, { app_id: 'a', client_secret: 's' })],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart).toHaveLength(1);
    expect(plan.toStart[0]).toMatchObject({
      channelType: 'qq',
      accountId: 'bot-1',
      app_id: 'a',
      client_secret: 's',
      enabled: true,
    });
    expect(plan.configs).toHaveLength(1);
  });

  it('微信配置可启动（扫码凭据完整）', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [
        dbRow('wechat', 'bot-wx', true, {
          bot_token: 'tok',
          base_url: 'https://ilinkai.weixin.qq.com',
        }),
      ],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart).toHaveLength(1);
    expect(plan.toStart[0]).toMatchObject({ bot_token: 'tok', enabled: true });
  });

  it('停用项进缓存但不启动', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [dbRow('qq', 'bot-1', false)],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart).toHaveLength(0);
    expect(plan.configs).toHaveLength(1);
  });

  it('同 accountId 以 SQLite 覆盖 store 快照', () => {
    const plan = planChannelRestore({
      stored: {
        qq: [{ channelType: 'qq', accountId: 'bot-1', app_id: 'OLD', enabled: true }],
      },
      dbRows: [dbRow('qq', 'bot-1', true, { app_id: 'NEW' })],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart).toHaveLength(1);
    expect(plan.toStart[0]).toMatchObject({ app_id: 'NEW' });
    expect(plan.overridden).toBe(1);
  });

  it('store 快照独有项也参与恢复', () => {
    const plan = planChannelRestore({
      stored: {
        telegram: [{ channelType: 'telegram', accountId: 'bot-tg', enabled: true }],
      },
      dbRows: [dbRow('qq', 'bot-1', true)],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart).toHaveLength(2);
  });

  it('未注册适配器工厂的类型跳过启动且计数', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [
        dbRow('dingtalk', 'bot-d', true),
        dbRow('qq', 'bot-1', true),
      ],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart).toHaveLength(1);
    expect(plan.unsupportedSkipped).toBe(1);
    // info 不支持的类型不进缓存（避免面板读到无法运行的配置）
    expect(plan.configs).toHaveLength(1);
  });

  it('SQLite agentId 列优先于配置内 agentId', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [dbRow('qq', 'bot-1', true, { agentId: 'from-config' }, 'from-column')],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart[0].agentId).toBe('from-column');
  });

  it('agentId 为 null 时回落到配置内值', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [dbRow('qq', 'bot-1', true, { agentId: 'from-config' }, null)],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart[0].agentId).toBe('from-config');
  });

  it('无任何 agentId 时不写入该键', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [dbRow('qq', 'bot-1', true, {}, null)],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart[0]).not.toHaveProperty('agentId');
  });

  it('config 非对象或缺 accountId 的脏数据被剔除', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [
        { type: 'qq', isActive: true, config: null },
        { type: 'qq', isActive: true, config: 'not-object' },
        { type: 'qq', isActive: true, config: [] },
        // info 缺 accountId 无法定位适配器实例，必须剔除
        { type: 'qq', isActive: true, config: { channelType: 'qq' } },
      ],
      supportedTypes: SUPPORTED,
    });
    expect(plan.configs).toHaveLength(0);
    expect(plan.toStart).toHaveLength(0);
  });

  it('config 缺 channelType 时回落到行上的 type', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [{ type: 'qq', isActive: true, config: { accountId: 'bot-1' } }],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart[0]).toMatchObject({ channelType: 'qq', accountId: 'bot-1' });
  });

  it('空输入返回空计划（不抛错）', () => {
    const plan = planChannelRestore({
      stored: null,
      dbRows: [],
      supportedTypes: SUPPORTED,
    });
    expect(plan).toEqual({
      configs: [],
      toStart: [],
      unsupportedSkipped: 0,
      overridden: 0,
    });
  });

  it('store 快照为非数组时跳过该类型', () => {
    const plan = planChannelRestore({
      stored: { qq: 'not-array', feishu: [{ channelType: 'feishu', accountId: 'b', enabled: true }] },
      dbRows: [],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart).toHaveLength(1);
    expect(plan.toStart[0].channelType).toBe('feishu');
  });

  it('store 快照内无法归一的脏项被剔除', () => {
    const plan = planChannelRestore({
      stored: { qq: [null, 'not-object', { channelType: 'qq' }] },
      dbRows: [],
      supportedTypes: SUPPORTED,
    });
    expect(plan.configs).toHaveLength(0);
  });

  it('store 快照项缺 channelType 时按所属类型归一', () => {
    const plan = planChannelRestore({
      stored: { qq: [{ accountId: 'bot-1', enabled: true }] },
      dbRows: [],
      supportedTypes: SUPPORTED,
    });
    expect(plan.toStart[0]).toMatchObject({ channelType: 'qq', accountId: 'bot-1' });
  });
});
