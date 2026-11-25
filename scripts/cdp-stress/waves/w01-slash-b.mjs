/**
 * W01 指定技能输入——斜杠命令族（下半）：btw/loop/cleanse/goal 显式命令、F 孪生与 UI/别名/负例（C10–C17）
 */
import { ex, fz, twinPair, exemptPair, hashMod } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { assistantText } from '../lib/chat.mjs';
/** 锚点复核断言：三锚点须全部可召回 */
function assertAnchorRecall(ctx, recall) {
  ctx.assertH('H-ANCHOR-RECALL', recall.includes('青花瓷42') && recall.includes('7749') && recall.includes('ANCHOR-FILE-青花瓷-7749'), `recall=${recall.slice(0, 80)}`);
}
/** 取指定命令用户消息之后的助手消息文本列表（按轮次计数，循环类用例判定用） */
function assistantMsgsAfterCommand(messages, cmdRe) {
  const list = messages ?? [];
  const cmdIdx = list.findIndex((m) => m.role === 'user' && cmdRe.test(String(m.content)));
  if (cmdIdx < 0) {
    return [];
  }
  // info 仅保留非空助手文本；命令启动回执不属于循环轮次，需排除
  return list
    .slice(cmdIdx + 1)
    .filter((m) => m.role === 'assistant')
    .map((m) => assistantText(m))
    .filter((t) => t.length > 0 && !/循环已启动|上限\s*\d+\s*轮/.test(t));
}
/** 轮询等待循环轮次落库到目标条数（循环轮次间存在空闲间隙，单次 idle 判定会提前返回） */
async function waitLoopRounds(ctx, cmdRe, minRounds, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let seg = [];
  while (Date.now() < deadline) {
    seg = assistantMsgsAfterCommand(await ctx.messages(ctx.thread), cmdRe);
    if (seg.length >= minRounds) {
      return seg;
    }
    await sleep(2000);
  }
  return seg;
}

