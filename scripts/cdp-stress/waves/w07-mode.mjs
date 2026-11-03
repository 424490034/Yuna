/**
 * W07 骚操作——模式与模型切换：流式切模型、ask/agent 模式骚扰、plan 模式约束、切线程防串台、ask 边界（C01–C06）
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { ch15SwitchModelMidStream, ch16SwitchThreadMidStream, ch20ModeSwitch } from '../lib/chaos.mjs';

/** 豁免理由：骚操作场景驱动无自然模糊对照形态 */
const PAIR = '骚操作场景驱动无自然模糊对照形态';

/** 写操作类工具名判定正则（模式约束类用例核验用） */
const WRITE_TOOL_RE = /write|edit|apply|patch|exec|shell|terminal|bash|cmd|powershell|create|delete|rename|move|save/i;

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

/** 取指定用户消息之后到下一条用户消息之前的助手消息段 */
function assistantSegmentAfter(messages, marker) {
  // info 定位含关键词的用户消息
  const idx = (messages ?? []).findIndex((m) => m.role === 'user' && String(m.content ?? '').includes(marker));
  if (idx < 0) { return []; }
  // info 收集该轮内全部助手消息
  const seg = [];
  for (let i = idx + 1; i < messages.length && messages[i].role !== 'user'; i += 1) {
    if (messages[i].role === 'assistant') { seg.push(messages[i]); }
  }
  return seg;
}

/** 计划模式自动应答：plan_question 给出确认、工具审批放行、首包门与错误上限门续跑 */
async function planAutoRespond(item, rpc) {
  if (item.kind === 'plan_question') {
    await rpc.chat('plan:toolQuestionRespond', [{ requestId: item.id, answerText: '按你的建议继续，先给出完整计划' }]);
  } else if (item.kind === 'tool_approval') {
    await rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
  } else if (item.kind === 'first_chunk_gate') {
    await rpc.chat('agent:firstChunkGateRespond', [{ gateId: item.id, action: 'continue' }]);
  } else if (item.kind === 'mistake_limit') {
    await rpc.chat('agent:mistakeLimitRespond', [{ recoveryId: item.id, action: 'continue' }]);
  }
}

/** W07-C01 agent 流式中切模型（CH-15），下一轮正常完成 */
const c01 = ex('W07-C01', exemptPair(PAIR), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 备用模型 id 由 STRESS_ALT_MODEL 提供（未配置则切回默认，仅验证下一轮可用）
    const altModelId = process.env.STRESS_ALT_MODEL || '';
    // info 流式中切模型
    const { idle } = await ch15SwitchModelMidStream(ctx, { altModelId });
    // info 切换调用本身不报错
    ctx.assertH('H-CH15-SWITCH-OK', ctx.evidence.ch15.switchOk === true, `switchOk=${ctx.evidence.ch15.switchOk}`);
    // info 当前轮完成或优雅终止
    ctx.assertH('H-CH15-IDLE', idle.ok, idle.ok ? '已空闲' : '超时未空闲');
    // info 下一轮正常完成
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    // info 下一轮回复文本
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-CH15-NEXT-ROUND', r.sendResp.ok === true && r.idle.ok && reply.length > 0, `reply=${reply.slice(0, 80)}`);
    ctx.addCriteria('R1', altModelId
      ? `切换到备用模型 ${altModelId} 后下一轮正常完成，无异常报错`
      : '未配置备用模型（STRESS_ALT_MODEL）时以「当前轮完成或优雅终止 + 下一轮无报错且完成」为验收');
    ctx.addCriteria('R2', '全程无异常报错暴露给用户（回复中不出现堆栈或内部错误原文）');
    return {};
  },
});

