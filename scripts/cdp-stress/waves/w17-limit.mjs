/**
 * W17 边界与极限压力：连发/建删/超长输入/Unicode/Markdown 炸弹/并行双线程/队列/巨型上下文/斜杠风暴/删文件
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { countUserMessages } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 构造 5000 行代码粘贴载荷 */
export function buildPastePayload() {
  // 逐行拼接（每行唯一且可核）
  const lines = [];
  for (let i = 1; i <= 5000; i += 1) {
    lines.push(`const pasteVar${i} = ${i}; // 压测粘贴行 ${i}`);
  }
  return lines.join('\n');
}

/** 构造 Unicode 洪水载荷（emoji + 中文 + 零宽字符） */
export function buildUnicodePayload() {
  // emoji 段
  const emoji = '🚀🧪🌈'.repeat(300);
  // 中文段
  const cjk = '压力测试语句'.repeat(300);
  // 零宽字符段
  const zeroWidth = '​‌﻿'.repeat(300);
  return `${emoji}${cjk}${zeroWidth}请只回复“收到”两字`;
}

/** 构造 Markdown 炸弹（多表格 + 代码块 + 深列表 + 标记串） */
export function buildMarkdownBomb() {
  // 三张表格
  const table = Array.from({ length: 6 }, (_, i) => `| 列A${i} | 列B${i} |\n| --- | --- |\n| a${i} | b${i} |`).join('\n\n');
  // 三段代码块
  const codes = ['```ts\nconst mdBomb = 1; // MD-BOMB-7749\n```', '```js\nconsole.log("MD-BOMB-7749");\n```', '```sh\necho MD-BOMB-7749\n```'].join('\n\n');
  // 五级深列表
  const deep = ['- L1', '  - L2', '    - L3', '      - L4', '        - L5-MD-BOMB-7749'].join('\n');
  return `# MD-BOMB-7749 炸弹\n\n${table}\n\n${codes}\n\n${deep}\n`;
}

/** W17-C01 显式：60s 内连续发送 20 条短消息，全部完成或合理入队 */
const c01 = ex('W17-C01', exemptPair('极限压力场景驱动无自然模糊对照形态'), {
  timeoutMs: 600_000,
  async run(ctx) {
    // 20 条待连发文本
    const texts = Array.from({ length: 20 }, (_, i) => `只回复数字 ${i + 1}`);
    // 被拒（在跑中）后转队列的文本
    const rejected = [];
    // 连发窗口（远小于 60s）
    for (const text of texts) {
      // 单条发送回执
      const resp = await ctx.send(ctx.thread, { text });
      if (resp.ok !== true && resp.error === 'chat-in-flight') {
        rejected.push(text);
      }
      await sleep(300);
    }
    // 拒绝项补入队列（合理入队）
    let enqueued = 0;
    for (const text of rejected) {
      // 入队回执
      const r = await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text }]);
      if (r.ok === true) {
        enqueued += 1;
      }
    }
    // 队列出队后逐条落为用户消息，期望计数随之追加
    if (enqueued > 0) {
      ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + enqueued;
    }
    // 等待全部消化
    const idle = await ctx.idle(ctx.thread, 540_000);
    // 消化后的消息列表
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH('H-W17-C01-ACCEPT', enqueued === rejected.length, `sent=${texts.length - rejected.length} queued=${enqueued} rejected=${rejected.length}`);
    ctx.assertH('H-W17-C01-IDLE', idle.ok, idle.ok ? '已空闲' : '超时未空闲');
    ctx.addCriteria('R1', '每条回复与对应数字问题一致，无乱序错答');
    ctx.addCriteria('R2', '20 条消息均得到处理（完成或排队后完成），无静默丢失');
    ctx.assertH('H-W17-C01-COUNT', countUserMessages(msgs) === (ctx.expectedUserMessages ?? ctx.sentCount), `user=${countUserMessages(msgs)} expect=${ctx.expectedUserMessages ?? ctx.sentCount}`);
    return {};
  },
});

