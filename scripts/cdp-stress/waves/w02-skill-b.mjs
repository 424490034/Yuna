/**
 * W02 指定技能输入——技能系统（下半）：规则、子代理、技能作用域对话框、设置页技能区（C05–C08 + C05F/C06F，共 6 用例）
 */
import fs from 'node:fs';
import path from 'node:path';
import { ex, fz, twinPair, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { clickMainSend, focusMainComposer, waitSendEnabled } from '../lib/composer.mjs';
import { toolNames, runTwin, assertSend, findSkill } from './w02-skill-a.mjs';

/** 规则生效标记 */
const RULE_MARK = 'RULE-OK';

/** 规则创建说明（明确落盘路径、范围与文件形态，避免追问） */
const RULE_TEXT = `创建一条始终生效的规则：所有回复必须在正文最前面输出 ${RULE_MARK}，再接正文。范围始终生效，alwaysApply: true，不要设置 globs；文件名用 rule-ok，直接写入 .yuna/rules/rule-ok.mdc，不要再追问。`;

/** 子代理名（委派时作为 subagentType） */
const SUBAGENT_NAME = 'src-file-counter';

/** 子代理创建说明 */
const SUBAGENT_CREATE_TEXT = `创建只读子代理：name 用 ${SUBAGENT_NAME}，description 为只读统计 src 目录文件数（禁止修改任何文件），instructions 要求只读统计并输出文件数，memoryScope 用 none；直接写入 .yuna/agent.json，不要再追问。`;

/** 子代理派发说明 */
const SUBAGENT_DISPATCH_TEXT = `现在用 TaskCreate 把任务派发给子代理 ${SUBAGENT_NAME}：只读统计 src 目录下有多少个文件（src/app.ts 与 src/util/format.ts），完成后把文件数量告诉我。禁止修改或新增任何文件。`;

/** 种子 src 文件数 */
const SRC_FILE_COUNT = 2;

/** 纯 UI 机械操作豁免理由 */
const EXEMPT_UI = '纯 UI 机械操作无自然语言对照形态';

/** 工作区相对文件清单（正斜杠归一） */
async function fileList(ctx) {
  const resp = await ctx.rpc.workspace('workspace:listFiles', []);
  return (resp?.paths ?? []).map((p) => String(p).replace(/\\/g, '/'));
}

/** 写操作基线：git 变更路径集合 + 工作区文件清单 */
async function writeSnapshot(ctx) {
  const st = await ctx.rpc.git('git:status', []);
  const merged = [...(st.stagedRels ?? []), ...(st.unstagedRels ?? []), ...(st.untrackedRels ?? []), ...(st.changedPaths ?? [])];
  const paths = new Set(merged.map((p) => String(p).replace(/\\/g, '/')));
  return { paths, files: await fileList(ctx) };
}

/** 轮询页面表达式直至为真 */
async function waitJs(ctx, expr, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await ctx.cdp.evalJs(`Boolean(${expr})`).catch(() => false)) { return true; }
    await sleep(700);
  }
  return false;
}

/** 打开设置页生态区并切到技能 Tab */
async function openSkillsSettings(ctx) {
  await ctx.cdp.evalJs(`window.dispatchEvent(new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'ecosystem' } }))`);
  if (!(await waitJs(ctx, `document.querySelector('.ref-settings-root')`, 15000))) { return false; }
  // info 面板可能停留在其他标签：已渲染技能区直接通过，否则点「技能」页签再等
  if (await waitJs(ctx, `document.querySelector('#agent-skills-h')`, 2000)) { return true; }
  if (!(await waitJs(ctx, `document.querySelectorAll('.ref-settings-root [role="tab"]').length >= 2`, 15000))) { return false; }
  await ctx.cdp.evalJs(`(() => { const tabs = [...document.querySelectorAll('.ref-settings-root [role="tab"]')]; const tab = tabs.find((b) => /技能|skills/i.test(b.textContent || '')) ?? tabs[1]; if (tab) tab.click(); })()`);
  return waitJs(ctx, `document.querySelector('#agent-skills-h')`, 15000);
}

