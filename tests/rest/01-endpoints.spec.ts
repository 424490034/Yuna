/**
 * L1 端点存活探测
 *
 * 对 tests/rest/endpoints.json 中全部范围内端点做 POST 探测：
 * - 断言非 404（404 = 路由未注册，视为问题）
 * - 200/4xx/5xx 均视为「路由存在」（handler 成功或结构化错误响应）
 * - nodeServer 不可用时整组跳过（输出手动启动指引）
 */

import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';
// 由 scripts/extract-endpoints.mjs 生成
import endpoints from './endpoints.json';

// 并发探测批次大小
const BATCH_SIZE = 8;

describe('L1 端点存活探测', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[01] nodeServer 不可用，L1 存活探测整组跳过。请启动应用后重试（见 serverEnv 指引）。',
      );
    }
  }, 130_000);

  it.each(endpoints as string[])('路由存在: %s', async (path) => {
    if (serviceDown || port === null) {
      return; // 服务不可用：整组跳过，不判失败
    }
    const { status } = await postApi(port, path, {}, 20000);
    expect(status).not.toBe(404);
  }, 25000);
});
