// 13 步升级冒烟：步骤 1 启动（就绪、工作区、线程）
import { waitForApp, waitForRoot } from '../lib/cdp.mjs';
import { safeJson, sleep } from '../lib/util.mjs';

/** 步骤定义 */
export const startupStep = {
  id: 1,
  name: '启动',
  async run(ctx) {
    // 等待 preload 桥接与 React 根节点
    await waitForApp(ctx.runtime.cdp, 120_000);
    await waitForRoot(ctx.runtime.cdp, 60_000);
    // 打开隔离夹具工作区
    const opened = await ctx.rpc.workspace('workspace:openPath', [ctx.fixture.root]);
    if (opened?.ok !== true) {
      throw new Error(`打开夹具工作区失败: ${safeJson(opened)}`);
    }
    await sleep(1_500);
    // 切换工作区可能重建渲染层，重连 CDP
    ctx.runtime.cdp = await ctx.reconnectCdp();
    await waitForApp(ctx.runtime.cdp, 60_000);
    await waitForRoot(ctx.runtime.cdp, 60_000);
    // 新建线程
    const created = await ctx.rpc.chat('threads:create', [ctx.fixture.root]);
    if (created?.ok !== true || typeof created.id !== 'string') {
      throw new Error(`threads:create 未返回 id: ${safeJson(created)}`);
    }
    ctx.threadId = created.id;
    await ctx.rpc.chat('threads:rename', [ctx.threadId, `SMOKE13-${Date.now()}`]).catch(() => undefined);
    await ctx.rpc.chat('threads:setModelId', [ctx.threadId, ctx.modelId]).catch(() => undefined);
    // 选中线程，确保聊天面板挂载
    await ctx.rpc.chat('threads:select', [ctx.threadId]).catch(() => undefined);
    return {
      summary: `就绪 cdp=${ctx.ports.cdp} serve=${ctx.servePort} thread=${ctx.threadId}`,
      details: [`workspace=${ctx.fixture.root}`],
    };
  },
};