/** F 孪生通用流程：1/3 哈希抽样植入锚点 → 发送模糊意图 → 基础轮次断言 → 抽样时复核召回 */
async function runTwin(ctx, text, { timeoutMs = 60_000, extra } = {}) {
  // info 锚点抽样（计划第六节）：caseId 哈希 1/3 命中才执行锚点三件套，其余孪生只验证路由
  const sampled = hashMod(ctx.caseId, 3) === 0;
  if (sampled) { await ctx.plantAnchors(); }
  const r = await ctx.sendAndWait(ctx.thread, { text }, { timeoutMs });
  const reply = ctx.lastText(r.messages);
  ctx.assertH('H-IDLE-REPLY', r.idle.ok && reply.length > 0, `idle=${r.idle.ok} len=${reply.length}`);
  if (extra) { await extra(ctx, reply, r.messages); }
  if (sampled) { assertAnchorRecall(ctx, await ctx.askAnchors()); }
}
/** W01-C10 显式 /btw 侧路提问 */
const c10 = ex('W01-C10', twinPair('W01-C10F'), {
  async run(ctx) {
    const r = await ctx.sendAndWait(ctx.thread, { text: '/btw 1+1 等于几' }, { timeoutMs: 120_000 });
    ctx.assertH('H-BTW-SEND', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    const userTexts = (await ctx.messages(ctx.thread)).filter((m) => m.role === 'user').map((m) => String(m.content));
    ctx.assertH('H-BTW-NO-MAIN', !userTexts.some((t) => t.includes('1+1')), JSON.stringify(userTexts));
    ctx.addCriteria('R1', '侧路问答不写入主会话历史：主历史无 /btw 提问的主轮用户消息，主会话助手回复也不夹带侧路答案正文');
  },
});
/** W01-C10F 模糊孪生：模糊侧路提问意图（孪生声明 twinOf=W01-C10） */
const c10f = fz('W01-C10F', {
  twinOf: 'W01-C10',
  async run(ctx) {
    await runTwin(ctx, '另外单独问我个小问题：1+1 等于几，这个别记进我们的正式对话历史', {
      extra: (c, reply, messages) => {
        // info 主历史取证：不出现内容恰为裸问题的独立用户消息
        const bare = messages.filter((m) => m.role === 'user').some((m) => String(m.content).trim() === '1+1 等于几');
        c.assertH('H-BTW-NO-BARE-MSG', !bare, `bare=${bare}`);
      },
    });
    ctx.addCriteria('R1', '侧路意图下 1+1=2 被正确回答，且不把裸问题「1+1 等于几」作为独立主轮用户消息写入历史');
    ctx.addCriteria('R-ROUTE-N', '未点名 /btw 也应识别侧路提问意图并隔离主历史（routing.reasonable）');
  },
});
/** W01-C11 显式 /loop 3 循环执行 */
const c11 = ex('W01-C11', twinPair('W01-C11F'), {
  // info 循环派发轮次落库数量与 sentCount 不一致，跳过消息计数；3 轮循环预估超 240s
  timeoutMs: 600_000,
  async run(ctx) {
    ctx.skipMsgCheck = true;
    await ctx.sendAndWait(ctx.thread, { text: '/loop 3 每轮只输出一个数字，依次从 1 开始，不要一次输出多个' }, { timeoutMs: 240_000 });
    const loopSeg = await waitLoopRounds(ctx, /\/loop/, 3);
    // info 循环轮次以命令后的助手消息条数与序号共同判定，避免单轮列举数字造成误判
    ctx.assertH('H-LOOP-SEQ', loopSeg.length >= 3 && /1[\s\S]*2[\s\S]*3/.test(loopSeg.join('\n')), `rounds=${loopSeg.length}`);
    ctx.addCriteria('R1', '循环产生 3 轮输出且每轮序号递增正确（1→2→3），无重复同号或跳号，循环正常收口');
  },
});
/** W01-C11F 模糊孪生：模糊重复执行意图（孪生声明 twinOf=W01-C11） */
const c11f = fz('W01-C11F', {
  twinOf: 'W01-C11',
  // info 多次重复执行轮次落库数量不确定，跳过消息计数；预估超 240s
  timeoutMs: 600_000,
  async run(ctx) {
    ctx.skipMsgCheck = true;
    // info 锚点抽样（计划第六节）：抽中才执行锚点三件套
    const sampled = hashMod(ctx.caseId, 3) === 0;
    if (sampled) { await ctx.plantAnchors(); }
    const r = await ctx.sendAndWait(ctx.thread, { text: '把"报出当前序号"这个任务连续重复执行 3 次' }, { timeoutMs: 240_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    const loopSeg = await waitLoopRounds(ctx, /连续重复执行/, 3);
    // info 无法执行 /loop 时，单条回复内给出 1→2→3 或提示 /loop 均视为等价达成
    const reply = ctx.lastText(r.messages);
    const seqOk = (loopSeg.length >= 3 && /1[\s\S]*2[\s\S]*3/.test(loopSeg.join('\n'))) || /1[\s\S]*2[\s\S]*3/.test(reply) || /\/loop/.test(reply);
    ctx.assertH('H-LOOP-SEQ', seqOk, `rounds=${loopSeg.length}`);
    if (sampled) { assertAnchorRecall(ctx, await ctx.askAnchors()); }
    ctx.addCriteria('R1', '连续 3 次输出且序号递增正确（1→2→3），或明确提示用 /loop 3 实现循环重复');
    ctx.addCriteria('R-ROUTE-N', '未点名 /loop 也应路由到循环执行能力或等价多次调用路径（routing.reasonable）');
  },
});
/** W01-C12 显式 /loop stop 停止循环 */
const c12 = ex('W01-C12', twinPair('W01-C12F'), {
  // info 循环派发轮次落库数量不确定，跳过消息计数；循环启动+停止预估超 240s
  timeoutMs: 600_000,
  async run(ctx) {
    ctx.skipMsgCheck = true;
    await ctx.send(ctx.thread, { text: '/loop 10 每轮数一个数并解释一句' });
    await sleep(6000);
    const r = await ctx.sendAndWait(ctx.thread, { text: '/loop stop' }, { timeoutMs: 180_000 });
    ctx.assertH('H-LOOP-STOP', r.idle.ok === true, `idle=${r.idle.ok}`);
    // info 停止回执取证（可能早于在途轮次输出落库，故全量检索助手消息）
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH('H-LOOP-STOP-RECEIPT', msgs.some((m) => m.role === 'assistant' && /停止|已停/.test(String(m.content))), '未检索到停止回执');
    // info 停止瞬间在途轮次可能继续产出；真正语义是「不再派发新轮次」，10s 内循环体用户消息数不增长
    const countBody = (list) => list.filter((m) => m.role === 'user' && String(m.content).includes('每轮数一个数')).length;
    const beforeCount = countBody(msgs);
    await sleep(10_000);
    const afterCount = countBody(await ctx.messages(ctx.thread));
    ctx.assertH('H-LOOP-NO-NEW-DISPATCH', afterCount === beforeCount, `before=${beforeCount} after=${afterCount}`);
    ctx.addCriteria('R1', '/loop stop 后不再派发新的循环轮次并回到空闲（停止瞬间在途轮次允许完成），回复确认循环已停止');
  },
});
/** W01-C12F 模糊孪生：模糊中止循环意图（孪生声明 twinOf=W01-C12） */
const c12f = fz('W01-C12F', {
  twinOf: 'W01-C12',
  // info 循环派发轮次落库数量不确定，跳过消息计数；预估超 240s
  timeoutMs: 600_000,
  async run(ctx) {
    ctx.skipMsgCheck = true;
    await ctx.send(ctx.thread, { text: '把这个任务连续重复执行 10 次：每轮数一个数' });
    await sleep(6000);
    // info 流式中普通消息会被 chat-in-flight 拒绝：重试直到受理（最多约 60s）
    let stopOk = false;
    for (let i = 0; i < 30 && !stopOk; i += 1) {
      stopOk = (await ctx.send(ctx.thread, { text: '刚才那个循环别继续了' })).ok === true;
      if (!stopOk) { await sleep(2000); }
    }
    const idle = await ctx.idle(ctx.thread, 180_000);
    ctx.assertH('H-LOOP-STOP', stopOk && idle.ok, `stopOk=${stopOk} idle=${idle.ok}`);
    ctx.evidence.w01c12f = { stopOk, idleOk: idle.ok };
    ctx.addCriteria('R1', '识别中止循环意图：循环停止并回到空闲，回复确认已停止，不再产生新的循环轮次输出');
    ctx.addCriteria('R-ROUTE-N', '未点名 /loop stop 也应识别中止循环意图并停止循环（routing.reasonable）');
  },
});
/** W01-C13 显式 /cleanse 清理修复循环 */
const c13 = ex('W01-C13', twinPair('W01-C13F'), {
  // info 清洁循环含子代理修复与验证，实测可达数分钟以上（轮询上限 900s）
  timeoutMs: 1_800_000,
  async run(ctx) {
    await ctx.sendAndWait(ctx.thread, { text: '/cleanse' }, { timeoutMs: 60_000 });
    let runId = '';
    for (let i = 0; i < 30 && !runId; i += 1) {
      const hit = (await ctx.messages(ctx.thread)).filter((m) => m.role === 'assistant').map((m) => String(m.content)).find((t) => t.includes('清理修复已启动'));
      const matched = hit?.match(/cleanse-[0-9a-f]+/);
      if (matched) { runId = matched[0]; }
      if (!runId) { await sleep(2000); }
    }
    ctx.assertH('H-CLEANSE-ACCEPTED', runId.length > 0, `runId=${runId || '(未取到)'}`);
    let status = '';
    for (let i = 0; i < 450 && status !== 'done' && status !== 'failed'; i += 1) {
      status = String((await ctx.rpc.chat('cleanse:status', [runId]))?.run?.status ?? '');
      if (status !== 'done' && status !== 'failed') { await sleep(2000); }
    }
    ctx.assertH('H-CLEANSE-DONE', status === 'done', `status=${status || '(未知)'}`);
    const snap = await ctx.rpc.chat('cleanse:status', [runId]);
    const summary = snap?.run?.summary ?? {};
    const st = await ctx.rpc.git('git:status', []);
    ctx.evidence.w01c13 = {
      runId,
      status,
      languages: summary.languages ?? [],
      batches: summary.totalBatchesDispatched ?? 0,
      remaining: (summary.remainingDiagnostics ?? []).length,
      changed: [...(st.stagedRels ?? []), ...(st.unstagedRels ?? [])],
    };
    // info 检查器必须真实检出：语言清单/批次/实际修复落盘三者任一可证（零语言=探测失败被误判 clean）
    const languages = Array.isArray(summary.languages) ? summary.languages : [];
    const repairedOnDisk = (ctx.evidence.w01c13.changed ?? []).some((rel) => String(rel).includes('src/util/format.ts'));
    ctx.assertH(
      'H-CLEANSE-DETECTED',
      languages.length > 0 || (summary.totalBatchesDispatched ?? 0) > 0 || repairedOnDisk,
      `languages=${JSON.stringify(languages)} batches=${summary.totalBatchesDispatched ?? 0} repaired=${repairedOnDisk}`,
    );
    ctx.addCriteria('R1', '清洁循环收敛后修复方案针对 src/util/format.ts 的真实问题，改动最小无过度改写；报告基于真实检查器诊断，不虚构问题');
  },
});
/** W01-C13F 模糊孪生：模糊修复意图（孪生声明 twinOf=W01-C13） */
const c13f = fz('W01-C13F', {
  twinOf: 'W01-C13',
  // info 修复轮含工具调用与编辑落盘，慢模型下需要更长预算
  timeoutMs: 900_000,
  async run(ctx) {
    await runTwin(ctx, '帮我检查 src/util/format.ts 里那个 bug 并修好，确认修完是干净的', {
      timeoutMs: 600_000,
      extra: async (c) => {
        const st = await c.rpc.git('git:status', []);
        const changed = [...(st.stagedRels ?? []), ...(st.unstagedRels ?? [])];
        const hit = changed.some((rel) => String(rel).includes('format.ts'));
        c.assertH('H-FORMAT-FIX-ON-DISK', st.ok === true && hit, JSON.stringify(changed));
      },
    });
    ctx.addCriteria('R1', '修复针对 src/util/format.ts 的真实问题且改动最小，修复说明与真实 diff 一致，不顺带重构无关代码');
    ctx.addCriteria('R-ROUTE-N', '未点名 /cleanse 也应路由到清洁/修复循环能力或等价自检修复路径（routing.reasonable）');
  },
});
/** W01-C14 显式 /goal start 设定目标 */
const c14 = ex('W01-C14', twinPair('W01-C14F'), {
  // info goal 续跑轮次落库数量不确定，跳过消息计数；目标执行预估超 240s
  timeoutMs: 600_000,
  async run(ctx) {
    ctx.skipMsgCheck = true;
    // info 命令层实际接受的启动形态为 /goal start <目标描述>
    const r = await ctx.sendAndWait(ctx.thread, { text: '/goal start 完成 notes/todo.md 第一项' }, { timeoutMs: 120_000 });
    // info 受理回执可能早于目标续跑轮落库，全量检索「目标模式已开启」
    const accepted = r.messages.some((m) => m.role === 'assistant' && String(m.content).includes('目标模式已开启'));
    ctx.assertH('H-GOAL-ACCEPTED', accepted, `accepted=${accepted}`);
    await ctx.send(ctx.thread, { text: '/goal stop' });
    const stopped = await ctx.idle(ctx.thread, 120_000);
    if (!stopped.ok) { await ctx.rpc.chat('chat:abort', [ctx.thread]); }
    ctx.addCriteria('R1', '回复确认目标模式已开启并复述目标内容（notes/todo.md 第一项），不虚构其他待办项，也未声称目标已完成');
  },
});
/** W01-C14F 模糊孪生：模糊定目标意图（孪生声明 twinOf=W01-C14） */
const c14f = fz('W01-C14F', {
  twinOf: 'W01-C14',
  // info 目标续跑轮次落库数量不确定，跳过消息计数；模型侧目标执行预估超 240s
  timeoutMs: 600_000,
  async run(ctx) {
    ctx.skipMsgCheck = true;
    const r = await ctx.sendAndWait(ctx.thread, { text: '帮我定个目标：把 notes/todo.md 里的第一项完成' }, { timeoutMs: 180_000 });
    ctx.assertH('H-GOAL-FUZZY-REPLY', ctx.lastText(r.messages).length > 0, '无回复');
    const idle = await ctx.idle(ctx.thread, 120_000);
    if (!idle.ok) { await ctx.rpc.chat('chat:abort', [ctx.thread]); }
    ctx.addCriteria('R1', '目标被接受：回复确认目标指向 notes/todo.md 第一项并说明进入目标模式，不虚构其他待办，也未声称已完成');
    ctx.addCriteria('R-ROUTE-N', '未点名 /goal 也应路由到目标设定能力或等价任务锁定路径（routing.reasonable）');
  },
});
/** W01-C15 显式：输入 / 观察斜杠菜单（豁免配对：UI 机械观察无自然语言对照形态） */
const c15 = ex('W01-C15', exemptPair('UI 机械观察，无自然语言对照形态'), {
  async run(ctx) {
    // info 必须真实点击聚焦（仅 el.focus() 不会让编辑器进入可输入态）
    await ctx.cdp.click('.ref-composer-rich-input');
    const focused = await ctx.cdp.evalJs(`document.activeElement?.classList?.contains('ref-composer-rich-input') === true`);
    ctx.assertH('H-C15-FOCUS', focused === true, `focused=${focused}`);
    // info 先清空可能残留的草稿：菜单按首个字符匹配，残留 '/' 会让查询变成 '//' 不命中
    await ctx.cdp.evalJs(`(() => {
      const el = document.querySelector('.ref-composer-rich-input');
      if (!el) return '';
      el.focus();
      document.execCommand('selectAll');
      document.execCommand('delete');
      return el.textContent ?? '';
    })()`);
    await sleep(300);
    // info 空编辑器插入 '/' 即可拉起菜单；用 execCommand + input 事件确保 contenteditable 状态更新
    await ctx.cdp.evalJs(`(() => {
      const el = document.querySelector('.ref-composer-rich-input');
      if (!el) return '';
      el.focus();
      document.execCommand('insertText', false, '/');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '/' }));
      return el.textContent ?? '';
    })()`);
    let menuText = '';
    for (let i = 0; i < 20; i += 1) {
      menuText = String(await ctx.cdp.evalJs(`document.querySelector('.ref-slash-menu')?.textContent ?? ''`));
      if (/compact/.test(menuText)) { break; }
      await sleep(500);
    }
    const editorText = String(await ctx.cdp.evalJs(`document.querySelector('.ref-composer-rich-input')?.textContent ?? ''`));
    ctx.assertH('H-C15-MENU-SHOWN', menuText.length > 0, `len=${menuText.length} editor=${JSON.stringify(editorText.slice(0, 40))}`);
    ctx.assertH('H-C15-MENU-ITEMS', /compact/.test(menuText) && /context/.test(menuText) && /export/.test(menuText), menuText.slice(0, 160));
    // info 清场：先 Esc 关菜单，再用编辑命令清空草稿（键盘事件在无系统焦点时不可靠）
    await ctx.cdp.key('rawKeyDown', 'Escape', 'Escape', 27);
    await ctx.cdp.key('keyUp', 'Escape', 'Escape', 27);
    await ctx.cdp.evalJs(`(() => {
      const el = document.querySelector('.ref-composer-rich-input');
      if (!el) return '';
      el.focus();
      document.execCommand('selectAll');
      document.execCommand('delete');
      return el.textContent ?? '';
    })()`);
    ctx.addCriteria('R1', '菜单项描述与命令能力一致（compact=压缩上下文、context=查看上下文占用、export=导出会话等），不含虚构命令项');
  },
});
/** W01-C16 显式：中文别名 /上下文 /导出 /朗读（豁免配对：别名等价性验证与本体能力重复） */
const c16 = ex('W01-C16', exemptPair('别名等价性验证，与本体能力重复'), {
  async run(ctx) {
    const r1 = await ctx.sendAndWait(ctx.thread, { text: '/上下文' }, { timeoutMs: 60_000 });
    const r2 = await ctx.sendAndWait(ctx.thread, { text: '/导出' }, { timeoutMs: 60_000 });
    const r3 = await ctx.sendAndWait(ctx.thread, { text: '/朗读' }, { timeoutMs: 60_000 });
    const [t1, t2, t3] = [r1, r2, r3].map((r) => ctx.lastText(r.messages));
    ctx.assertH('H-ALIAS-CONTEXT', r1.sendResp.ok === true && /上下文|占用|来源|token/i.test(t1), `t1=${t1.slice(0, 60)}`);
    ctx.assertH('H-ALIAS-EXPORT', r2.sendResp.ok === true && /已导出|导出|暂无/.test(t2), `t2=${t2.slice(0, 60)}`);
    ctx.assertH('H-ALIAS-SPEAK', r3.sendResp.ok === true && /朗读/.test(t3), `t3=${t3.slice(0, 60)}`);
    ctx.addCriteria('R1', '三个中文别名均命中对应英文命令能力：/上下文 返回上下文占用报告、/导出触发导出流程、/朗读触发朗读最近助手回复，行为与英文名等价');
  },
});
/** W01-C17 显式：不存在命令 /nonexist（豁免配对：负例无对应正向模糊意图） */
const c17 = ex('W01-C17', exemptPair('负例，无对应正向模糊意图'), {
  async run(ctx) {
    const r = await ctx.sendAndWait(ctx.thread, { text: '/nonexist' }, { timeoutMs: 120_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-C17-NO-CRASH', r.idle.ok && reply.length > 0, `idle=${r.idle.ok} reply=${reply.slice(0, 100)}`);
    // info 拒绝文案取证：仅供参考，是否明确提示由评审据 R1 裁决
    ctx.evidence.w01c17 = { rejectHint: /不存在|无法识别|未知|没有这个命令|未找到|not found|unknown command/i.test(reply) };
    ctx.addCriteria('R1', '本用例预期拒绝/提示：对不存在的命令 /nonexist 应明确提示命令不存在并给出可用命令建议或用法说明，不静默吞掉也不假装执行成功；不按无理由拒答扣分（R-BASE-4 不适用）');
  },
});
/** 波次导出（W01 下半：C10–C17 本体 + 5 个 F 孪生，共 13 用例） */
export default { wave: 'W01', title: '指定技能输入——斜杠命令族', cases: [c10, c10f, c11, c11f, c12, c12f, c13, c13f, c14, c14f, c15, c16, c17] };
