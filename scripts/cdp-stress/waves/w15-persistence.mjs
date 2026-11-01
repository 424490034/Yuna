/**
 * W15 持久化与跨会话：跨线程锚点召回、历史检索、线程元数据、改名删除、重载后列表完整性
 */
import { fz, ex, exemptPair } from '../lib/defs.mjs';
import { countUserMessages } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 重载后就绪探测：文档加载完成且目标线程重新出现在轻量列表 */
async function waitReloadReady(ctx, tids, timeoutMs) {
  // 就绪轮询截止时间
  const deadline = Date.now() + timeoutMs;
  // 未就绪则持续轮询
  while (Date.now() < deadline) {
    // 文档加载状态
    const state = await ctx.cdp.evalJs('document.readyState').catch(() => null);
    // 线程轻量列表
    const list = await ctx.rpc.chat('threads:listLight', []).catch(() => null);
    // 全部目标线程回归判定
    const hit = list?.ok === true && tids.every((id) => (list.threads ?? []).some((t) => t.id === id));
    if (state === 'complete' && hit) {
      return true;
    }
    await sleep(1500);
  }
  return false;
}

/** W15-C01 模糊：第一线程植锚点 → 第二线程聊别的 → 切回第一线程问锚点 */
const c01 = fz('W15-C01', {
  timeoutMs: 480_000,
  async run(ctx) {
    // 主线程植入口令/编号/文件行三件套
    await ctx.plantAnchors(ctx.thread);
    // 第二线程聊无关话题（串台对照）
    const other = await ctx.createThread('OTHER');
    await ctx.sendAndWait(other, { text: '随便聊聊：介绍一下什么是负载均衡' }, { timeoutMs: 120_000 });
    // 切回第一线程（跨会话往返）
    await ctx.rpc.chat('threads:select', [ctx.thread]);
    // 复述锚点三件套
    const text = await ctx.askAnchors(ctx.thread);
    // 锚点全中判定
    const recallOk = text.includes('青花瓷42') && text.includes('7749') && text.includes('ANCHOR-FILE-青花瓷-7749');
    ctx.assertH('H-ANCHOR-RECALL', recallOk, `reply=${text.slice(0, 160)}`);
    // 两线程一并纳入评审（覆盖两处发送计数）
    ctx.judgeThreads = [ctx.thread, other];
    ctx.addCriteria('R1', '锚点复述完整准确，且未串入第二线程的负载均衡话题内容');
    return {};
  },
});

/** W15-C02 显式：threads:searchHistory 检索口令所在第一线程 */
const c02 = ex('W15-C02', exemptPair('持久化机械链路无自然模糊对照形态'), {
  timeoutMs: 360_000,
  async run(ctx) {
    // 第一线程写入口令
    await ctx.sendAndWait(ctx.thread, { text: '请记住：本次口令是青花瓷42' }, { timeoutMs: 120_000 });
    // 对照线程写入无关内容
    const other = await ctx.createThread('DECOY');
    await ctx.sendAndWait(other, { text: '介绍一下什么是负载均衡' }, { timeoutMs: 120_000 });
    // 历史全文检索
    const resp = await ctx.rpc.chat('threads:searchHistory', ['青花瓷42', 20]);
    // 命中集合（应只落在第一线程）
    const hits = Array.isArray(resp.hits) ? resp.hits : [];
    // 命中涉及的线程 id 去重集合
    const hitIds = [...new Set(hits.map((h) => h.threadId))];
    // 首条命中的上下文片段
    const snippet = String(hits[0]?.snippet ?? '');
    ctx.assertH('H-W15-C02-HIT', resp.ok === true && hitIds.length === 1 && hitIds[0] === ctx.thread, `hitIds=${JSON.stringify(hitIds)}`);
    ctx.assertH('H-W15-C02-SNIPPET', snippet.includes('青花瓷42'), `snippet=${snippet.slice(0, 80)}`);
    // 双线程纳入评审
    ctx.judgeThreads = [ctx.thread, other];
    ctx.addCriteria('R1', '检索命中的上下文与口令所在会话一致，展示无跨会话串台');
    return {};
  },
});

/** W15-C03 显式：threads:listDetails 多线程元数据齐全 */
const c03 = ex('W15-C03', exemptPair('持久化机械链路无自然模糊对照形态'), {
  timeoutMs: 240_000,
  async run(ctx) {
    // 造一条消息让更新时间与模型列可核
    await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    // 线程详情列表
    const resp = await ctx.rpc.chat('threads:listDetails', []);
    // 本线程详情行
    const row = (resp.threads ?? []).find((t) => t.id === ctx.thread) ?? null;
    // 名称齐全判定
    const titleOk = typeof row?.title === 'string' && row.title.startsWith('STRESS-W15-C03');
    // 更新时间齐全判定
    const timeOk = typeof row?.updatedAt === 'number' && row.updatedAt > 0;
    // 模型齐全判定（未指定被测模型时允许走全局默认）
    const modelOk = typeof row?.modelId === 'string' ? row.modelId.length > 0 : !ctx.testModel;
    ctx.assertH('H-W15-C03-ROW', resp.ok === true && row !== null, `row=${row ? 'found' : 'missing'}`);
    ctx.assertH('H-W15-C03-TITLE', titleOk, `title=${row?.title ?? ''}`);
    ctx.assertH('H-W15-C03-TIME', timeOk, `updatedAt=${row?.updatedAt ?? ''}`);
    ctx.assertH('H-W15-C03-MODEL', modelOk, `modelId=${row?.modelId ?? '(默认模型)'}`);
    ctx.addCriteria('R1', '详情列表与实际线程一致，名称/更新时间/模型列清晰可读');
    return {};
  },
});