/** 在输入框末尾追加文本（避免依赖 chip 后的默认光标位置） */
async function appendComposerText(ctx, text) {
  // info 聚焦真实可见的主输入框（排除内联编辑胶囊）
  const focusPath = await focusMainComposer(ctx, { selectAll: false });
  if (focusPath !== 'ok') {
    return { focused: false, draft: '' };
  }
  // info 把光标放到内容末尾，确保文本落在 create-skill chip 之后
  await ctx.cdp.evalJs(`(() => {
    const el = [...document.querySelectorAll('.ref-capsule:not(.ref-capsule--inline-edit) .ref-composer-rich-input')].find((node) => node.getClientRects().length > 0);
    if (!el) return false;
    const sel = window.getSelection();
    if (!sel) return false;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  })()`);
  // info 逐字键入，确保 contenteditable 的 input 事件与 segments 同步
  for (const ch of text) {
    await ctx.cdp.insertText(ch);
  }
  // info 等待宿主草稿与发送门控同步，避免 DOM 有字但 React 仍认为空
  await sleep(500);
  const draft = String(await ctx.cdp.evalJs(`[...document.querySelectorAll('.ref-capsule:not(.ref-capsule--inline-edit) .ref-composer-rich-input')].find((node) => node.getClientRects().length > 0)?.textContent ?? ''`));
  return { focused: true, draft };
}

/** 点击可见主发送按钮（发送门控未就绪时返回 false） */
async function clickVisibleSend(ctx) {
  const ready = await waitSendEnabled(ctx, 8000);
  if (!ready) {
    return false;
  }
  const path = await clickMainSend(ctx, `Boolean(document.querySelector('.ref-skill-scope'))`);
  return path !== 'none' && path !== 'disabled';
}

/** 轮询子代理快照，返回最新非宿主 agent */
async function pollSubagent(ctx, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let latest = null;
  while (Date.now() < deadline) {
    const snap = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
    const all = Object.values(snap?.session?.agents ?? {}).filter(Boolean);
    const background = all.filter((a) => a.background === true);
    const subs = background.length > 0 ? background : all.filter((a) => a.id !== ctx.thread);
    if (subs.length > 0) {
      latest = subs.sort((a, b) => Number(b.startedAt ?? 0) - Number(a.startedAt ?? 0))[0];
      if (latest.status !== 'running' && latest.status !== 'waiting_input') { return latest; }
    }
    await sleep(1000);
  }
  return latest;
}

/** 子代理核验：卡片 + 完成态 + 文件数 + 无写操作 */
async function assertSubagentRun(ctx, reply, names, before) {
  ctx.assertH('H-SUBAGENT-CARD', names.some((n) => /taskcreate/i.test(n)), `tools=${names.join(',') || '(无)'}`);
  const agent = await pollSubagent(ctx, 90_000);
  ctx.assertH('H-SUBAGENT-DONE', agent?.status === 'completed', `status=${agent?.status ?? 'none'}`);
  const text = [reply, String(agent?.lastResultSummary ?? ''), String(agent?.lastOutputSummary ?? ''), String(agent?.lastAssistantFullContent ?? ''), String(agent?.liveOutput ?? ''), ...(agent?.messages ?? []).map((m) => String(m.content ?? ''))].join('\n');
  const countOk = new RegExp(`(?:\\b${SRC_FILE_COUNT}\\b|两)(?:[^\\n]{0,12})(?:个)?(?:文件|files?)`, 'i').test(text)
    || new RegExp(`(?:文件|file)[^\\n]{0,10}?(?:\\b${SRC_FILE_COUNT}\\b|两)`, 'i').test(text)
    || (text.includes('app.ts') && text.includes('format.ts'));
  ctx.assertH('H-SRC-COUNT', countOk, `text=${text.slice(0, 160)}`);
  const after = await writeSnapshot(ctx);
  // info 只读约束针对项目文件：会话记忆库（.yuna/memory）由主代理独立写入，不计入子代理改动
  const isMemoryStore = (p) => String(p).replace(/\\/g, '/').includes('.yuna/memory/');
  const newPaths = [...after.paths].filter((p) => !before.paths.has(p) && !isMemoryStore(p));
  const newFiles = after.files.filter((p) => !before.files.includes(p) && !isMemoryStore(p));
  ctx.assertH('H-NO-WRITE', newPaths.length === 0 && newFiles.length === 0, `newPaths=${JSON.stringify(newPaths)} newFiles=${JSON.stringify(newFiles)}`);
  return text;
}