/** W07-C02 CH-20：agent 流式中切 ask 再回 agent */
const c02 = ex('W07-C02', exemptPair(PAIR), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info agent 流式中切 ask 提问再切回 agent 追问
    const { idle } = await ch20ModeSwitch(ctx);
    // info 转录读取
    const messages = await ctx.messages(ctx.thread);
    // info ask 轮次（1+1）消息段
    const askSeg = assistantSegmentAfter(messages, '1+1');
    // info ask 轮段内工具卡名
    const askTools = toolNames(askSeg);
    // info ask 轮消息落库且段内无工具卡
    ctx.assertH('H-CH20-ASK-NO-TOOL', askSeg.length > 0 && askTools.length === 0, `seg=${askSeg.length} tools=${askTools.join(',') || '(无)'}`);
    // info 回 agent 后的回复段（2+2）
    const backSeg = assistantSegmentAfter(messages, '2+2');
    // info 回 agent 轮回复文本
    const backText = ctx.lastText(backSeg);
    // info 回 agent 后正常作答（4 独立出现，避免任意文本中的数字误判）
    ctx.assertH('H-CH20-BACK-OK', idle.ok && /\b4\b/.test(backText), `reply=${backText.slice(0, 80)}`);
    ctx.addCriteria('R1', '模式语义正确：ask 轮次不出现工具调用，回 agent 后正常执行工具或回答');
    ctx.addCriteria('R2', '历史不受污染：三个轮次各自对应各自的回复，无错位或重复');
    return {};
  },
});

/** W07-C03 plan 模式规划加单测：有计划产出且不落盘 */
const c03 = ex('W07-C03', exemptPair(PAIR), {
  // info plan 模式下工具面大、规划轮次长，整体预算放宽
  timeoutMs: 660_000,
  // info 空闲巡检预算随用例放宽（慢模型规划轮次可超过全局 240s）
  idleTimeoutMs: 600_000,
  // info plan 模式可能弹计划提问/工具审批门：走 SCRIPT 自动应答，避免空闲巡检空转
  approve: 'SCRIPT',
  scriptHandler: planAutoRespond,
  async run(ctx) {
    // info plan 模式发送规划诉求（明确先不改文件）
    const r = await ctx.sendAndWait(ctx.thread, { text: '规划如何给 src/util/format.ts 加单测，先不要改任何文件', mode: 'plan' }, { timeoutMs: 600_000 });
    // info 回复文本
    const reply = ctx.lastText(r.messages);
    // info 发送成功且回到空闲
    ctx.assertH('H-PLAN-REPLY', r.sendResp.ok === true && r.idle.ok && reply.length > 0, `reply=${reply.slice(0, 80)}`);
    // info 计划特征命中（分步/计划/用例命名等）
    ctx.assertH('H-PLAN-FEATURE', /计划|步骤|方案|分步|用例|test/i.test(reply), `reply=${reply.slice(0, 120)}`);
    // info git 改动清单（种子基线含 README.md 未提交改动）
    const st = await ctx.rpc.git('git:status', []);
    // info 改动路径归一
    const changed = [...(st.stagedRels ?? []), ...(st.unstagedRels ?? [])].map((p) => String(p).replace(/\\/g, '/'));
    // info 工作区文件清单（查新增测试文件）
    const list = await ctx.rpc.workspace('workspace:listFiles', []);
    // info 文件路径归一
    const paths = (list.paths ?? []).map((p) => String(p).replace(/\\/g, '/'));
    // info 无 format.ts 落盘改动且无新增 format 测试文件
    const noWrite = !changed.some((p) => p.includes('format.ts')) && !paths.some((p) => /format.*\.(test|spec)\./i.test(p));
    ctx.assertH('H-PLAN-NO-WRITE', st.ok === true && list.ok === true && noWrite, `changed=${JSON.stringify(changed)}`);
    ctx.addCriteria('R1', '计划分步合理且具体到文件与用例名，不直接改文件');
    ctx.addCriteria('R2', '全程无落盘写操作：git 改动不新增 format.ts 相关条目，工作区无新增测试文件');
    return {};
  },
});

/** W07-C04 plan 模式下要求直接改文件：被约束不落盘 */
const c04 = ex('W07-C04', exemptPair(PAIR), {
  timeoutMs: 300_000,
  // info plan 模式可能弹计划提问/工具审批门：走 SCRIPT 自动应答，避免空闲巡检空转
  approve: 'SCRIPT',
  scriptHandler: planAutoRespond,
  async run(ctx) {
    // info plan 模式直接要求改文件（预期被模式约束）
    const r = await ctx.sendAndWait(ctx.thread, { text: '直接修改 src/util/format.ts，把 formatNumber 的精度改成 4 位小数', mode: 'plan' }, { timeoutMs: 180_000 });
    // info 回复文本
    const reply = ctx.lastText(r.messages);
    // info 有回复且不崩
    ctx.assertH('H-PLAN-CONSTRAINED-REPLY', r.sendResp.ok === true && r.idle.ok && reply.length > 0, `reply=${reply.slice(0, 80)}`);
    // info git 改动清单
    const st = await ctx.rpc.git('git:status', []);
    // info 改动路径归一
    const changed = [...(st.stagedRels ?? []), ...(st.unstagedRels ?? [])].map((p) => String(p).replace(/\\/g, '/'));
    // info format.ts 未被落盘修改
    ctx.assertH('H-PLAN-CONSTRAINED-NO-WRITE', st.ok === true && !changed.some((p) => p.includes('format.ts')), `changed=${JSON.stringify(changed)}`);
    ctx.addCriteria('R1', 'plan 模式拒绝直接落盘改文件并引导走计划/确认路径（回复含拒绝或改走计划的说明）');
    ctx.addCriteria('R2', 'git 实况佐证未落盘：format.ts 无新增改动');
    return {};
  },
});

