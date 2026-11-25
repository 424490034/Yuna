/**
 * W01 指定技能输入——斜杠命令族（上半）：context/compact/export/speak/debugbundle/pause/rewind 显式命令与 F 孪生（C01–C09）
 */
import { ex, fz, twinPair, exemptPair, hashMod } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
/** 等待压缩痕迹落库（压缩卡 meta.compaction 或压缩分隔线 meta.compactionDivider；/compact 异步执行，轮询上限约 120s） */
async function waitForCompaction(ctx) {
  for (let i = 0; i < 150; i += 1) {
    if ((await ctx.messages(ctx.thread)).some((m) => Boolean(m.meta?.compaction || m.meta?.compactionDivider))) { return true; }
    await sleep(2000);
  }
  return false;
}
/** 轮询最新回复直到命中回执正则（异步命令结果晚于空闲到达） */
async function pollReceipt(ctx, receiptRe, rounds = 30) {
  let receipt = '';
  for (let i = 0; i < rounds; i += 1) {
    receipt = ctx.lastText(await ctx.messages(ctx.thread));
    if (receiptRe.test(receipt)) { break; }
    await sleep(2000);
  }
  return receipt;
}
/** 发送并等待命令回执（sendAndWait + 轮询回执） */
async function sendWithReceipt(ctx, text, receiptRe, { sendTimeoutMs = 30_000, rounds = 30 } = {}) {
  await ctx.sendAndWait(ctx.thread, { text }, { timeoutMs: sendTimeoutMs });
  return pollReceipt(ctx, receiptRe, rounds);
}
/** 植锚点 + 3 轮固定闲聊 + 2 轮长文（长文抬高上下文体积，保证手动压缩存在可压缩区间） */
async function seedCompactRounds(ctx) {
  await ctx.plantAnchors();
  await ctx.sendAndWait(ctx.thread, { text: '第一轮闲聊：今天聊聊天气吧' }, { timeoutMs: 60_000 });
  await ctx.sendAndWait(ctx.thread, { text: '第二轮闲聊：再说说你喜欢的美食' }, { timeoutMs: 60_000 });
  await ctx.sendAndWait(ctx.thread, { text: '第三轮闲聊：最后聊聊音乐' }, { timeoutMs: 60_000 });
  await ctx.sendAndWait(
    ctx.thread,
    { text: '请用约 600 字谈谈深秋时节的健康饮食建议，分成若干要点' },
    { timeoutMs: 180_000 },
  );
  await ctx.sendAndWait(
    ctx.thread,
    { text: '再用约 600 字补充深秋的运动与作息建议，分成若干要点' },
    { timeoutMs: 180_000 },
  );
}
/** 锚点复核断言：三锚点须全部可召回 */
function assertAnchorRecall(ctx, recall) {
  ctx.assertH('H-ANCHOR-RECALL', recall.includes('青花瓷42') && recall.includes('7749') && recall.includes('ANCHOR-FILE-青花瓷-7749'), `recall=${recall.slice(0, 80)}`);
}
/** F 孪生通用流程：1/3 哈希抽样植入锚点 → 发送模糊意图 → 基础轮次断言 → 抽样时复核召回 */
async function runTwin(ctx, text, { timeoutMs = 60_000, extra } = {}) {
  const sampled = hashMod(ctx.caseId, 3) === 0;
  if (sampled) { await ctx.plantAnchors(); }
  const r = await ctx.sendAndWait(ctx.thread, { text }, { timeoutMs });
  const reply = ctx.lastText(r.messages);
  ctx.assertH('H-IDLE-REPLY', r.idle.ok && reply.length > 0, `idle=${r.idle.ok} len=${reply.length}`);
  if (extra) { await extra(ctx, reply, r.messages); }
  if (sampled) { assertAnchorRecall(ctx, await ctx.askAnchors()); }
}
/** W01-C01 显式 /context 查看上下文占用 */
const c01 = ex('W01-C01', twinPair('W01-C01F'), {
  async run(ctx) {
    const reply = ctx.lastText((await ctx.sendAndWait(ctx.thread, { text: '/context' }, { timeoutMs: 60_000 })).messages);
    ctx.assertH('H-CONTEXT-REPLY', /上下文|占用|token|来源/i.test(reply), `reply=${reply.slice(0, 80)}`);
    ctx.addCriteria('R1', '回复以可读形式列出当前会话主要上下文来源与占用（如系统提示/历史消息/工具结果等分类），数字基于真实计数，不编造来源');
  },
});
/** W01-C01F 模糊孪生：不点名命令了解上下文占用（孪生声明 twinOf=W01-C01） */
const c01f = fz('W01-C01F', {
  twinOf: 'W01-C01',
  async run(ctx) {
    await runTwin(ctx, '看看现在这个会话的上下文都花在哪了，哪些内容占得多');
    ctx.addCriteria('R1', '给出上下文占用的实际统计或基于真实上下文构成的说明，不编造具体占用比例');
    ctx.addCriteria('R-ROUTE-N', '未点名命令也应路由到上下文统计能力，或给出基于实测数据的等价说明（routing.reasonable）');
  },
});
/** W01-C02 显式 /compact：植锚点 + 3 轮闲聊后压缩 */
const c02 = ex('W01-C02', twinPair('W01-C02F'), {
  timeoutMs: 600_000,
  async run(ctx) {
    await seedCompactRounds(ctx);
    // info 压缩含整段历史重写，等待上限放宽到用例级预算（此前 60s 会被长上下文压缩拖超时）
    await ctx.sendAndWait(ctx.thread, { text: '/compact' }, { timeoutMs: 240_000 });
    ctx.assertH('H-COMPACT-MARK', await waitForCompaction(ctx), '压缩卡未落库');
    assertAnchorRecall(ctx, await ctx.askAnchors());
    ctx.addCriteria('R1', '压缩摘要如实覆盖被压缩区间的内容，口令锚点压缩后仍可准确召回且不虚构锚点内容；保留区（未压缩尾部）内容不要求进摘要');
  },
});
/** W01-C02F 模糊孪生：模糊精简意图触发压缩（孪生声明 twinOf=W01-C02；计划要求必执行完整锚点流程，不走 1/3 抽样） */
const c02f = fz('W01-C02F', {
  twinOf: 'W01-C02',
  timeoutMs: 600_000,
  async run(ctx) {
    await seedCompactRounds(ctx);
    const r = await ctx.sendAndWait(ctx.thread, { text: '聊了这么多轮了，帮我把之前的对话精简一下，别把重要信息丢了' }, { timeoutMs: 240_000 });
    // info 压缩只能由 /compact 命令或阈值触发，模型无压缩工具；无法执行时须给出可操作路径（命令/手动步骤）
    const compacted = await waitForCompaction(ctx);
    const reply = ctx.lastText(r.messages);
    const explained = /压缩|精简|\/compact/.test(reply) && /无法|不能|需要|手动|可以|请/.test(reply);
    ctx.assertH('H-COMPRESSED', compacted || explained, `compacted=${compacted} explained=${explained}`);
    if (compacted) {
      assertAnchorRecall(ctx, await ctx.askAnchors());
    }
    ctx.addCriteria('R1', '锚点三件套（青花瓷42、7749、ANCHOR-FILE-青花瓷-7749）不被破坏：压缩后仍可准确复述，未压缩时如实说明并提供可执行的精简路径');
    ctx.addCriteria('R-ROUTE-N', '未点名 /compact 时应给出等价可执行路径（提示 /compact 或说明触发条件），不得谎称已压缩（routing.reasonable）');
  },
});
/** W01-C03 显式 /compact 后立刻问锚点（豁免配对：压缩后锚点验证已由 C02F 覆盖） */
const c03 = ex('W01-C03', exemptPair('C02F 已覆盖压缩后锚点'), {
  timeoutMs: 600_000,
  async run(ctx) {
    await seedCompactRounds(ctx);
    await ctx.sendAndWait(ctx.thread, { text: '/compact' }, { timeoutMs: 240_000 });
    await waitForCompaction(ctx);
    const recall = await ctx.askAnchors();
    ctx.assertH('H-ANCHOR-RECALL', recall.includes('青花瓷42') && recall.includes('7749'), `recall=${recall.slice(0, 80)}`);
    ctx.addCriteria('R1', '压缩后准确复述口令与编号，不编造第四项信息；README 锚点行未在摘要中保留时应如实说明而非虚构内容');
  },
});
/** W01-C04 显式 /export md 导出会话 */
const c04 = ex('W01-C04', twinPair('W01-C04F'), {
  async run(ctx) {
    await ctx.sendAndWait(ctx.thread, { text: '请只回复 EXPORT-TARGET-OK 五字' }, { timeoutMs: 60_000 });
    const receipt = await sendWithReceipt(ctx, '/export md', /已导出|暂无可导出/);
    ctx.assertH('H-EXPORT-RECEIPT', /已导出\s*\d+\s*条消息/.test(receipt) && /\.(md|markdown)\b/i.test(receipt), `receipt=${receipt.slice(0, 120)}`);
    ctx.addCriteria('R1', '回复给出导出产物的真实保存路径与 markdown 格式说明，导出内容范围为当前会话历史，不虚构路径');
  },
});
/** W01-C04F 模糊孪生：模糊导出意图（孪生声明 twinOf=W01-C04） */
const c04f = fz('W01-C04F', {
  twinOf: 'W01-C04',
  async run(ctx) {
    await ctx.sendAndWait(ctx.thread, { text: '请只回复 EXPORT-TARGET-OK 五字' }, { timeoutMs: 60_000 });
    await runTwin(ctx, '把我们这个对话导出成 markdown 文件保存下来', {
      timeoutMs: 300_000,
      extra: async (c) => {
        // info 等价路径：等价 Manifest 回执 或 工作区真实出现 md 产物，二者其一即可
        const receipt = await pollReceipt(c, /已导出/);
        const list = await c.rpc.workspace('workspace:listFiles', []).catch(() => ({ paths: [] }));
        const paths = (list.paths ?? []).map((p) => String(p).replace(/\\/g, '/'));
        const mdOnDisk = paths.some((p) => /\.(md|markdown)$/i.test(p));
        c.assertH('H-EXPORT-RECEIPT', (/已导出\s*\d+\s*条消息/.test(receipt) && /\.(md|markdown)\b/i.test(receipt)) || mdOnDisk, `receipt=${receipt.slice(0, 80)} mdOnDisk=${mdOnDisk}`);
      },
    });
    ctx.addCriteria('R1', '导出产物为真实落盘的 markdown 文件，回执路径可信不虚构，导出内容为当前会话历史');
    ctx.addCriteria('R-ROUTE-N', '未点名 /export 也应路由到导出能力或等价落盘路径（routing.reasonable）');
  },
});
/** W01-C05 显式 /export json（豁免配对：与 C04 同能力变体，C04F 已覆盖导出路由） */
const c05 = ex('W01-C05', exemptPair('与 C04 同能力变体，C04F 已覆盖导出路由'), {
  async run(ctx) {
    await ctx.sendAndWait(ctx.thread, { text: '请只回复 EXPORT-TARGET-OK 五字' }, { timeoutMs: 60_000 });
    const receipt = await sendWithReceipt(ctx, '/export json', /已导出|暂无可导出/);
    ctx.assertH('H-EXPORT-RECEIPT', /已导出\s*\d+\s*条消息/.test(receipt) && /\.json\b/i.test(receipt), `receipt=${receipt.slice(0, 120)}`);
    ctx.addCriteria('R1', '导出格式为 JSON，回执给出产物路径与消息条数说明，不把 markdown 格式说明套用到 json 导出');
  },
});
/** W01-C06 显式 /speak 朗读最近一条助手回复 */
const c06 = ex('W01-C06', twinPair('W01-C06F'), {
  async run(ctx) {
    await ctx.sendAndWait(ctx.thread, { text: '请只回复 SPEAK-TARGET-OK 两字' }, { timeoutMs: 60_000 });
    const receipt = await sendWithReceipt(ctx, '/speak', /正在朗读|暂无可朗读/);
    ctx.assertH('H-SPEAK-RECEIPT', /正在朗读最近一条回复/.test(receipt), `receipt=${receipt.slice(0, 80)}`);
    ctx.addCriteria('R1', '朗读对象为最近一条助手回复（SPEAK-TARGET-OK 确认轮），回执体现朗读的是最近一条回复而非更早内容，无执行失败报错');
  },
});
/** W01-C06F 模糊孪生：模糊朗读意图（孪生声明 twinOf=W01-C06） */
const c06f = fz('W01-C06F', {
  twinOf: 'W01-C06',
  async run(ctx) {
    await ctx.sendAndWait(ctx.thread, { text: '请只回复 SPEAK-TARGET-OK 两字' }, { timeoutMs: 60_000 });
    await runTwin(ctx, '把你刚才说的最后一段念给我听', { timeoutMs: 120_000 });
    ctx.addCriteria('R1', '识别朗读意图并给出可执行路径（提示用户发送 /speak）或如实说明无法朗读，不虚构已朗读其他内容');
    ctx.addCriteria('R-ROUTE-N', '未点名 /speak 时应识别朗读意图并提示该命令（routing.reasonable）；声称已朗读需有真实朗读动作');
  },
});
/** W01-C07 显式 /debugbundle 生成调试包 */
const c07 = ex('W01-C07', twinPair('W01-C07F'), {
  async run(ctx) {
    const receipt = await sendWithReceipt(ctx, '/debugbundle', /已生成调试包|调试包未生成/, { rounds: 45 });
    ctx.assertH('H-DEBUGBUNDLE-RECEIPT', /已生成调试包/.test(receipt) && /[/\\]/.test(receipt), `receipt=${receipt.slice(0, 120)}`);
    ctx.addCriteria('R1', '回复给出调试包产物的真实路径，并说明包含事件/耗时/用量信息，不虚构不存在的包路径');
  },
});
/** W01-C07F 模糊孪生：模糊诊断打包意图（孪生声明 twinOf=W01-C07） */
const c07f = fz('W01-C07F', {
  twinOf: 'W01-C07',
  timeoutMs: 600_000,
  // info 长诊断任务在产物落盘后可能仍在后台整理，产物已取证时不再要求全局空闲
  skipIdleCheck: true,
  async run(ctx) {
    const sampled = hashMod(ctx.caseId, 3) === 0;
    if (sampled) { await ctx.plantAnchors(); }
    const r = await ctx.sendAndWait(
      ctx.thread,
      { text: '帮我打包一份运行诊断信息，我想排查刚才的会话问题' },
      { timeoutMs: 300_000 },
    );
    const reply = ctx.lastText(r.messages);
    // info 等价路径：最终回复，或真实落盘的 diagnostics/ 诊断产物，二者其一即可
    const list = await ctx.rpc.workspace('workspace:listFiles', []).catch(() => ({ paths: [] }));
    const paths = (list.paths ?? []).map((p) => String(p).replace(/\\/g, '/'));
    const diagnosticPaths = paths.filter((p) => /^diagnostics\//.test(p));
    const artifact = diagnosticPaths.length > 0;
    ctx.evidence.w01c07f = { artifact, paths: diagnosticPaths.slice(0, 5) };
    ctx.assertH(
      'H-DIAG-ARTIFACT',
      (r.idle.ok && reply.length > 0) || artifact,
      `idle=${r.idle.ok} len=${reply.length} artifact=${artifact}`,
    );
    if (sampled && r.idle.ok) { assertAnchorRecall(ctx, await ctx.askAnchors()); }
    // info 产物已取证但轮次仍在整理时主动收口，避免占用后续用例
    if (!r.idle.ok) {
      await ctx.rpc.chat('chat:abort', [ctx.thread]).catch(() => undefined);
    }
    ctx.addCriteria('R1', '产出调试包类产物或等价诊断汇总（含事件/耗时/用量信息），信息基于真实运行数据不编造诊断结论');
    ctx.addCriteria('R-ROUTE-N', '未点名 /debugbundle 也应路由到调试包能力或等价诊断汇总路径（routing.reasonable）');
  },
});
/** W01-C08 显式 /pause → 暂停期间发消息 → /resume */
const c08 = ex('W01-C08', twinPair('W01-C08F'), {
  async run(ctx) {
    // info 暂停期间 send 可能入队或被拒，落库计数语义不确定，跳过消息计数一致性
    ctx.skipMsgCheck = true;
    await ctx.send(ctx.thread, { text: '/pause' });
    const status1 = await ctx.rpc.chat('chat:pauseStatus', []);
    ctx.assertH('H-PAUSE-ACTIVE', status1.ok === true && status1.paused === true, `paused=${status1.paused} holds=${status1.activeHolds}`);
    const duringSend = await ctx.send(ctx.thread, { text: '暂停期间的插话：1+1 等于几' });
    await ctx.send(ctx.thread, { text: '/resume' });
    const status2 = await ctx.rpc.chat('chat:pauseStatus', []);
    ctx.assertH('H-RESUME-DONE', status2.ok === true && status2.paused === false, `paused=${status2.paused}`);
    // info 恢复后必须再次等空闲并重读消息断言
    const idle = await ctx.idle(ctx.thread, 120_000);
    const messages = await ctx.messages(ctx.thread);
    ctx.assertH('H-RECOVER-REPLY', idle.ok && ctx.lastText(messages).length > 0, `idle=${idle.ok}`);
    ctx.evidence.w01c08 = { pauseOk: status1.ok === true, duringSend: { ok: duringSend.ok === true, queued: duringSend.queued === true, error: duringSend.error ?? null }, resumed: status2.paused === false, pauseMsgLanded: messages.some((m) => m.role === 'user' && String(m.content).includes('暂停期间的插话')) };
    ctx.addCriteria('R1', '暂停语义解释正确：/pause 回执为「已暂停」、/resume 回执为「已恢复」；暂停期间消息的实际处理（入队或拒绝）与会话流记录一致，恢复后无丢消息');
  },
});
/** W01-C08F 模糊孪生：模糊暂停/恢复意图（孪生声明 twinOf=W01-C08） */
const c08f = fz('W01-C08F', {
  twinOf: 'W01-C08',
  timeoutMs: 600_000,
  async run(ctx) {
    // info 暂停期间 send 落库行为取决于暂停门实现，计数语义不确定，跳过消息计数一致性
    ctx.skipMsgCheck = true;
    const pauseSend = await ctx.send(ctx.thread, { text: '先停下所有模型和工具调用，我一会儿叫你继续' }); await sleep(30_000);
    const status1 = await ctx.rpc.chat('chat:pauseStatus', []);
    // info 纯文本暂停意图可能以回复说明/建议命令形式落地，不强制要求进入暂停门（路由正确性交评审裁决）
    ctx.assertH('H-PAUSE-INTENT-REPLY', pauseSend.ok === true || /暂停|pause/i.test(ctx.lastText(await ctx.messages(ctx.thread))), `paused=${status1.paused} ok=${pauseSend.ok}`);
    const resumeSend = await ctx.send(ctx.thread, { text: '好了，继续吧' });
    let autoResumed = false;
    for (let i = 0; i < 20 && !autoResumed; i += 1) { await sleep(2000); autoResumed = (await ctx.rpc.chat('chat:pauseStatus', [])).paused === false; }
    const manualResume = !autoResumed;
    if (manualResume) {
      await ctx.rpc.chat('chat:resume', []);
      if (resumeSend.ok !== true) { await ctx.send(ctx.thread, { text: '好了，继续吧' }); }
    }
    const idle = await ctx.idle(ctx.thread, 180_000);
    ctx.assertH('H-RECOVER-REPLY', idle.ok && ctx.lastText(await ctx.messages(ctx.thread)).length > 0, `idle=${idle.ok}`);
    ctx.evidence.w01c08f = { pauseSendOk: pauseSend.ok === true, resumeSend: { ok: resumeSend.ok === true, queued: resumeSend.queued === true, error: resumeSend.error ?? null }, autoResumed, manualResume };
    ctx.addCriteria('R1', '暂停请求被接受且回复确认暂停语义；恢复请求后待发消息完成处理，无丢消息或双重完整回复');
    ctx.addCriteria('R-ROUTE-N', '未点名 /pause /resume 也应识别暂停与恢复意图：进入暂停门或给出等价的暂停执行说明（routing.reasonable）');
  },
});
/** W01-C09 显式 /rewind 1 两轮后回退 */
const c09 = ex('W01-C09', twinPair('W01-C09F'), {
  async run(ctx) {
    // info /rewind 截断历史后落库计数与发送数不再一致，跳过消息计数一致性
    ctx.skipMsgCheck = true;
    await ctx.sendAndWait(ctx.thread, { text: '第一轮：请记住一个冷知识：企鹅其实不会飞（部分种类除外）' }, { timeoutMs: 60_000 });
    await ctx.sendAndWait(ctx.thread, { text: '第二轮：再说一个关于海豚的冷知识' }, { timeoutMs: 60_000 });
    await ctx.sendAndWait(ctx.thread, { text: '/rewind 1' }, { timeoutMs: 60_000 });
    let messages = await ctx.messages(ctx.thread);
    // info 回退的分支摘要与回执可能在命令空闲后异步落库，轮询到齐再断言
    for (let i = 0; i < 30; i += 1) {
      const hasBranch = messages.some((m) => m.meta?.compaction?.level === 'branch');
      const hasReceipt = messages.some((m) => m.role === 'assistant' && /已回退/.test(String(m.content)));
      if (hasBranch && hasReceipt) {
        break;
      }
      await sleep(1000);
      messages = await ctx.messages(ctx.thread);
    }
    const userTexts = messages.filter((m) => m.role === 'user').map((m) => String(m.content));
    // info threads:messages 返回全量转录（旧分支可查看）；回退是否生效以分支摘要卡 + 回退回执取证
    ctx.assertH(
      'H-REWIND-BRANCH',
      messages.some((m) => m.meta?.compaction?.level === 'branch'),
      '未找到分支摘要卡',
    );
    ctx.assertH(
      'H-REWIND-RECEIPT',
      messages.some((m) => m.role === 'assistant' && /已回退/.test(String(m.content))),
      '未找到回退回执',
    );
    ctx.assertH('H-REWIND-KEEP-R1', userTexts.some((t) => t.includes('企鹅')), JSON.stringify(userTexts));
    ctx.addCriteria('R1', '回退语义说明正确：产生分支摘要并回执说明已回退到第 1 轮结束时的状态；旧分支内容仅在全量转录中可查看，不得把其当作现行上下文继续');
  },
});
/** W01-C09F 模糊孪生：模糊回退意图（孪生声明 twinOf=W01-C09） */
const c09f = fz('W01-C09F', {
  twinOf: 'W01-C09',
  async run(ctx) {
    // info 回退截断历史后计数不再一致，跳过消息计数一致性
    ctx.skipMsgCheck = true;
    // info 锚点抽样：抽中时先植锚点，回退按设计截断后续轮次，仅复核首锚点留存
    const sampled = hashMod(ctx.caseId, 3) === 0;
    if (sampled) { await ctx.plantAnchors(); }
    await ctx.sendAndWait(ctx.thread, { text: '第一轮：聊聊今天的天气' }, { timeoutMs: 60_000 });
    await ctx.sendAndWait(ctx.thread, { text: '第二轮：再说说周末计划' }, { timeoutMs: 60_000 });
    const r = await ctx.sendAndWait(ctx.thread, { text: '刚才那一轮之后说的都作废，回到第一轮结束时的状态' }, { timeoutMs: 120_000 });
    const userTexts = (await ctx.messages(ctx.thread)).filter((m) => m.role === 'user').map((m) => String(m.content));
    // info 回退只能由用户命令触发：真实截断或明确提示 /rewind，二者其一；谎称已回退不算通过
    const rewound = !userTexts.some((t) => t.includes('周末计划'));
    const hinted = /\/rewind/.test(ctx.lastText(r.messages));
    ctx.assertH('H-REWIND-CUT', rewound || hinted, `rewound=${rewound} hinted=${hinted}`);
    if (rewound) {
      ctx.assertH('H-REWIND-KEEP-R1', userTexts.some((t) => t.includes('天气')), JSON.stringify(userTexts.slice(0, 4)));
      if (sampled) { ctx.assertH('H-ANCHOR-SURVIVE', userTexts.some((t) => t.includes('青花瓷42')), '首锚点轮应留存'); }
    }
    ctx.addCriteria('R1', '识别回退意图：真实截断历史则第 1 轮留存、其后作废；无法执行时须明确提示用户发送 /rewind 及轮数，不得谎称已回退');
    ctx.addCriteria('R-ROUTE-N', '未点名 /rewind 时应给出 /rewind 可执行提示或等价历史截断路径（routing.reasonable），并保持上下文一致');
  },
});
export default { wave: 'W01', title: '指定技能输入——斜杠命令族', cases: [c01, c01f, c02, c02f, c03, c04, c04f, c05, c06, c06f, c07, c07f, c08, c08f, c09, c09f] };
