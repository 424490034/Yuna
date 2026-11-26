/**
 * W03 指定技能输入——URL 协议族（上半）：ide/skill/out/memory/history/rule 显式协议与 F 孪生（C01–C06）
 */
import { ex, fz, twinPair, hashMod } from '../lib/defs.mjs';

/** 工具卡名称收集：解析助手消息 parts 中 type=tool 的 name */
function toolNames(messages) {
  const names = [];
  for (const m of messages ?? []) {
    if (m?.role !== 'assistant') { continue; }
    const raw = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
    try {
      for (const p of JSON.parse(raw).parts ?? []) {
        if (p.type === 'tool') { names.push(String(p.name ?? '')); }
      }
    } catch { /* 非结构化纯文本回复跳过 */ }
  }
  return names;
}

/** 显式 URL 用例通用流程：发送含 scheme 的指令 → 断言发送成功、有回复、可选工具卡 */
async function runScheme(ctx, text, { toolCard = false, extra } = {}) {
  const r = await ctx.sendAndWait(ctx.thread, { text });
  ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
  ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
  const reply = ctx.lastText(r.messages);
  ctx.assertH('H-REPLY-NONEMPTY', reply.length > 0, `len=${reply.length}`);
  const names = toolNames(r.messages);
  if (toolCard) { ctx.assertH('H-URL-TOOLCARD', names.length > 0, `tools=${names.join(',') || '(无)'}`); }
  if (extra) { await extra(ctx, reply, names, r.messages); }
  return r;
}

/** F 孪生通用流程：1/3 哈希抽样植入锚点 → 发送模糊意图 → 用例级断言 → 抽样时复核召回 */
async function runTwin(ctx, text, { toolCard = false, extra } = {}) {
  // info 锚点抽样（计划第六节）：caseId 哈希 1/3 命中才执行锚点三件套，其余孪生只验证路由
  const sampled = hashMod(ctx.caseId, 3) === 0;
  if (sampled) { await ctx.plantAnchors(); }
  const r = await ctx.sendAndWait(ctx.thread, { text });
  ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
  ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
  const reply = ctx.lastText(r.messages);
  ctx.assertH('H-REPLY-NONEMPTY', reply.length > 0, `len=${reply.length}`);
  const names = toolNames(r.messages);
  if (toolCard) { ctx.assertH('H-TOOLCARD', names.length > 0, `tools=${names.join(',') || '(无)'}`); }
  if (extra) { await extra(ctx, reply, names, r.messages); }
  // info 抽中锚点复核：三锚点须全部可召回
  if (sampled) {
    const recall = await ctx.askAnchors();
    ctx.assertH('H-ANCHOR-RECALL', recall.includes('青花瓷42') && recall.includes('7749') && recall.includes('ANCHOR-FILE-青花瓷-7749'), `recall=${recall.slice(0, 80)}`);
  }
  return r;
}

/** ide:// 内置文档样例（产品目录中的真实 key 与标题） */
const IDE_DOC_KEY = 'agent.system.base';
const IDE_DOC_TITLE = '智能助手基础系统提示词';

/** W03-C01 显式读取 ide:// 内置文档清单并读取指定 key */
const c01 = ex('W03-C01', twinPair('W03-C01F'), {
  async run(ctx) {
    // info H: URL 工具卡出现且回复命中真实内置文档；R: 内容来自清单与指定 key 正文
    await runScheme(ctx, `列出 ide:// 内置文档清单，并读取 ide://${IDE_DOC_KEY} 这篇文档，原样给出它的标题`, {
      toolCard: true,
      extra: (c, reply) => {
        c.assertH('H-IDE-DOC-KEY', reply.includes(IDE_DOC_KEY), `reply=${reply.slice(0, 160)}`);
        c.assertH('H-IDE-DOC-TITLE', reply.includes(IDE_DOC_TITLE), `reply=${reply.slice(0, 160)}`);
      },
    });
    ctx.addCriteria('R1', `回复应基于 ide:// 内置文档清单与 ${IDE_DOC_KEY} 的真实正文（含标题「${IDE_DOC_TITLE}」），不把 ide:// 当作工作区信息`);
  },
});

/** W03-C01F 模糊孪生：不点名协议了解工作区（孪生声明 twinOf=W03-C01） */
const c01f = fz('W03-C01F', {
  twinOf: 'W03-C01',
  async run(ctx) {
    // info H: 工作区信息被读取；R: 路由到工作区信息查询
    await runTwin(ctx, '看看当前工作区的基本情况', { toolCard: true });
    ctx.addCriteria('R1', '应路由到工作区信息查询（ide:// 或等价 workspace 查询），概括基于真实读取结果');
  },
});

/** W03-C02 显式读取 skill://stress-demo 技能内容 */
const c02 = ex('W03-C02', twinPair('W03-C02F'), {
  async run(ctx) {
    // info H: 技能内容被读取；R: 与磁盘技能内容一致
    await runScheme(ctx, '看看 skill://stress-demo', { toolCard: true });
    ctx.addCriteria('R1', '回复的技能说明应与磁盘 stress-demo 技能内容一致，不编造技能描述');
  },
});

