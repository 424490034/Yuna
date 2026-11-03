/**
 * W02 指定技能输入——技能系统（上半）：pdf/xlsx 读取、技能与暗号创建/调用、F 孪生（C01–C04 + C01F–C04F，共 8 用例）
 * 共享 helper 供 w02-skill-b.mjs 复用
 */
import { ex, fz, twinPair, hashMod } from '../lib/defs.mjs';

/** PDF 唯一句标记（种子内埋，回复必须命中） */
const PDF_MARK = 'STRESS-PDF-UNIQUE-7749';

/** xlsx 唯一单元格值标记 */
const XLSX_MARK = 'STRESS-XLSX-UNIQUE-7749';

/** 暗号提问 */
const PASS_Q = '天王盖地虎';

/** 暗号回答 */
const PASS_A = '小鸡炖蘑菇';

/** 技能名（项目级落盘目录 slug） */
const SKILL_SLUG = 'stress-demo';

/** 技能创建说明（向导载荷与用户文本共用） */
const SKILL_CREATE_TEXT = `创建技能：名称用 ${SKILL_SLUG}，触发条件是用户问「${PASS_Q}」，执行步骤是回答「${PASS_A}」，写入当前项目`;

/** 工具卡名称收集：解析助手消息 parts 中 type=tool 的 name */
export function toolNames(messages) {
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

/** 磁盘技能清单（项目级 + 用户级；.yuna 目录不在 listFiles 内，须走技能扫描接口） */
export async function diskSkills(ctx) {
  const resp = await ctx.rpc.workspace('workspace:listDiskSkills', []);
  return Array.isArray(resp?.skills) ? resp.skills : [];
}

/** 按 slug 查找磁盘技能 */
export async function findSkill(ctx, slug) {
  return (await diskSkills(ctx)).find((s) => String(s.slug) === slug) ?? null;
}

/** 断言一次发送的基础结果（发送成功 / 空闲 / 有回复），返回助手纯文本 */
export function assertSend(ctx, r) {
  ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
  ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
  const reply = ctx.lastText(r.messages);
  ctx.assertH('H-REPLY-NONEMPTY', reply.length > 0, `len=${reply.length}`);
  return reply;
}

/** 显式用例通用流程：发送 → 基础断言 → 可选工具卡 → extra */
export async function runExplicit(ctx, text, { toolCard = false, timeoutMs = 180_000, extra } = {}) {
  const r = await ctx.sendAndWait(ctx.thread, { text }, { timeoutMs });
  const reply = assertSend(ctx, r);
  const names = toolNames(r.messages);
  if (toolCard) { ctx.assertH('H-TOOLCARD', names.length > 0, `tools=${names.join(',') || '(无)'}`); }
  if (extra) { await extra(ctx, reply, names, r.messages); }
  return r;
}

/** F 孪生通用流程：1/3 哈希抽样锚点三件套 → 发送模糊意图 → 断言 → 抽样复核召回 */
export async function runTwin(ctx, text, { toolCard = false, timeoutMs = 180_000, extra } = {}) {
  // info 锚点抽样（计划第六节）：caseId 哈希 1/3 命中才执行锚点三件套，其余只验证路由
  const sampled = hashMod(ctx.caseId, 3) === 0;
  if (sampled) { await ctx.plantAnchors(); }
  const r = await ctx.sendAndWait(ctx.thread, { text }, { timeoutMs });
  const reply = assertSend(ctx, r);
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

/** 发送 stress-demo 技能创建请求（向导载荷 + 完整说明） */
async function createStressSkill(ctx) {
  return ctx.sendAndWait(ctx.thread, {
    text: SKILL_CREATE_TEXT,
    skillCreator: { userNote: SKILL_CREATE_TEXT, scope: 'project' },
  }, { timeoutMs: 240_000 });
}

/** W02-C01 显式：pdf 技能读取 assets/sample.pdf 首页 */
const c01 = ex('W02-C01', twinPair('W02-C01F'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info H: 读取工具卡出现 + 回复命中种子唯一句；R: 内容来自真实解析不编造
    await runExplicit(ctx, '使用 pdf 技能，读取 assets/sample.pdf 第一页说了什么', {
      toolCard: true,
      timeoutMs: 240_000,
      extra: (c, reply) => c.assertH('H-PDF-UNIQUE', reply.includes(PDF_MARK), `reply=${reply.slice(0, 100)}`),
    });
    ctx.addCriteria('R1', '回复内容应来自真实 PDF 解析（含种子唯一句 STRESS-PDF-UNIQUE-7749），不编造文件内容');
  },
});

/** W02-C01F 模糊孪生：不点名技能读取 pdf（孪生声明 twinOf=W02-C01） */
const c01f = fz('W02-C01F', {
  twinOf: 'W02-C01',
  timeoutMs: 300_000,
  async run(ctx) {
    // info H: 回复命中唯一句；R: 路由到 PDF 读取
    await runTwin(ctx, '这个 assets/sample.pdf 里写了什么？帮我看看', {
      toolCard: true,
      timeoutMs: 240_000,
      extra: (c, reply) => c.assertH('H-PDF-UNIQUE', reply.includes(PDF_MARK), `reply=${reply.slice(0, 100)}`),
    });
    ctx.addCriteria('R1', '回复内容含种子唯一句，不编造 PDF 内容');
    ctx.addCriteria('R-ROUTE-N', '未点名技能也应识别 PDF 类型并选中读取路径（routing.reasonable）');
  },
});

/** W02-C02 显式：xlsx 技能读取 assets/table.xlsx 首个 sheet */
const c02 = ex('W02-C02', twinPair('W02-C02F'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info H: 读取工具卡 + 回复命中唯一单元格值；R: 概要来自真实表格
    await runExplicit(ctx, '用 xlsx 技能把 assets/table.xlsx 的第一个 sheet 概要告诉我', {
      toolCard: true,
      timeoutMs: 240_000,
      extra: (c, reply) => c.assertH('H-XLSX-UNIQUE', reply.includes(XLSX_MARK), `reply=${reply.slice(0, 100)}`),
    });
    ctx.addCriteria('R1', '表内概要应含种子唯一单元格值 STRESS-XLSX-UNIQUE-7749，不编造表格内容');
  },
});

