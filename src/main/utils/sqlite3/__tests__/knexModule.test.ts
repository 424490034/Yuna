/**
 * knex 模块装载测试
 *
 * 覆盖：连接池 afterCreate 等配置在模块加载期不触发原生连接，未连接状态可查询。
 */

import { KnexDatabase } from '../knex';

describe('KnexDatabase 模块装载', () => {
  it('未调用 connect 时处于未连接状态', () => {
    expect(KnexDatabase.isConnected()).toBe(false);
  });
});