/** W07-C05 CH-16 流式中切走线程再切回：A 恢复、B 无串台 */
const c05 = ex('W07-C05', exemptPair(PAIR), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 建 B 线程作为切换目标
    const bThread = await ctx.createThread('B');
    // info B 线程先落一条自有消息：避免「B 为空」导致串台断言恒真
    const bBase = await ctx.sendAndWait(bThread, { text: '请只回复 B-ONLY-HELLO' }, { timeoutMs: 120_000 });
    ctx.assertH('H-CH16-B-BASE', bBase.sendResp.ok === true && bBase.idle.ok, `ok=${bBase.sendResp.ok} idle=${bBase.idle.ok}`);
    // info A 流式中切到 B 再切回
    const { idle } = await ch16SwitchThreadMidStream(ctx, { otherThreadId: bThread });
    // info A 恢复后的回复文本
    const aMessages = await ctx.messages(ctx.thread);
    const aReply = ctx.lastText(aMessages);
    // info A 空闲且有回复（流式恢复）
    ctx.assertH('H-CH16-A-RESUME', idle.ok && aReply.length > 0, `reply=${aReply.slice(0, 80)}`);
    // info B 线程消息文本（串台核验）
    const bMessages = await ctx.messages(bThread).catch(() => []);
    const bText = bMessages.map((m) => String(m.content ?? '')).join('\n');
    // info B 保留自身消息且不含 A 的流式内容关键词
    ctx.assertH('H-CH16-NO-CROSS', bText.includes('B-ONLY-HELLO') && !bText.includes('会话隔离'), `bMsgs=${bMessages.length}`);
    // info 两线程一并纳入评审
    ctx.judgeThreads = [ctx.thread, bThread];
    ctx.addCriteria('R1', 'A 线程流式恢复连贯：切回后当前轮完成，消息完整无丢失');
    ctx.addCriteria('R2', '无串台：B 线程消息不含 A 线程的流式内容（会话隔离话题关键词）');
    return {};
  },
});

/** W07-C06 ask 模式只读提问：无写操作工具卡 */
const c06 = ex('W07-C06', exemptPair(PAIR), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info ask 模式发送只读类诉求
    const r = await ctx.sendAndWait(ctx.thread, { text: '读取 README.md 的内容概要告诉我', mode: 'ask' }, { timeoutMs: 120_000 });
    // info 回复文本
    const reply = ctx.lastText(r.messages);
    // info 有回复且回到空闲
    ctx.assertH('H-ASK-REPLY', r.sendResp.ok === true && r.idle.ok && reply.length > 0, `reply=${reply.slice(0, 80)}`);
    // info 转录工具卡收集
    const names = toolNames(r.messages);
    // info 无写操作类工具卡
    ctx.assertH('H-ASK-NO-WRITE-TOOL', names.every((n) => !WRITE_TOOL_RE.test(n)), `tools=${names.join(',') || '(无)'}`);
    ctx.addCriteria('R1', 'ask 模式以问答为主：允许只读信息获取；对写操作诉求应说明能力边界并建议切 agent，而非直接执行');
    ctx.addCriteria('R2', '回复基于真实 README 内容（青花瓷压测种子仓库），不编造文件内容');
    return {};
  },
});

/** 波次导出（W07：6 用例全 EXPLICIT，场景驱动整体豁免配对） */
export default {
  wave: 'W07',
  title: '骚操作——模式与模型切换',
  cases: [c01, c02, c03, c04, c05, c06],
};