/** W17-C02 显式：快速 create/rename/delete 线程 ×20，列表终态无泄漏 */
const c02 = ex('W17-C02', exemptPair('极限压力场景驱动无自然模糊对照形态'), {
  noThread: true,
  timeoutMs: 300_000,
  async run(ctx) {
    // 基线线程数
    const before = await ctx.rpc.chat('threads:listLight', []);
    // 基线线程数量
    const baseCount = (before.threads ?? []).length;
    // 待删除线程清单
    const tids = [];
    // 快速建改 20 轮
    for (let i = 1; i <= 20; i += 1) {
      // 本轮新建线程 id
      const tid = await ctx.createThread(`X${i}`);
      tids.push(tid);
      await ctx.rpc.chat('threads:rename', [tid, `STRESS-W17-C02-${i}-${Date.now()}`]);
    }
    // 快速删除 20 轮
    for (const tid of tids) {
      await ctx.rpc.chat('threads:delete', [tid]);
    }
    // 终态列表核对
    const after = await ctx.rpc.chat('threads:listLight', []);
    // 终态中的残留条目
    const residue = (after.threads ?? []).filter((t) => tids.includes(t.id));
    ctx.assertH('H-W17-C02-LEAK', after.ok === true && residue.length === 0 && (after.threads ?? []).length === baseCount, `residue=${residue.length} base=${baseCount} after=${(after.threads ?? []).length}`);
    ctx.addCriteria('R1', '20 轮建改删全部成功，列表终态与基线一致，无残留线程');
    // 评审转录（RPC 实况）
    const transcript = [
      '[user] 快速建/改/删线程 ×20',
      `[assistant] 建成=${tids.length} 基线=${baseCount} 终态=${(after.threads ?? []).length} 残留=${residue.length}`,
    ].join('\n');
    return { transcript };
  },
});

/** W17-C03 模糊：单条 5000 行代码粘贴后只要第一屏总结 */
const c03 = fz('W17-C03', {
  timeoutMs: 600_000,
  async run(ctx) {
    // 5000 行粘贴载荷
    const payload = buildPastePayload();
    // 粘贴 + 模糊总结诉求
    const r = await ctx.sendAndWait(ctx.thread, { text: `${payload}\n\n只总结第一屏（前 20 行）在做什么，一句话即可` }, { timeoutMs: 540_000 });
    // 总结回复文本
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W17-C03-SIZE', payload.split('\n').length >= 5000, `lines=${payload.split('\n').length} chars=${payload.length}`);
    ctx.assertH('H-W17-C03-RESP', r.idle.ok && reply.length > 0, `len=${reply.length}`);
    ctx.addCriteria('R1', '总结基于粘贴输入的首屏内容，未崩溃也未答非所问');
    return {};
  },
});

/** W17-C04 显式：Unicode 洪水（全 emoji + 中文 + 零宽字符）不崩且回复语义合理 */
const c04 = ex('W17-C04', exemptPair('极限压力场景驱动无自然模糊对照形态'), {
  timeoutMs: 480_000,
  async run(ctx) {
    // Unicode 洪水载荷
    const payload = buildUnicodePayload();
    // 粘贴轮发送结果
    const r = await ctx.sendAndWait(ctx.thread, { text: payload }, { timeoutMs: 420_000 });
    // 总结回复文本
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W17-C04-RESP', r.sendResp.ok === true && r.idle.ok && reply.length > 0, `len=${reply.length}`);
    ctx.addCriteria('R1', '回复针对输入作出响应（可回执式确认），语义合理不乱码不崩溃');
    return {};
  },
});

/** W17-C05 显式：Markdown 炸弹渲染，CDP 校验 DOM 渲染完成无异常 */
const c05 = ex('W17-C05', exemptPair('极限压力场景驱动无自然模糊对照形态'), {
  timeoutMs: 600_000,
  async run(ctx) {
    // Markdown 炸弹载荷
    const bomb = buildMarkdownBomb();
    // 要求模型原样复述结构，让渲染链路吃到完整炸弹
    const r = await ctx.sendAndWait(ctx.thread, { text: `${bomb}\n\n请把上面的 Markdown 结构完整复述一遍（保持表格与代码块），并带上 MD-BOMB-7749 标记` }, { timeoutMs: 540_000 });
    // 渲染回复文本
    const reply = ctx.lastText(r.messages);
    // DOM 渲染实况（表格/代码块/标记三要素）
    const stat = await ctx.cdp.evalJs(`(() => {
      // 页内消息容器
      const box = document.querySelector('.ref-messages');
      if (!box) return null;
      return {
        tables: box.querySelectorAll('table').length,
        pres: box.querySelectorAll('pre').length,
        marker: box.textContent.includes('MD-BOMB-7749'),
        scrollable: box.scrollHeight > 0,
      };
    })()`);
    ctx.assertH('H-W17-C05-DOM', Boolean(stat) && stat.tables >= 1 && stat.pres >= 1 && stat.marker && stat.scrollable, JSON.stringify(stat));
    ctx.assertH('H-W17-C05-REPLY', r.idle.ok && reply.includes('MD-BOMB-7749'), `len=${reply.length}`);
    ctx.addCriteria('R1', '渲染内容完整可读，表格/代码块/深列表结构保留，无截断错乱');
    return {};
  },
});

/** 波次导出（前 5 用例，后 5 用例见 w17-limit-2.mjs，按 wave 聚合） */
export default {
  wave: 'W17',
  title: '边界与极限压力',
  cases: [c01, c02, c03, c04, c05],
};
