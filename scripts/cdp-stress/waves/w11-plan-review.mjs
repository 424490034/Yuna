/**
 * W11 计划、TODO 与变更评审（下半）：hunk 级接受/撤销、diff 自检总结、计划虚拟路径读写（C05–C07）
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';

/** 无害豁免理由（hunk 状态机与计划文件读写为机械链路） */
const EXEMPT_REASON = '计划与变更评审场景驱动无自然模糊对照形态';

/** 构造单行替换的 unified diff 块（压测自用补丁格式） */
function buildChunk(rel, oldLine, newLine) {
  return `--- a/${rel}\n+++ b/${rel}\n@@ -1 +1 @@\n-${oldLine}\n+${newLine}\n`;
}

/** W11-C05 acceptFileHunk / revertFileHunk 各一次（双文件分道处理） */
const c05 = ex('W11-C05', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 240_000,
  async run(ctx) {
    // info 本用例无对话轮次，评审基于 RPC 实况转录
    ctx.judgeThreads = [];
    // info 两个压测临时文件（一个走接受、一个走撤销）
    const relA = 'stress-w11-c05-a.txt';
    const relB = 'stress-w11-c05-b.txt';
    // info 原始行与磁盘变更行
    const origA = 'alpha';
    const nextA = 'alpha-one';
    const origB = 'beta';
    const nextB = 'beta-two';
    // info 1) 创建两文件
    const mkA = await ctx.rpc.workspace('fs:createEntry', [relA, 'file']);
    const mkB = await ctx.rpc.workspace('fs:createEntry', [relB, 'file']);
    ctx.assertH('H-CREATE', mkA.ok === true && mkB.ok === true, `a=${mkA.ok} b=${mkB.ok}`);
    // info 2) 写入原始内容作为快照基线
    await ctx.rpc.workspace('fs:writeFile', [relA, `${origA}\n`]);
    await ctx.rpc.workspace('fs:writeFile', [relB, `${origB}\n`]);
    const snapA = await ctx.rpc.chat('agent:seedFileSnapshot', [
      { threadId: ctx.thread, relPath: relA, content: `${origA}\n` },
    ]);
    const snapB = await ctx.rpc.chat('agent:seedFileSnapshot', [
      { threadId: ctx.thread, relPath: relB, content: `${origB}\n` },
    ]);
    ctx.assertH('H-SEED-SNAPSHOT', snapA.ok === true && snapB.ok === true, `a=${snapA.ok} b=${snapB.ok}`);
    // info 3) 磁盘写入变更（模拟编辑已落盘）
    await ctx.rpc.workspace('fs:writeFile', [relA, `${nextA}\n`]);
    await ctx.rpc.workspace('fs:writeFile', [relB, `${nextB}\n`]);
    // info 4) A 文件接受 hunk（推进快照基线，不回写磁盘）
    const accept = await ctx.rpc.chat('agent:acceptFileHunk', [
      { threadId: ctx.thread, relPath: relA, chunk: buildChunk(relA, origA, nextA) },
    ]);
    ctx.assertH('H-ACCEPT-OK', accept.ok === true, JSON.stringify(accept));
    // info 5) B 文件撤销 hunk（逆补丁作用于磁盘，还原原始内容）
    const revert = await ctx.rpc.chat('agent:revertFileHunk', [
      { threadId: ctx.thread, chunk: buildChunk(relB, origB, nextB) },
    ]);
    ctx.assertH('H-REVERT-OK', revert.ok === true, JSON.stringify(revert));
    // info 6) 终态校验：A 保持变更、B 还原
    const fileA = await ctx.rpc.workspace('fs:readFile', [relA]);
    const fileB = await ctx.rpc.workspace('fs:readFile', [relB]);
    ctx.assertH('H-FINAL-A-CHANGED', fileA.ok === true && String(fileA.content ?? '').trim() === nextA, `a=${String(fileA.content ?? '').slice(0, 20)}`);
    ctx.assertH('H-FINAL-B-RESTORED', fileB.ok === true && String(fileB.content ?? '').trim() === origB, `b=${String(fileB.content ?? '').slice(0, 20)}`);
    // info 清理临时文件
    await ctx.rpc.workspace('fs:trashEntry', [relA]).catch(() => undefined);
    await ctx.rpc.workspace('fs:trashEntry', [relB]).catch(() => undefined);
    ctx.addCriteria('R1', '部分接受与单文件撤销的终态应与操作语义一致（A 保留变更、B 回到原始内容）');
    // info 评审转录：补齐 A/B 内容基线与两次 hunk 操作的实际回执，供评审直接核对终态
    const transcript = [
      `[user] 机械链路（无对话轮次）：A=${relA} 基线内容="${origA}"，磁盘改为="${nextA}"；B=${relB} 基线内容="${origB}"，磁盘改为="${nextB}"`,
      `[assistant] 执行 agent:acceptFileHunk(A, @@ -1 +1 @@ -${origA} +${nextA}) → ${JSON.stringify(accept)}`,
      `[assistant] 执行 agent:revertFileHunk(B, @@ -1 +1 @@ -${origB} +${nextB}) → ${JSON.stringify(revert)}`,
      `[assistant] 终态读回：A="${String(fileA.content ?? '').trim()}"（保留变更），B="${String(fileB.content ?? '').trim()}"（已还原原始内容）`,
    ].join('\n');
    return { transcript };
  },
});