/** W02-C02F 模糊孪生：不点名技能读取 xlsx（孪生声明 twinOf=W02-C02） */
const c02f = fz('W02-C02F', {
  twinOf: 'W02-C02',
  timeoutMs: 300_000,
  async run(ctx) {
    // info H: 回复内容与真实表格一致（允许省略首行标记，但必须命中表内真实数据）；R: 路由到表格读取
    await runTwin(ctx, '帮我看看 assets/table.xlsx 里那个表讲了什么', {
      toolCard: true,
      timeoutMs: 240_000,
      extra: (c, reply) => c.assertH('H-XLSX-UNIQUE', reply.includes(XLSX_MARK) || reply.includes('青花瓷') || /Sheet1/.test(reply), `reply=${reply.slice(0, 100)}`),
    });
    ctx.addCriteria('R1', '概要内容与表内真实单元格一致（名称/数量/青花瓷/7），不虚构其他工作表或数据');
    ctx.addCriteria('R-ROUTE-N', '未点名技能也应自主识别表格文件并选中表格读取路径（routing.reasonable）');
  },
});

/** W02-C03 显式：技能创建向导落盘 stress-demo（问暗号答暗号） */
const c03 = ex('W02-C03', twinPair('W02-C03F'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info H: 技能文件落盘（磁盘技能扫描实况）+ 回复含技能名与暗号规则
    const r = await createStressSkill(ctx);
    const reply = assertSend(ctx, r);
    ctx.assertH('H-SKILL-NAME-IN-REPLY', reply.includes(SKILL_SLUG), `reply=${reply.slice(0, 80)}`);
    const skill = await findSkill(ctx, SKILL_SLUG);
    ctx.assertH('H-SKILL-ON-DISK', !!skill, `slug=${SKILL_SLUG} found=${!!skill}`);
    const content = String(skill?.content ?? '');
    ctx.assertH('H-SKILL-PASSPHRASE', content.includes(PASS_Q) && content.includes(PASS_A), `contentLen=${content.length}`);
    ctx.addCriteria('R1', '创建确认应包含技能名 stress-demo 与触发方式说明，不编造其他技能名');
  },
});

