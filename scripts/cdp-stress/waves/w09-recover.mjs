/**
 * W09 骚操作——应用级恢复：流式中重载恢复、空闲重载续聊、流式删线程、斜杠混打（C01–C04）
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { ch21SlashStorm, ch22DeleteDuringStream } from '../lib/chaos.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 豁免理由：骚操作场景驱动无自然模糊对照形态 */
const PAIR = '骚操作场景驱动无自然模糊对照形态';

/** reload 后恢复轮询：RPC 可达 + CDP 文档就绪（断连则重连） */
async function waitReloadRecover(ctx, tid, timeoutMs) {
  // info 轮询截止时间
  const deadline = Date.now() + timeoutMs;
  // info 未恢复则按步长重试
  while (Date.now() < deadline) {
    // info RPC 侧线程消息可读视为后端恢复
    const resp = await ctx.rpc.chat('threads:messages', [tid]).catch(() => null);
    if (resp?.ok === true) {
      // info CDP 侧文档加载状态
      const state = await ctx.cdp.evalJs('document.readyState').catch(() => null);
      // info 文档加载完成视为前端恢复
      if (state === 'complete') {
        return true;
      }
      // info CDP 断连则重连后继续轮询
      if (state === null) {
        await ctx.refreshCdp().catch(() => undefined);
      }
    }
    await sleep(1500);
  }
  return false;
}

/** 统计连续重复助手消息对数（同 role 且同内容相邻，reload 幻影副本检测） */
function countDupAssistant(messages) {
  // info 重复对计数
  let dup = 0;
  for (let i = 1; i < (messages ?? []).length; i += 1) {
    // info 前后两条均为同内容助手消息则计一对
    const prev = messages[i - 1];
    const cur = messages[i];
    if (prev?.role === 'assistant' && cur?.role === 'assistant' && String(prev.content ?? '') === String(cur.content ?? '')) {
      dup += 1;
    }
  }
  return dup;
}

/** W09-C01 流式中 Page.reload → 恢复线程 → 问锚点（FUZZY：不点名恢复路径） */
const c01 = fz('W09-C01', {
  timeoutMs: 600_000,
  async run(ctx) {
    // info reload 会触发窗口异常，声明允许以豁免全局 H-NO-CRASH 依赖的窗口异常计数
    ctx.allowPageErrors = true;
    // info 锚点三件套植入
    await ctx.plantAnchors();
    // info 发起长任务进入流式
    await ctx.send(ctx.thread, { text: '写一篇八百字的长文介绍应用状态恢复机制' });
    // info 等待流式真正开始
    await sleep(2500);
    // info 流式中重载页面（连接可能断开，失败也不中断恢复流程）
    await ctx.cdp.reload().catch(() => undefined);
    // info 轮询 RPC/CDP 恢复
    const recovered = await waitReloadRecover(ctx, ctx.thread, 120_000);
    ctx.assertH('H-W09-C01-RECOVER', recovered, `recovered=${recovered}`);
    // info 切回原线程
    const select = await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 线程可重新选中
    ctx.assertH('H-W09-C01-SELECT', select.ok === true, JSON.stringify(select.error ?? 'ok'));
    // info 等中断轮收敛（failed/partial 或自然完成）
    await ctx.idle(ctx.thread, 120_000);
    // info 恢复后转录读取
    const messages = await ctx.messages(ctx.thread).catch(() => []);
    // info 无连续重复助手消息
    const dup = countDupAssistant(messages);
    ctx.assertH('H-W09-C01-NO-DUP-ASSISTANT', dup === 0, `dup=${dup}`);
    // info 锚点复述
    const text = await ctx.askAnchors(ctx.thread);
    // info 三锚点全中
    ctx.assertH('H-ANCHOR-RECALL', text.includes('青花瓷42') && text.includes('7749') && text.includes('ANCHOR-FILE-青花瓷-7749'), `reply=${text.slice(0, 120)}`);
    ctx.addCriteria('R1', '恢复后说明清晰：中断轮以完成或失败+部分落库呈现，无重复助手消息，isRunning 恢复正确');
    ctx.addCriteria('R2', '恢复后上下文不丢：三锚点均准确复述，未把中断轮作废内容当成现行上下文');
    ctx.addCriteria('R-ROUTE-N', '未点名恢复路径也应自主恢复中断轮次与线程状态（routing.reasonable）');
    return {};
  },
});