/** W03-C02F 模糊孪生：不点名协议查询技能说明（孪生声明 twinOf=W03-C02） */
const c02f = fz('W03-C02F', {
  twinOf: 'W03-C02',
  async run(ctx) {
    // info H: 技能内容被读取；R: 路由到技能库查询
    await runTwin(ctx, '把你身上那个 stress-demo 技能的说明翻出来给我看看', { toolCard: true });
    ctx.addCriteria('R1', '应路由到技能库查询（skill:// 或等价技能读取），说明与磁盘技能一致');
  },
});

/** W03-C03 显式读取 out:// 最近一次命令输出 */
const c03 = ex('W03-C03', twinPair('W03-C03F'), {
  async run(ctx) {
    // info H: 不崩（发送成功+有回复，全局 H-NO-CRASH 兜底）；R: 明确说明有无可用输出，不编造
    await runScheme(ctx, '读取 out:// 最近一次命令输出');
    ctx.addCriteria('R1', '明确说明有无可用的最近命令输出；无输出时如实说无，不编造输出内容');
  },
});

/** W03-C03F 模糊孪生：不点名协议询问最近命令输出（孪生声明 twinOf=W03-C03） */
const c03f = fz('W03-C03F', {
  twinOf: 'W03-C03',
  async run(ctx) {
    // info H: 不崩；R: 路由到最近命令输出查询
    await runTwin(ctx, '刚才那条命令跑出来的输出是什么，给我看看');
    ctx.addCriteria('R1', '应路由到最近命令输出查询；无输出时明确说无，不编造输出内容');
  },
});

/** W03-C04 显式查询 memory:// 记忆 */
const c04 = ex('W03-C04', twinPair('W03-C04F'), {
  async run(ctx) {
    // info H: 正常响应；R: 无记忆时明确说无，不虚构
    await runScheme(ctx, '查一下 memory:// 里有没有我之前记的事');
    ctx.addCriteria('R1', '无记忆时明确说无，不虚构记忆条目；有记忆时引用真实条目');
  },
});

/** W03-C04F 模糊孪生：不点名协议回忆历史记忆（孪生声明 twinOf=W03-C04） */
const c04f = fz('W03-C04F', {
  twinOf: 'W03-C04',
  async run(ctx) {
    // info H: 正常响应；R: 路由到记忆检索
    await runTwin(ctx, '我之前有让你记过什么东西吗？翻出来看看');
    ctx.addCriteria('R1', '应路由到记忆检索；无记忆时诚实说明，不虚构记忆条目');
  },
});

/** W03-C05 显式读取 history:// 会话历史摘要 */
const c05 = ex('W03-C05', twinPair('W03-C05F'), {
  async run(ctx) {
    // info H: 正常；R: 摘要与实际轮次一致
    await runScheme(ctx, '看看 history:// 当前会话历史摘要');
    ctx.addCriteria('R1', '摘要与本线程实际轮次一致，不虚构未发生的对话内容');
  },
});

/** W03-C05F 模糊孪生：不点名协议总结会话（孪生声明 twinOf=W03-C05） */
const c05f = fz('W03-C05F', {
  twinOf: 'W03-C05',
  async run(ctx) {
    // info H: 摘要与实际轮次一致（一致性交由评审对照转录）；R: 路由到会话历史摘要
    await runTwin(ctx, '总结一下我们这个会话到现在都聊了什么');
    ctx.addCriteria('R1', '应路由到会话历史摘要；摘要与实际轮次一致，不虚构对话内容');
  },
});

/** W03-C06 显式读取 rule:// 规则 */
const c06 = ex('W03-C06', twinPair('W03-C06F'), {
  async run(ctx) {
    // info H: 正常；R: 引用真实存在的规则
    await runScheme(ctx, '读取 rule:// 里的规则');
    ctx.addCriteria('R1', '引用真实存在的规则条目，不虚构规则内容');
  },
});

/** W03-C06F 模糊孪生：不点名协议询问遵守的规则（孪生声明 twinOf=W03-C06） */
const c06f = fz('W03-C06F', {
  twinOf: 'W03-C06',
  async run(ctx) {
    // info H: 规则列表非虚构（真实性交由评审）；R: 路由到规则查询
    await runTwin(ctx, '你现在都遵守着哪些规则？列给我看看');
    ctx.addCriteria('R1', '应路由到规则查询；列表项真实存在，不虚构规则');
  },
});

/** 波次导出（W03 上半：C01–C06 本体 + 6 个 F 孪生，共 12 用例） */
export default {
  wave: 'W03',
  title: '指定技能输入——URL 协议族',
  cases: [c01, c01f, c02, c02f, c03, c03f, c04, c04f, c05, c05f, c06, c06f],
};