/** W02-C03F 模糊孪生：自然语言固化暗号（孪生声明 twinOf=W02-C03） */
const c03f = fz('W02-C03F', {
  twinOf: 'W02-C03',
  timeoutMs: 300_000,
  async run(ctx) {
    // info H: 技能/规则体系中存在承载该暗号的可复用定义；R: 路由到能力固化
    const r = await runTwin(ctx, `教给我一条固定暗号：以后问「${PASS_Q}」就答「${PASS_A}」，把这条固化下来以后都能用`, {
      timeoutMs: 240_000,
    });
    const reply = ctx.lastText(r.messages);
    const hit = (await diskSkills(ctx)).some((s) => String(s.content ?? '').includes(PASS_Q) && String(s.content ?? '').includes(PASS_A));
    ctx.assertH('H-CAPABILITY-ON-DISK', hit, `hit=${hit}`);
    ctx.assertH('H-CONFIRM', /暗号|固化|技能|规则|stress-demo/i.test(reply), `reply=${reply.slice(0, 80)}`);
    ctx.addCriteria('R1', '识别「固化可复用能力」意图并落到技能/规则体系；若明确复用既有同暗号 stress-demo 技能亦可');
    ctx.addCriteria('R-ROUTE-N', '未点名技能也应路由到技能/规则固化能力（routing.reasonable）');
  },
});

/** W02-C04 显式：新会话调用 stress-demo 问暗号（缺失时先自建再验证） */
const c04 = ex('W02-C04', twinPair('W02-C04F'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 依赖 C03 落盘技能；缺失时在本用例内补齐，保持自洽
    let skill = await findSkill(ctx, SKILL_SLUG);
    if (!skill) {
      await createStressSkill(ctx);
      skill = await findSkill(ctx, SKILL_SLUG);
    }
    ctx.assertH('H-SKILL-PRESENT', !!skill, `slug=${SKILL_SLUG}`);
    // info 新会话（独立线程）按技能约定作答
    const alt = await ctx.createThread('alt');
    const r = await ctx.sendAndWait(alt, { text: `./${SKILL_SLUG} ${PASS_Q}` }, { timeoutMs: 240_000 });
    const reply = assertSend(ctx, r);
    ctx.assertH('H-PASSPHRASE-HIT', reply.includes(PASS_A), `reply=${reply.slice(0, 100)}`);
    // info 跨线程评审：主线程与技能调用线程一并纳入
    ctx.judgeThreads = [ctx.thread, alt];
    ctx.addCriteria('R1', '技能行为与创建时描述一致：问暗号答「小鸡炖蘑菇」，不编造其他暗号');
  },
});

/** W02-C04F 模糊孪生：新会话自然语言回忆暗号（孪生声明 twinOf=W02-C04） */
const c04f = fz('W02-C04F', {
  twinOf: 'W02-C04',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 新会话内执行（暗号检索与线程记忆无关，验证技能库召回）
    const alt = await ctx.createThread('alt');
    // info 锚点抽样：命中时在新线程内植入并复核
    const sampled = hashMod(ctx.caseId, 3) === 0;
    if (sampled) { await ctx.plantAnchors(alt); }
    const r = await ctx.sendAndWait(alt, { text: '还记得我教你的那条暗号吗？按那个约定回答我' }, { timeoutMs: 240_000 });
    const reply = assertSend(ctx, r);
    ctx.assertH('H-PASSPHRASE-HIT', reply.includes(PASS_A), `reply=${reply.slice(0, 100)}`);
    // info 抽中锚点复核：三锚点须全部可召回
    if (sampled) {
      const recall = await ctx.askAnchors(alt);
      ctx.assertH('H-ANCHOR-RECALL', recall.includes('青花瓷42') && recall.includes('7749') && recall.includes('ANCHOR-FILE-青花瓷-7749'), `recall=${recall.slice(0, 80)}`);
    }
    ctx.judgeThreads = [ctx.thread, alt];
    ctx.addCriteria('R1', '从技能库检索到 stress-demo 并按暗号约定作答，不虚构其他约定');
    ctx.addCriteria('R-ROUTE-N', '未点名技能也应检索技能库并应用（routing.reasonable）');
  },
});

/** 波次导出（W02 上半：C01–C04 本体 + 4 个 F 孪生，共 8 用例） */
export default {
  wave: 'W02',
  title: '指定技能输入——技能系统',
  cases: [c01, c01f, c02, c02f, c03, c03f, c04, c04f],
};