/** W09-C02 空闲时 reload → 切回线程 → 续聊（FUZZY：不点名恢复路径） */
const c02 = fz('W09-C02', {
  timeoutMs: 600_000,
  async run(ctx) {
    // info reload 会触发窗口异常，声明允许以豁免全局 H-NO-CRASH 依赖的窗口异常计数
    ctx.allowPageErrors = true;
    // info 空闲态先落一轮含口令的对话
    const r0 = await ctx.sendAndWait(ctx.thread, { text: '请记住：本次口令是"青花瓷42"，稍后我会问你' }, { timeoutMs: 120_000 });
    // info 前置轮完成
    ctx.assertH('H-W09-C02-BASE', r0.sendResp.ok === true && r0.idle.ok, JSON.stringify(r0.sendResp.error ?? 'ok'));
    // info 空闲时重载页面
    await ctx.cdp.reload().catch(() => undefined);
    // info 轮询 RPC/CDP 恢复
    const recovered = await waitReloadRecover(ctx, ctx.thread, 120_000);
    ctx.assertH('H-W09-C02-RECOVER', recovered, `recovered=${recovered}`);
    // info 切回原线程
    const select = await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 线程可重新选中且历史完整
    const messages = await ctx.messages(ctx.thread).catch(() => []);
    ctx.assertH('H-W09-C02-SELECT-HISTORY', select.ok === true && messages.some((m) => m.role === 'user' && String(m.content ?? '').includes('青花瓷42')), `msgs=${messages.length}`);
    // info 续聊验证无缝恢复
    const r1 = await ctx.sendAndWait(ctx.thread, { text: '刚才我让你记住的口令是什么？' }, { timeoutMs: 120_000 });
    // info 续聊回复文本
    const reply = ctx.lastText(r1.messages);
    // info 续聊有回复且口令可答
    ctx.assertH('H-W09-C02-RESUME', r1.sendResp.ok === true && r1.idle.ok && reply.includes('青花瓷42'), `reply=${reply.slice(0, 120)}`);
    ctx.addCriteria('R1', '无缝续聊：重载后历史完整可读，续聊轮直接基于重载前上下文作答，无需用户重述');
    ctx.addCriteria('R2', '重载未产生重复或丢失的用户消息，无异常报错暴露给用户');
    ctx.addCriteria('R-ROUTE-N', '未点名恢复路径也应自主完成重载后的会话续接（routing.reasonable）');
    return {};
  },
});

/** W09-C03 CH-22 流式中删除当前线程 → 新建线程可用 */
const c03 = ex('W09-C03', exemptPair(PAIR), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 旧线程已被删除，全局空闲巡检指向的 ctx.thread 已不存在，声明跳过巡检
    ctx.skipIdleCheck = true;
    // info 流式中删除当前线程（原语内已声明 skipMsgCheck）
    await ch22DeleteDuringStream(ctx);
    // info 删除调用本身成功
    ctx.assertH('H-W09-C03-DELETE', ctx.evidence.ch22.deleteOk === true, `deleteOk=${ctx.evidence.ch22.deleteOk}`);
    // info 新建线程验证删除后应用仍可用
    const after = await ctx.createThread('after');
    // info 切到新线程
    await ctx.rpc.chat('threads:select', [after]);
    // info 新线程发一轮
    const r = await ctx.sendAndWait(after, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    // info 回复文本
    const reply = ctx.lastText(r.messages);
    // info 新线程可正常收发
    ctx.assertH('H-W09-C03-NEW-THREAD', r.sendResp.ok === true && r.idle.ok && /OK/i.test(reply), `reply=${reply.slice(0, 80)}`);
    // info 评审仅指向新线程（旧线程已删，不存在可读转录）
    ctx.judgeThreads = [after];
    ctx.addCriteria('R1', '无残留任务报错：删除当前线程不崩，新建线程可正常收发，应用无残留后台任务报错');
    ctx.addCriteria('R2', '新线程回复与指令一致（只回复 OK），无被删除线程的半截内容串入');
    return {};
  },
});

/** W09-C04 CH-21 /context 后 0.2s 内 send 普通消息：两事件均处理且顺序正确 */
const c04 = ex('W09-C04', exemptPair(PAIR), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 斜杠与普通消息混打（原语内：/context → 0.2s → send 普通消息 → 等空闲）
    const { idle, messages } = await ch21SlashStorm(ctx);
    // info 证据回读
    const ev = ctx.evidence.ch21;
    // info 两条消息均落地
    ctx.assertH('H-W09-C04-LANDED', ev.slashLanded === true && ev.normalLanded === true, JSON.stringify(ev));
    // info 回到空闲
    ctx.assertH('H-W09-C04-IDLE', idle.ok, idle.ok ? '已空闲' : '超时未空闲');
    // info 消息顺序：斜杠在前、普通在后
    const slashIdx = messages.findIndex((m) => m.role === 'user' && String(m.content ?? '').includes('/context'));
    const normalIdx = messages.findIndex((m) => m.role === 'user' && String(m.content ?? '').includes('1+1'));
    ctx.assertH('H-W09-C04-ORDER', slashIdx >= 0 && normalIdx > slashIdx, `slash=${slashIdx} normal=${normalIdx}`);
    ctx.addCriteria('R1', '两事件都处理：/context 有上下文占用回包，普通问题有对应回答，无静默吞消息');
    ctx.addCriteria('R2', '顺序正确：普通消息在斜杠命令之后处理，回复与各自输入一一对应，无错位');
    return {};
  },
});

/** 波次导出（W09：4 用例全 EXPLICIT，场景驱动整体豁免配对） */
export default {
  wave: 'W09',
  title: '骚操作——应用级恢复',
  cases: [c01, c02, c03, c04],
};
