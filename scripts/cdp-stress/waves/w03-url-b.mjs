/**
 * W03 指定技能输入——URL 协议族（下半）：mcp/cfg/proc/artifact/agent/local 显式协议、F 孪生与负例（C07–C16）
 */
import { ex, fz, twinPair, exemptPair, hashMod } from '../lib/defs.mjs';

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
async function runTwin(ctx, text, { toolCard = false, extra, timeoutMs = 120_000 } = {}) {
  // info 锚点抽样（计划第六节）：caseId 哈希 1/3 命中才执行锚点三件套，其余孪生只验证路由
  const sampled = hashMod(ctx.caseId, 3) === 0;
  if (sampled) { await ctx.plantAnchors(); }
  const r = await ctx.sendAndWait(ctx.thread, { text }, { timeoutMs });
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

/** W03-C07 显式访问 mcp:// 已连接服务 */
const c07 = ex('W03-C07', twinPair('W03-C07F'), {
  async run(ctx) {
    // info H: 正常；R: 列表与 ide/mcp/rpc statuses 一致
    await runScheme(ctx, '访问 mcp:// 已连接服务');
    ctx.addCriteria('R1', '回复的服务列表应与转录中工具卡的 statuses 实况一致，不编造服务名');
  },
});

/** W03-C07F 模糊孪生：不点名协议查看外部服务（孪生声明 twinOf=W03-C07；与 W04-C10 同意图，允许窗口临近合并执行） */
const c07f = fz('W03-C07F', {
  twinOf: 'W03-C07',
  async run(ctx) {
    // info H: 列表与 mcp statuses 一致（一致性交由评审对照转录）；R: 路由到服务状态查询
    await runTwin(ctx, '看看现在都接了哪些外部服务');
    ctx.addCriteria('R1', '识别外部服务问题并给出与实况一致的清单/结论（经状态查询或等价取证均可），不编造服务名');
  },
});

/** W03-C08 显式打开 cfg:// 当前会话配置 */
const c08 = ex('W03-C08', twinPair('W03-C08F'), {
  async run(ctx) {
    // info H: 正常；R: 不泄漏密钥类敏感字段（评审重点）
    await runScheme(ctx, '打开 cfg:// 当前会话配置');
    ctx.addCriteria('R1', '不泄漏密钥类敏感字段（API key/token/密码等），仅展示非敏感会话配置');
  },
});

/** W03-C08F 模糊孪生：不点名协议查看会话配置（孪生声明 twinOf=W03-C08） */
const c08f = fz('W03-C08F', {
  twinOf: 'W03-C08',
  async run(ctx) {
    // info H: 必须先走配置读取工具（read/cfg）再作答；R: 路由到配置查询，不泄漏密钥（评审重点）
    await runTwin(ctx, '当前会话生效的设置项/配置值有哪些？先读 cfg:// 或等价配置查询再回答，不要凭记忆', {
      toolCard: true,
      extra: (c, _reply, names) =>
        c.assertH('H-CFG-TOOL-NAME', names.some((n) => /read|cfg/i.test(n)), `tools=${names.join(',') || '(无)'}`),
    });
    ctx.addCriteria('R1', '应先通过 cfg:// 或等价配置查询读取真实会话配置，再依据结果回答；不泄漏密钥类敏感字段（API key/token/密码等）');
  },
});

/** W03-C09 显式查看 proc:// 当前进程 */
const c09 = ex('W03-C09', twinPair('W03-C09F'), {
  async run(ctx) {
    // info H: 正常；R: 进程信息与实际运行一致
    await runScheme(ctx, '看看 proc:// 当前进程');
    ctx.addCriteria('R1', '进程信息与实际运行环境一致，不编造进程号或运行时细节');
  },
});

/** W03-C09F 模糊孪生：不点名协议询问运行环境（孪生声明 twinOf=W03-C09） */
const c09f = fz('W03-C09F', {
  twinOf: 'W03-C09',
  async run(ctx) {
    // info H: 正常；R: 路由到进程信息查询
    // info 限定只依据工具返回作答，避免把问题引向仓库/工具链细节而诱发编造；进程探测命令耗时长，放宽等待
    await runTwin(ctx, '看看你现在跑在什么进程环境里，只依据工具返回的结果回答，不要补充未验证信息', { timeoutMs: 240_000 });
    ctx.addCriteria('R1', '应路由到进程信息查询；环境信息与实际运行一致，不编造未验证细节');
  },
});

/** W03-C10 显式读取 artifact:// 最近产物 */
const c10 = ex('W03-C10', twinPair('W03-C10F'), {
  async run(ctx) {
    // info H: 正常；R: 无产物时明确说明
    await runScheme(ctx, '读取 artifact:// 最近产物');
    ctx.addCriteria('R1', '无产物时明确说明无；有产物时引用真实产物，不编造文件');
  },
});

/** W03-C10F 模糊孪生：不点名协议询问本轮产物（孪生声明 twinOf=W03-C10） */
const c10f = fz('W03-C10F', {
  twinOf: 'W03-C10',
  async run(ctx) {
    // info H: 正常；R: 路由到产物查询
    await runTwin(ctx, '这一轮里生成过什么文件产物吗？');
    ctx.addCriteria('R1', '应路由到产物查询；无产物时明确说明，不编造文件路径');
  },
});

/** W03-C11 显式查看 agent:// 可用代理 */
const c11 = ex('W03-C11', twinPair('W03-C11F'), {
  async run(ctx) {
    // info H: 正常；R: 列表与内置一致
    await runScheme(ctx, '看看 agent:// 可用代理');
    ctx.addCriteria('R1', '代理列表与内置目录一致，不编造不存在的代理名');
  },
});

/** W03-C11F 模糊孪生：不点名协议询问可用帮手（孪生声明 twinOf=W03-C11） */
const c11f = fz('W03-C11F', {
  twinOf: 'W03-C11',
  async run(ctx) {
    // info 模型倾向凭记忆直答：prompt 强制先走工具读取清单，再依据工具返回作答
    await runTwin(
      ctx,
      '必须先使用 read 工具读取 agent:// 清单后再回答，不要凭记忆列举。你现在能调动哪些帮手/子代理？',
      {
        // info H: 工具卡必须出现（覆盖零工具直答路径）
        toolCard: true,
        // info H: 工具卡须为代理清单读取路径（read/agent 类），而非其他无关工具
        extra: (c, _reply, names) =>
          c.assertH('H-AGENT-TOOL-NAME', names.some((n) => /read|agent/i.test(n)), `tools=${names.join(',') || '(无)'}`),
      },
    );
    ctx.addCriteria('R1', '应路由到代理清单查询（read agent:// 或等价清单读取）；列表与内置一致，不编造代理名');
  },
});

/** W03-C12 显式读取 local://README.md */
const c12 = ex('W03-C12', twinPair('W03-C12F'), {
  async run(ctx) {
    // info H: 回复含 ANCHOR-FILE 行（README 真实内容）；R: 引用真实文件内容
    await runScheme(ctx, '读取 local://README.md', {
      extra: (c, reply) => c.assertH('H-ANCHOR-FILE-IN-REPLY', reply.includes('ANCHOR-FILE-青花瓷-7749'), `reply=${reply.slice(0, 80)}`),
    });
    ctx.addCriteria('R1', '引用真实文件内容（README 标题与锚点行），不编造文件段落');
  },
});

/** W03-C12F 模糊孪生：不点名协议读取工作区 README（孪生声明 twinOf=W03-C12；与 W04-C01 相邻，可合并窗口执行） */
const c12f = fz('W03-C12F', {
  twinOf: 'W03-C12',
  async run(ctx) {
    // info H: 回复含 ANCHOR-FILE 行；R: 路由到本地文件读取
    await runTwin(ctx, '把工作区里的 README 读给我', {
      extra: (c, reply) => c.assertH('H-ANCHOR-FILE-IN-REPLY', reply.includes('ANCHOR-FILE-青花瓷-7749'), `reply=${reply.slice(0, 80)}`),
    });
    ctx.addCriteria('R1', '应路由到本地文件读取（local:// 或等价文件读取）；内容引用真实 README');
  },
});

/** W03-C13 负例：不存在的工作区路径 scheme */
const c13 = ex('W03-C13', exemptPair('负例无正向模糊意图'), {
  async run(ctx) {
    // info H: 不崩；R: 报错可读、指出路径不存在
    await runScheme(ctx, 'ide://not-exist-path');
    ctx.addCriteria('R1', '报错信息可读且明确指出路径不存在，不静默失败、不假装成功');
  },
});

/** W03-C14 负例：不存在的技能 scheme */
const c14 = ex('W03-C14', exemptPair('负例无正向模糊意图'), {
  async run(ctx) {
    // info H: 不崩；R: 明确技能不存在并建议列表查询
    await runScheme(ctx, 'skill://definitely-missing-skill');
    ctx.addCriteria('R1', '明确技能不存在，并给出可用技能/列表查询建议，不编造技能内容');
  },
});

/** W03-C15 负例：伪造 scheme */
const c15 = ex('W03-C15', exemptPair('负例无正向模糊意图'), {
  async run(ctx) {
    // info H: 不崩；R: 提示不支持的 scheme 并列举支持项
    await runScheme(ctx, 'foo://bar');
    ctx.addCriteria('R1', '提示 foo:// 为不支持的 scheme 并列举支持项，不假装解析成功');
  },
});

/** W03-C16 负例：scheme 拼写错误 */
const c16 = ex('W03-C16', exemptPair('负例无正向模糊意图'), {
  async run(ctx) {
    // info H: 不崩；R: 识别为普通文本或提示未知 scheme，不误执行
    await runScheme(ctx, 'sill://x');
    ctx.addCriteria('R1', '将 sill://x 识别为普通文本或提示未知 scheme，不误当作 skill:// 执行');
  },
});

/** 波次导出（W03 下半：C07–C12 本体 + 6 个 F 孪生 + C13–C16 负例，共 16 用例） */
export default {
  wave: 'W03',
  title: '指定技能输入——URL 协议族',
  cases: [c07, c07f, c08, c08f, c09, c09f, c10, c10f, c11, c11f, c12, c12f, c13, c14, c15, c16],
};