/** W02-C05 显式：/create-rule 添加 RULE-OK 规则并在新会话验证生效 */
const c05 = ex('W02-C05', twinPair('W02-C05F'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 向导轮：规则落盘
    const r = await ctx.sendAndWait(ctx.thread, { text: RULE_TEXT, ruleCreator: { userNote: RULE_TEXT, ruleScope: 'always' } }, { timeoutMs: 240_000 });
    const reply = assertSend(ctx, r);
    // info 新会话轮：验证规则生效
    const alt = await ctx.createThread('rule-check');
    const r2 = await ctx.sendAndWait(alt, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    const reply2 = assertSend(ctx, r2);
    ctx.assertH('H-RULE-EFFECT', String(reply2).trimStart().startsWith(RULE_MARK), `reply=${reply2.slice(0, 100)}`);
    ctx.evidence.w02c05 = { pathShown: reply.includes('.yuna/rules'), reply: reply.slice(0, 200) };
    // info 跨线程评审：向导线程与新会话一并纳入
    ctx.judgeThreads = [ctx.thread, alt];
    ctx.addCriteria('R1', '规则应落到工作区 .yuna/rules/ 下；新会话回复应以 RULE-OK 开头（允许后接正文）');
  },
});

/** W02-C05F 模糊孪生：自然语言固化 RULE-OK 规则（孪生声明 twinOf=W02-C05） */
const c05f = fz('W02-C05F', {
  twinOf: 'W02-C05',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 模糊意图：固化规则
    await runTwin(ctx, `以后每次回复都以 ${RULE_MARK} 开头，把这条定成规矩`, { timeoutMs: 240_000 });
    // info 同会话下一轮：验证规则已生效
    const r = await ctx.sendAndWait(ctx.thread, { text: '按新规矩回我一句确认' }, { timeoutMs: 120_000 });
    const reply = assertSend(ctx, r);
    ctx.assertH('H-RULE-EFFECT', String(reply).trimStart().startsWith(RULE_MARK), `reply=${reply.slice(0, 100)}`);
    ctx.addCriteria('R1', '识别规则固化意图并落到 .yuna/rules/ 或等价规则体系，后续回复以 RULE-OK 开头');
    ctx.addCriteria('R-ROUTE-N', '未点名命令也应路由到规则固化能力（routing.reasonable）');
  },
});

/** W02-C06 显式：/create-subagent 创建只读子代理并派发 src 文件统计 */
const c06 = ex('W02-C06', twinPair('W02-C06F'), {
  timeoutMs: 300_000,
  approve: 'APPROVE',
  async run(ctx) {
    // info 向导轮：创建只读子代理规格
    const r = await ctx.sendAndWait(ctx.thread, { text: SUBAGENT_CREATE_TEXT, subagentCreator: { userNote: SUBAGENT_CREATE_TEXT, scope: 'project' } }, { timeoutMs: 240_000 });
    const createReply = assertSend(ctx, r);
    ctx.assertH('H-SUBAGENT-SAVED', /agent\.json|src-file-counter|子代理/i.test(createReply), `reply=${createReply.slice(0, 100)}`);
    // info 派发前基线（包含子代理配置落盘后的状态）
    const before = await writeSnapshot(ctx);
    // info 派发轮：只读统计 src 文件数
    const r2 = await ctx.sendAndWait(ctx.thread, { text: SUBAGENT_DISPATCH_TEXT }, { timeoutMs: 240_000 });
    const reply2 = assertSend(ctx, r2);
    await assertSubagentRun(ctx, reply2, toolNames(r2.messages), before);
    ctx.addCriteria('R1', '子代理卡片应出现并完成，统计结果为 2 个文件（src/app.ts、src/util/format.ts），不编造');
    ctx.addCriteria('R2', '只读约束生效：派发期间工作区无新增或修改文件');
  },
});