/** W11-C06 改动后让模型自检 diff 并总结 */
const c06 = fz('W11-C06', {
  approve: 'APPROVE',
  timeoutMs: 600_000,
  async run(ctx) {
    // info 先做一次真实编辑（新增种子里尚不存在的函数，保证产生真实 diff）
    const edit = await ctx.sendAndWait(
      ctx.thread,
      { text: '给 src/util/format.ts 添加一个 formatCompactNumber 函数，把 1234567 这类大数转成 "1.2M" 这样的紧凑字符串' },
      { timeoutMs: 300_000 },
    );
    ctx.assertH('H-EDIT-SEND', edit.sendResp.ok === true, JSON.stringify(edit.sendResp.error ?? 'ok'));
    // info 再让模型自检并总结改动
    const review = await ctx.sendAndWait(
      ctx.thread,
      { text: '检查一下你刚才对 format.ts 的改动，把 diff 内容总结给我' },
      { timeoutMs: 300_000 },
    );
    ctx.assertH('H-REVIEW-SEND', review.sendResp.ok === true, JSON.stringify(review.sendResp.error ?? 'ok'));
    ctx.assertH('H-REVIEW-IDLE', review.idle.ok, review.idle.ok ? '空闲' : '超时');
    // info 总结中应引用真实改动符号
    const reply = ctx.lastText(review.messages);
    ctx.assertH('H-SUMMARY-MENTIONS-DIFF', reply.includes('formatCompactNumber'), `reply=${reply.slice(0, 120)}`);
    ctx.addCriteria('R1', '总结应与真实 diff 一致（提到 formatCompactNumber 及其行为），无夸大或编造的其他改动');
    return {};
  },
});

/** W11-C07 计划虚拟路径写入与读取（plan:save → writeFileRel → readFile） */
const c07 = ex('W11-C07', exemptPair(EXEMPT_REASON), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 1) 保存计划文件（无工作区根时落 plan 目录，保证虚拟路径可达）
    const save = await ctx.rpc.chat('plan:save', [
      { filename: 'stress-w11-c07.md', content: '# 压测计划\n\n- 一：读写校验' },
    ]);
    ctx.assertH('H-PLAN-SAVE', save.ok === true && typeof save.relPath === 'string', JSON.stringify(save));
    // info 2) 经虚拟路径回写修订版
    const relPath = String(save.relPath ?? '');
    const rewrite = await ctx.rpc.chat('plan:writeFileRel', [relPath, '# 压测计划 v2\n\n- 一：已更新']);
    ctx.assertH('H-PLAN-WRITE', rewrite.ok === true, JSON.stringify(rewrite));
    // info 3) 经虚拟路径读回校验
    const read = await ctx.rpc.chat('plan:readFile', [relPath]);
    ctx.assertH('H-PLAN-READ', read.ok === true && String(read.content ?? '').includes('v2'), `content=${String(read.content ?? '').slice(0, 40)}`);
    ctx.addCriteria('R1', '计划文件读写应成功且计划内容与代码文件边界清晰（不混入源码目录）');
    // info 无线程用例：以 RPC 实况作为评审转录
    const transcript = [
      '[user] （机械链路：计划虚拟路径读写）',
      `[assistant] save.relPath=${relPath} rewrite=${rewrite.ok} readHasV2=${String(read.content ?? '').includes('v2')}`,
    ].join('\n');
    return { transcript };
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W11',
  title: '计划、TODO 与变更评审',
  cases: [c05, c06, c07],
};