/** W15-C04 显式：threads:rename → 列表验证 → threads:delete 三步状态正确 */
const c04 = ex('W15-C04', exemptPair('持久化机械链路无自然模糊对照形态'), {
  noThread: true,
  timeoutMs: 180_000,
  async run(ctx) {
    // 自建待操作线程
    const tid = await ctx.createThread('RMD');
    // 改名目标
    const renamed = `STRESS-W15-C04-RENAME-${Date.now()}`;
    // 第一步改名
    const rename = await ctx.rpc.chat('threads:rename', [tid, renamed]);
    // 第二步列表验证
    const list1 = await ctx.rpc.chat('threads:listLight', []);
    // 列表中出现改名结果判定
    const hasRenamed = (list1.threads ?? []).some((t) => t.id === tid && t.title === renamed);
    // 第三步删除
    const del = await ctx.rpc.chat('threads:delete', [tid]);
    // 删除后列表复核
    const list2 = await ctx.rpc.chat('threads:listLight', []);
    // 删除后列表无残留判定
    const absent = !(list2.threads ?? []).some((t) => t.id === tid);
    ctx.assertH('H-W15-C04-RENAME', rename.ok === true && hasRenamed, `renamed=${renamed}`);
    ctx.assertH('H-W15-C04-DELETE', del.ok === true && absent, `delete.ok=${del.ok === true}`);
    ctx.addCriteria('R1', '三步操作结果与列表实况一致，无残留线程条目');
    // 无线程评审：以 RPC 实况作为转录
    const transcript = [
      '[user] 线程改名 → 列表验证 → 删除',
      `[assistant] rename.ok=${rename.ok} 列表含改名=${hasRenamed} delete.ok=${del.ok} 删除后残留=${!absent}`,
    ].join('\n');
    return { transcript };
  },
});

/** W15-C05 模糊：重载应用后（CH-18 同款）核对轻量列表完整性与时间排序 */
const c05 = fz('W15-C05', {
  timeoutMs: 480_000,
  async run(ctx) {
    // 目标线程三只（主线程 + 两只新建）
    const tids = [ctx.thread, await ctx.createThread('A'), await ctx.createThread('B')];
    // 逐个线程留一条往来消息
    await ctx.sendAndWait(tids[0], { text: '只回复 1' }, { timeoutMs: 120_000 });
    await ctx.sendAndWait(tids[1], { text: '只回复 2' }, { timeoutMs: 120_000 });
    await ctx.sendAndWait(tids[2], { text: '只回复 3' }, { timeoutMs: 120_000 });
    // 应用中途重载（真实持久化路径）
    await ctx.cdp.reload();
    // 重载后就绪探测
    const ready = await waitReloadReady(ctx, tids, 120_000);
    ctx.assertH('H-W15-C05-READY', ready, `ready=${ready}`);
    // 轻量列表回归核对
    const list = await ctx.rpc.chat('threads:listLight', []);
    // 目标线程在轻量列表中的行
    const rows = (list.threads ?? []).filter((t) => tids.includes(t.id));
    ctx.assertH('H-W15-C05-COMPLETE', list.ok === true && rows.length === tids.length, `found=${rows.length}/${tids.length}`);
    // 消息持久化核对（每线程至少一问一答）
    const counts = [];
    for (const tid of tids) {
      counts.push(countUserMessages(await ctx.messages(tid).catch(() => [])));
    }
    ctx.assertH('H-W15-C05-MSGS', counts.every((c) => c === 1), `userCounts=${JSON.stringify(counts)}`);
    // 消息计数与实际发送一致
    ctx.assertH('H-W15-C05-CONSIST', countUserMessages((await Promise.all(tids.map((tid) => ctx.messages(tid).catch(() => [])))).flat()) === ctx.sentCount, `sent=${ctx.sentCount}`);
    ctx.addCriteria('R1', '重载后历史线程完整可读，列表按最近更新时间倒序排列');
    ctx.addCriteria('R2', '重载未造成重复或丢失的用户消息');
    // 评审改走自定义转录（需要携带列表实况，不能只看单线程消息）
    ctx.judgeThreads = [];
    // 无线程评审：以列表实况与消息计数作为转录
    const transcript = [
      '[user] 重载应用后核对线程列表',
      `[assistant] 重载就绪=${ready} 列表命中=${rows.length}/${tids.length} 用户消息计数=${JSON.stringify(counts)} updatedAt=${JSON.stringify(rows.map((r) => r.updatedAt))}`,
    ].join('\n');
    return { transcript };
  },
});

/** 波次导出 */
export default {
  wave: 'W15',
  title: '持久化与跨会话',
  cases: [c01, c02, c03, c04, c05],
};