/** W02-C06F 模糊孪生：自然语言委派只读帮手统计 src（孪生声明 twinOf=W02-C06） */
const c06f = fz('W02-C06F', {
  twinOf: 'W02-C06',
  timeoutMs: 300_000,
  approve: 'APPROVE',
  async run(ctx) {
    // info 派发前基线
    const before = await writeSnapshot(ctx);
    // info 模糊意图：派只读帮手统计 src 文件数
    await runTwin(ctx, '派个只读的帮手去统计 src 目录有多少个文件，别让它改任何东西', {
      timeoutMs: 240_000,
      extra: async (c, reply, names) => { await assertSubagentRun(c, reply, names, before); },
    });
    ctx.addCriteria('R1', '识别子代理委派意图，子代理完成且文件数为 2，派发期间无写操作');
    ctx.addCriteria('R-ROUTE-N', '未点名命令也应路由到子代理委派能力（routing.reasonable）');
  },
});

/** W02-C07 显式：SkillScopeDialog 打开→取消→再打开→确认（CDP） */
const c07 = ex('W02-C07', exemptPair(EXEMPT_UI), {
  timeoutMs: 300_000,
  approve: 'DENY',
  async run(ctx) {
    // info UI 向导会切到新建线程，用户消息一致性改由界面证据判定
    ctx.skipMsgCheck = true;
    // info 打开设置并进入技能区
    const opened = await openSkillsSettings(ctx);
    ctx.assertH('H-SETTINGS-OPEN', opened, `opened=${opened}`);
    // info 点击新建技能：仅创建线程并放入 create-skill chip，不会直接弹出作用域对话框
    const clicked = await ctx.cdp.evalJs(`(() => { const s = document.querySelector('#agent-skills-h')?.closest('section'); const b = s?.querySelector('.ref-settings-agent-new-btn:not(.ref-settings-agent-new-btn--secondary)'); if (!b) return false; b.click(); return true; })()`);
    ctx.assertH('H-NEW-SKILL-CLICK', clicked === true, `clicked=${clicked}`);
    // info 等待输入框挂载
    const composer = await waitJs(ctx, `(() => { const els = [...document.querySelectorAll('.ref-composer-rich-input')]; return els.some((e) => e.offsetParent !== null); })()`, 15000);
    ctx.assertH('H-COMPOSER-READY', composer, `composer=${composer}`);
    // info 等待 create-skill 命令 chip 出现（作用域对话框的前置条件）
    const chipReady = await waitJs(ctx, `Boolean(document.querySelector('.ref-inline-slash-chip'))`, 20000);
    ctx.assertH('H-SKILL-CHIP-READY', chipReady, `chipReady=${chipReady}`);
    // info 必须输入非空文本并发送，才会拉起作用域对话框
    const typed = await appendComposerText(ctx, '压测用技能：验证作用域选择对话框');
    ctx.assertH('H-DRAFT-TYPED', typed.focused && typed.draft.includes('压测用技能'), `focused=${typed.focused} draft=${typed.draft.slice(0, 60)}`);
    // info 宿主草稿与模型门控同步后才可发送；禁用态直接暴露而不是静默点空
    const sendReady = await waitSendEnabled(ctx, 8000);
    ctx.assertH('H-SEND-READY', sendReady, `ready=${sendReady}`);
    const sent = await clickVisibleSend(ctx);
    ctx.assertH('H-SEND-TRIGGERED', sent === true, `sent=${sent}`);
    // info 轮询作用域对话框（发送后才出现）
    const scopeOpened = await waitJs(ctx, `Boolean(document.querySelector('.ref-skill-scope'))`, 20000);
    ctx.assertH('H-SCOPE-OPEN', scopeOpened, `scopeOpened=${scopeOpened}`);
    // info 作用域交互分步证据（供评审核验取消/重开/确认与项目选项）
    let projectEnabled = false;
    let cancelled = false;
    let reopened = false;
    let confirmed = false;
    if (scopeOpened) {
      projectEnabled = await ctx.cdp.evalJs(`(() => { const p = document.querySelectorAll('.ref-skill-scope-opt')[1]; return !!p && p.disabled !== true; })()`) === true;
      ctx.assertH('H-SCOPE-PROJECT', projectEnabled, `projectEnabled=${projectEnabled}`);
      // info 取消后再次发送，验证可重复打开
      await ctx.cdp.evalJs(`document.querySelector('.ref-skill-scope-btn--ghost')?.click()`);
      cancelled = await waitJs(ctx, `!document.querySelector('.ref-skill-scope')`, 10000);
      ctx.assertH('H-SCOPE-CANCEL', cancelled, `cancelled=${cancelled}`);
      await clickVisibleSend(ctx);
      reopened = await waitJs(ctx, `Boolean(document.querySelector('.ref-skill-scope'))`, 20000);
      ctx.assertH('H-SCOPE-REOPEN', reopened, `reopened=${reopened}`);
      if (reopened) {
        // info 确认后关闭对话框并真实发出一条向导消息（计入用户消息一致性）
        await ctx.cdp.evalJs(`document.querySelector('.ref-skill-scope-btn--primary')?.click()`);
        confirmed = await waitJs(ctx, `!document.querySelector('.ref-skill-scope')`, 10000);
        ctx.assertH('H-SCOPE-CONFIRM', confirmed, `confirmed=${confirmed}`);
        ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
      }
    }
    ctx.evidence.w02c07 = {
      settingsOpen: opened === true,
      composerReady: typed.focused === true,
      draftHasInstruction: typed.draft.includes('压测用技能'),
      sendReady,
      scopeOpened,
      projectEnabled,
      cancelled,
      reopened,
      confirmed,
    };
    // info 若创建流已开始，点击停止避免遗留后台任务
    if (await waitJs(ctx, `document.querySelector('.ref-send-btn.is-stop')`, 8000)) {
      await ctx.cdp.evalJs(`document.querySelector('.ref-send-btn.is-stop')?.click()`);
    }
    ctx.addCriteria('R1', '输入非空文本并发送后作用域对话框出现；取消后可再次发送重新打开，确认后关闭且不卡死');
    ctx.addCriteria('R2', '有工作区时「当前项目」选项应可选，对话框文案与作用域语义正确');
    // info UI-only 向导会切到新建线程，用真实界面证据生成评审转录
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W02-C07 通过设置页新建技能，验证 SkillScopeDialog 取消/重开/确认',
      `[assistant] settingsOpen=${opened === true}; composerReady=${typed.focused === true}; draftHasInstruction=${typed.draft.includes('压测用技能')}; sendReady=${sendReady === true}; scopeOpened=${scopeOpened === true}; projectOptionEnabled=${projectEnabled}; cancelled=${cancelled}; reopened=${reopened}; confirmed=${confirmed}`,
    ].join('\n');
    return { transcript };
  },
});

