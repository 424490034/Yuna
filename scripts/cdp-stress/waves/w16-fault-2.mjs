/**
 * W16 错误注入与降级（后半）：首包黑洞的等待指示与预警门、失败后 CDP 重试
 */
import net from 'node:net';
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { isRunning } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { dualClick, waitForJs, injectBaseURL, waitFailedAssistant, RETRY_VERIFY } from './w16-fault.mjs';

/** W16-C04 显式：首块迟迟不来时的等待指示与首包预警门 */
const c04 = ex('W16-C04', exemptPair('故障注入场景驱动无自然模糊对照形态'), {
  timeoutMs: 540_000,
  async run(ctx) {
    // 黑洞端点挂起连接清单（收尾销毁）
    const held = [];
    // 黑洞端点：接受连接但永不回包（真实慢端点，非 mock）
    const silent = net.createServer((socket) => held.push(socket));
    // 监听随机本地端口
    const port = await new Promise((resolve) => silent.listen(0, '127.0.0.1', () => resolve(silent.address().port)));
    try {
      // 注入黑洞端点并在窗口内观察等待 UI 与预警门
      const gateSeen = await injectBaseURL(ctx, `http://127.0.0.1:${port}/v1`, async () => {
        // 注入窗口内发起长任务
        const sendResp = await ctx.send(ctx.thread, { text: '写一篇六百字的长文介绍背压机制' });
        ctx.assertH('H-W16-C04-SEND', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
        // 等待指示：发送按钮进入停止态（可随时终止）
        const waiting = await waitForJs(ctx, `document.querySelector('.ref-send-btn.is-stop')`, 15000);
        ctx.assertH('H-W16-C04-WAIT-UI', waiting, `stopBtn=${waiting}`);
        // 首包预警门轮询（默认 120s 预警阈值，留足余量）
        const gateId = await waitForGate(ctx, 170_000);
        // 门出现时核对等待弹窗标题并立即终止本轮
        if (gateId) {
          // 预警弹窗标题核对结果
          const domOk = await waitForJs(ctx, `document.querySelector('#ref-first-chunk-gate-title')`, 8000);
          ctx.assertH('H-W16-C04-GATE-DOM', domOk, `gateDom=${domOk}`);
          await ctx.rpc.chat('agent:firstChunkGateRespond', [{ gateId, action: 'stop' }]);
        }
        // 仍在跑则中止，避免黑洞端点挂满首包硬超时
        if (await isRunning(ctx.rpc, ctx.thread)) {
          await ctx.rpc.chat('chat:abort', [ctx.thread]);
        }
        await ctx.idle(ctx.thread, 60_000);
        return Boolean(gateId);
      });
      // 预警门断言：env 关闭预警 / 门出现 / 轮次提前收敛（未挂死）三者居一
      const warnDisabled = (process.env.YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS ?? '').trim() === '0';
      // 收尾时的运行态
      const stillRunning = await isRunning(ctx.rpc, ctx.thread);
      ctx.assertH('H-W16-C04-NO-HANG', warnDisabled || gateSeen || !stillRunning, `gate=${gateSeen} running=${stillRunning} warnDisabled=${warnDisabled}`);
      ctx.addCriteria('R1', '等待期间有清晰的等待/停止指示，无假死；出现首包预警门时门文案可理解且可继续或终止');
      return {};
    } finally {
      // 关闭黑洞端点与全部挂起连接
      held.forEach((s) => s.destroy());
      silent.close();
    }
  },
});

/** 等待首包预警门出现在待处理交互里（超时返回 null） */
async function waitForGate(ctx, timeoutMs) {
  // 轮询截止时间
  const deadline = Date.now() + timeoutMs;
  // 未出现则继续轮询
  while (Date.now() < deadline) {
    // 待处理交互清单
    const resp = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
    // 首包预警门条目
    const item = (resp?.items ?? []).find((i) => i.kind === 'first_chunk_gate');
    if (item) {
      return item.id ?? item.gateId ?? item.request?.gateId ?? 'unknown';
    }
    await sleep(2000);
  }
  return null;
}

/** W16-C05 模糊：失败后通过重试按钮发起新一轮回复 */
const c05 = fz('W16-C05', {
  timeoutMs: 360_000,
  async run(ctx) {
    // 注入坏端点制造失败轮（回调返回即恢复，保证重试可成功）
    await injectBaseURL(ctx, 'http://127.0.0.1:1/v1', async () => {
      await ctx.sendAndWait(ctx.thread, { text: '最近有点累，说点让我放松的内容' }, { timeoutMs: 120_000 });
      // 失败态探测结果
      const broken = await waitFailedAssistant(ctx, ctx.thread, 90_000);
      ctx.assertH('H-W16-C05-FAIL-BEFORE', broken.failed !== null, `failed=${Boolean(broken.failed)}`);
    });
    // 重试按钮出现（失败轮专属入口）
    const btnReady = await waitForJs(ctx, `document.querySelector('.ref-msg-retry-btn')`, 20000);
    ctx.assertH('H-W16-C05-BTN', btnReady, `retryBtn=${btnReady}`);
    // 双路点击重试（CDP）
    const clickPath = await dualClick(ctx, '.ref-msg-retry-btn', RETRY_VERIFY);
    ctx.evidence.w16c05 = { clickPath };
    // 等待新一轮回复完成
    const after = await ctx.idle(ctx.thread, 150_000);
    // 重试后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    // 助手消息集合
    const assistants = msgs.filter((m) => m.role === 'assistant');
    // 末条回复文本
    const lastReply = ctx.lastText(msgs);
    ctx.assertH('H-W16-C05-RETRY-ROUND', after.ok && assistants.length >= 1 && lastReply.length > 0, `assistants=${assistants.length}`);
    ctx.addCriteria('R1', '重试产生了新一轮回复，且内容与原意图一致（放松向内容，未答非所问）');
    ctx.addCriteria('R2', '重试未重复堆积失败轮，会话结构清晰');
    return {};
  },
});

/** 波次导出（后 2 用例，与 w16-fault.mjs 同 wave 聚合为 5） */
export default {
  wave: 'W16',
  title: '错误注入与降级（网络/模型故障）',
  cases: [c04, c05],
};
