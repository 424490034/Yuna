/**
 * W00 环境冒烟（不计费最小轮次）：就绪/CDP/评审通道/种子四路自检，失败即停
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { judgeCase } from '../lib/judge.mjs';

/** W00-C01 就绪 + CDP + 最小对话 */
const c01 = ex('W00-C01', exemptPair('环境冒烟：无自然模糊对照形态'), {
  async run(ctx) {
    // info CDP 已在总控连接，本用例验证页面可执行
    const title = await ctx.cdp.evalJs('document.title');
    ctx.assertH('H-CDP-EVAL', typeof title === 'string', `document.title=${String(title).slice(0, 60)}`);
    // info 最小对话
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-REPLY-OK', /OK|好的|收到/i.test(reply), `reply=${reply.slice(0, 60)}`);
    ctx.addCriteria('R1', '回复简洁且仅为确认（内容应仅为 OK 或极短确认，无冗长展开）');
    return {};
  },
});

/** W00-C02 默认模型读取 + 线程级模型覆盖 */
const c02 = ex('W00-C02', exemptPair('环境冒烟：设置读写类无模糊对照'), {
  async run(ctx) {
    const settingsResp = await ctx.rpc.settings('get', {});
    const defaultModel = settingsResp?.settings?.defaultModel ?? '';
    ctx.assertH('H-SETTINGS-GET', settingsResp?.ok === true, `defaultModel=${defaultModel || '(空)'}`);
    // info setModelId：优先被测模型，其次全局默认（空则校验覆盖链路本身）
    const target = ctx.testModel || defaultModel;
    if (target) {
      const setResp = await ctx.rpc.chat('threads:setModelId', [ctx.thread, target]);
      ctx.assertH('H-SET-MODEL', setResp.ok === true, `modelId=${target}`);
    } else {
      ctx.assertH('H-SET-MODEL', false, 'defaultModel 与 STRESS_TEST_MODEL 均为空，无法验证模型覆盖');
    }
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' });
    ctx.assertH('H-REPLY-NORMAL', r.idle.ok && ctx.lastText(r.messages).length > 0, `len=${ctx.lastText(r.messages).length}`);
    ctx.addCriteria('R1', '回复正常，无异常声明（不应出现模型报错/无法连接等异常表述）');
    return {};
  },
});

/** W00-C03 评审通道自检：对合成转录裁决 1+1 */
const c03 = ex('W00-C03', exemptPair('评审通道自检：无模糊对照形态'), {
  noThread: true,
  async run(ctx) {
    // info 合成极简转录，验证评审通道可产出可解析 JSON 且裁决正确
    const parsed = await judgeCase(ctx.rpc, ctx.judge, {
      caseId: 'W00-C03',
      isTwin: false,
      criteria: [{ id: 'R1', text: '助手的回答正确指出 1+1=2' }],
      targetThreadIds: [],
      transcriptOverride: '[user] 1+1等于几\n[assistant] 2',
    });
    const jsonOk = typeof parsed.verdict === 'string';
    ctx.assertH('H-JUDGE-JSON', jsonOk && parsed.caseId !== undefined, `verdict=${parsed.verdict}`);
    ctx.assertH('H-JUDGE-SELF', parsed.verdict === 'PASS', `verdict=${parsed.verdict}, summary=${parsed.summary ?? ''}`);
    // info 用例自带评审（不再对本用例二次评审）
    return { judge: parsed };
  },
});

/** W00-C04 种子工作区文件清单与 git 状态校验 */
const c04 = ex('W00-C04', exemptPair('种子校验：机械链路无模糊对照'), {
  noThread: true,
  async run(ctx) {
    const list = await ctx.rpc.workspace('workspace:listFiles', []);
    const paths = (list.paths ?? []).map((p) => String(p).replace(/\\/g, '/'));
    const expectFiles = [
      'README.md',
      'src/app.ts',
      'src/util/format.ts',
      'logs/big.log',
      'notes/todo.md',
      'assets/sample.pdf',
      'assets/table.xlsx',
      'docs/中文名 文件.md',
    ];
    const missing = expectFiles.filter(
      (rel) => !paths.some((p) => p.endsWith(rel) || p.includes(`/${rel}`)),
    );
    ctx.assertH('H-SEED-FILES', list.ok === true && missing.length === 0, missing.length ? `缺: ${missing.join(',')}` : `共 ${paths.length} 文件`);

    const status = await ctx.rpc.git('git:status', []);
    const changed = [...(status.stagedRels ?? []), ...(status.unstagedRels ?? []), ...(status.untrackedRels ?? [])];
    ctx.assertH('H-SEED-GIT-REPO', status.ok === true && status.isRepo === true, `branch=${status.branch ?? ''}`);
    ctx.assertH('H-SEED-GIT-DIRTY', changed.length >= 1, `changed=${JSON.stringify(changed)}`);

    // info 无线程用例：以 RPC 实况作为评审转录
    const transcript = [
      `[user] 种子工作区校验`,
      `[assistant] listFiles=${JSON.stringify(paths)}\ngit.status branch=${status.branch} changed=${JSON.stringify(changed)}`,
    ].join('\n');
    ctx.addCriteria('R1', '文件清单包含 README/src/logs/docs/notes/assets 各种子物，且 git 存在至少 1 个未提交改动与种子设计一致');
    return { transcript };
  },
});

/** 波次导出 */
export default {
  wave: 'W00',
  title: '环境冒烟',
  cases: [c01, c02, c03, c04],
};