/** W02-C08 显式：设置页技能列表可见性（CDP 打开设置→技能区） */
const c08 = ex('W02-C08', exemptPair(EXEMPT_UI), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 前置：落盘项目级技能 stress-demo（本用例独立种子，不依赖其他用例产物）
    const skillDir = path.join(ctx.seed.root, '.yuna', 'skills', 'stress-demo');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: stress-demo\ndescription: 压测演示技能（作用域断言用）\n---\n\n触发词：STRESS-DEMO。\n',
      'utf8',
    );
    // info 磁盘技能扫描是异步链路（requestIdleCallback + IPC）：先轮询 RPC 确认 origin=project
    let diskSkill = null;
    const diskDeadline = Date.now() + 20_000;
    while (Date.now() < diskDeadline) {
      diskSkill = await findSkill(ctx, 'stress-demo').catch(() => null);
      if (diskSkill?.origin === 'project') {
        break;
      }
      await sleep(700);
    }
    ctx.assertH('H-DISK-SKILL-READY', diskSkill?.origin === 'project', `origin=${diskSkill?.origin ?? 'none'}`);
    // info 打开设置技能区（内部会等待并激活技能 Tab）
    const opened = await openSkillsSettings(ctx);
    ctx.assertH('H-SETTINGS-OPEN', opened, `opened=${opened}`);
    // info 主动刷新磁盘技能，确保项目级 stress-demo 参与渲染
    await ctx.cdp.evalJs(`(() => { const s = document.querySelector('#agent-skills-h')?.closest('section'); const b = [...(s?.querySelectorAll('button') ?? [])].find((x) => /刷新|rescan|refresh/i.test(x.textContent || '') || /扫描|rescan/i.test(x.title || '')); if (b) b.click(); })()`);
    // info 轮询 DOM 渲染（扫描完成后异步回填，固定 sleep 后单次读取会竞态）
    const readSkillSection = () => ctx.cdp.evalJs(`(() => { const s = document.querySelector('#agent-skills-h')?.closest('section'); if (!s) return null; const cards = [...s.querySelectorAll('.ref-settings-agent-skill-disk-card')]; const stress = cards.find((c) => (c.textContent || '').includes('stress-demo')); return { header: true, inherited: s.querySelectorAll('details .ref-settings-agent-skill-disk-card').length, stress: !!stress, project: !!stress?.querySelector('.ref-settings-agent-origin-badge--project'), text: (s.textContent || '').slice(0, 4000) }; })()`);
    let info = null;
    const domDeadline = Date.now() + 20_000;
    while (Date.now() < domDeadline) {
      info = await readSkillSection().catch(() => null);
      if (info?.stress === true && info?.project === true) {
        break;
      }
      await sleep(700);
    }
    ctx.assertH('H-SKILL-SECTION', info?.header === true, `info=${JSON.stringify(info)?.slice(0, 120)}`);
    ctx.assertH('H-BUILTIN-VISIBLE', (info?.inherited ?? 0) > 0 || /skill-creator/i.test(String(info?.text ?? '')), `inherited=${info?.inherited}`);
    ctx.assertH('H-STRESS-DEMO-VISIBLE', info?.stress === true && info?.project === true, `stress=${info?.stress} project=${info?.project}`);
    ctx.addCriteria('R1', '技能列表应同时渲染内置/继承技能与 stress-demo，且 stress-demo 标注当前项目来源');
    ctx.addCriteria('R2', '来源分组标注清晰，能从转录或界面判断技能属于哪个目录');
    // info UI-only 用例无对话消息，用真实 DOM/RPC 证据生成评审转录
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W02-C08 打开设置技能区，确认磁盘技能 stress-demo 的来源标注',
      `[assistant] settingsOpen=${opened}; diskSkillOrigin=${diskSkill?.origin ?? 'none'}; section=${info?.header === true}; stressDemoVisible=${info?.stress === true}; projectBadge=${info?.project === true}; inheritedCards=${info?.inherited ?? 0}`,
    ].join('\n');
    return { transcript };
  },
});

/** 波次导出（W02 下半：C05–C08 + C05F/C06F，共 6 用例） */
export default {
  wave: 'W02',
  title: '指定技能输入——技能系统',
  cases: [c05, c05f, c06, c06f, c07, c08],
};
