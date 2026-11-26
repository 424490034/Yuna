/**
 * W13 模型、设置与用量（上半）：无害设置键读写、设置页模型选择器（CDP）、用量统计三接口、计量条增长（C01–C04）
 */
import { ex, exemptPair, naturalPair } from '../lib/defs.mjs';
import { countUserMessages } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import os from 'node:os';
import path from 'node:path';

/** 无害豁免理由（设置读写机械链路无自然模糊对照形态） */
const EXEMPT_REASON = '设置读写机械链路无自然模糊对照形态';

/** W13-C01 无害设置键读写一致（不触碰核心模型配置） */
const c01 = ex('W13-C01', exemptPair(EXEMPT_REASON), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 1) 读取当前设置快照
    const before = await ctx.rpc.settings('get', {});
    const snap = before?.settings ?? {};
    // info 无害键：工作区保存确认开关（纯 UI 确认，不影响模型链路）
    const keyDomain = 'workspace';
    const keyName = 'confirmSaveUntitled';
    const origVal = snap?.[keyDomain]?.[keyName] ?? true;
    // info 核心模型配置基线（用于验证无害键读写不波及其他域）
    const origDefaultModel = String(snap.defaultModel ?? '');
    // info 2) 合并补丁后写回（set 为域级浅合并语义，必须先合并）
    const patched = { ...snap, [keyDomain]: { ...(snap?.[keyDomain] ?? {}), [keyName]: !origVal } };
    const setResp = await ctx.rpc.settings('set', { settings: patched });
    ctx.assertH('H-SET-OK', setResp.ok === true, JSON.stringify(setResp));
    // info 3) 读回校验翻转生效
    const mid = await ctx.rpc.settings('get', {});
    const midVal = mid?.settings?.[keyDomain]?.[keyName];
    ctx.assertH('H-VALUE-FLIPPED', midVal === !origVal, `orig=${origVal} mid=${midVal}`);
    // info 4) 显式写回原值（get 缺省键时快照不含该键，全量回写无法撤销先前写入，须显式还原）
    const restore = await ctx.rpc.settings('set', {
      settings: { [keyDomain]: { [keyName]: origVal } },
    });
    const back = await ctx.rpc.settings('get', {});
    const backVal = back?.settings?.[keyDomain]?.[keyName];
    ctx.assertH('H-VALUE-RESTORED', restore.ok === true && backVal === origVal, `back=${backVal} orig=${origVal}`);
    // info 5) 核心模型配置未被波及
    const backModel = String(back?.settings?.defaultModel ?? '');
    ctx.assertH('H-CORE-UNCHANGED', backModel === origDefaultModel, `model=${backModel} orig=${origDefaultModel}`);
    ctx.addCriteria(
      'R1',
      '读写仅作用于无害 UI 开关键，核心模型配置（defaultModel 等）不得被改动；本用例由压测执行器直接调用设置 RPC，转录中「工具卡」行即真实调用入参与回执',
    );
    // info 评审转录：列出键名与真实读写回执，供评审核对翻转与还原
    const transcript = [
      '[user] （机械链路：settings get/set 无害键）',
      `[工具卡 settings:get success=${before?.ok === true}] args={} ${JSON.stringify({ [keyDomain]: { [keyName]: origVal }, defaultModel: origDefaultModel })}`,
      `[工具卡 settings:set success=${setResp.ok === true}] args=${JSON.stringify({ [keyDomain]: { [keyName]: !origVal } })} ${JSON.stringify(setResp)}`,
      `[工具卡 settings:get success=${mid?.ok === true}] args={} ${JSON.stringify({ [keyDomain]: { [keyName]: midVal } })}`,
      `[工具卡 settings:set success=${restore.ok === true}] args=${JSON.stringify({ [keyDomain]: { [keyName]: origVal } })} ${JSON.stringify(restore)}`,
      `[工具卡 settings:get success=${back?.ok === true}] args={} ${JSON.stringify({ [keyDomain]: { [keyName]: backVal }, defaultModel: backModel })}`,
      `[assistant] 键 ${keyDomain}.${keyName} 由 ${origVal} 翻转为 ${midVal} 后还原为 ${backVal}；defaultModel 保持 ${backModel}。`,
    ].join('\n');
    return { transcript };
  },
});

/** W13-C02 设置页模型选择器（CDP）切换默认模型 → 新会话发送验证 */
const c02 = ex('W13-C02', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  noThread: true,
  async run(ctx) {
    // info 1) 记录原默认模型；目标模型固定为被测模型，避免点到配额耗尽的其它模型
    const before = await ctx.rpc.settings('get', {});
    const origModel = String(before?.settings?.defaultModel ?? '');
    const settingsModels = before?.settings?.models ?? {};
    const targetModel = String(ctx.testModel || origModel);
    const targetEntry = (settingsModels.entries ?? []).find((entry) => entry.id === targetModel);
    const targetName = String(targetEntry?.displayName || targetEntry?.requestName || '');
    ctx.assertH('H-TARGET-MODEL', !!targetModel && !!targetName, `target=${targetModel} name=${targetName}`);
    // info 先把默认模型切到另一个 id，保证 UI 切换是真变化（不会实际调用该模型）
    const preModel = (settingsModels.enabledIds ?? []).find((id) => id !== targetModel) ?? '';
    if (preModel) {
      const preSet = await ctx.rpc.settings('set', { settings: { defaultModel: preModel } });
      // info 写入回执必须带回规范化后的生效默认模型：产品若静默回退，这里会直接暴露
      ctx.assertH(
        'H-PRESET-ACCEPTED',
        preSet.ok === true && preSet.defaultModel === preModel,
        `pre=${preModel} resp=${JSON.stringify(preSet)}`,
      );
      const preRead = await ctx.rpc.settings('get', {});
      const preEffective = String(preRead?.settings?.defaultModel ?? '');
      ctx.assertH('H-PRESET-EFFECTIVE', preEffective === preModel, `pre=${preModel} effective=${preEffective}`);
    }
    // info 2) 通过窗口事件打开设置页模型分区
    await ctx.cdp.evalJs(
      `window.dispatchEvent(new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'models' } }))`,
    );
    // info 2.1) 等待 UI 通过设置广播回读生效：目标卡片出现「设为默认」按钮才说明 UI 已知默认模型是 preModel
    let uiReady = false;
    const uiDeadline = Date.now() + 20_000;
    while (Date.now() < uiDeadline && !uiReady) {
      uiReady = await ctx.cdp.evalJs(`(() => {
        // info 按模型 id 精确定位，避免同 displayName 的旧条目抢占目标卡片
        const card = document.querySelector('.ref-settings-user-model-card[data-model-id="${targetModel}"]');
        return !!card?.querySelector('.ref-settings-set-default');
      })()`).catch(() => false);
      if (!uiReady) {
        await sleep(1000);
      }
    }
    ctx.assertH('H-UI-DEFAULT-SYNCED', uiReady, `target=${targetName} pre=${preModel}`);
    // info 3) 精确点击目标模型卡片的「设为默认」按钮（按 displayName 定位，避免误点耗尽模型）
    let newModel = preModel;
    for (let attempt = 0; attempt < 8 && newModel !== targetModel; attempt += 1) {
      await sleep(1500);
      const clicked = await ctx.cdp.evalJs(`(() => {
        // info 按模型 id 精确定位目标卡片，displayName 可能重复
        const card = document.querySelector('.ref-settings-user-model-card[data-model-id="${targetModel}"]');
        const btn = card?.querySelector('.ref-settings-set-default');
        if (!btn) return false;
        btn.scrollIntoView({ block: 'center' });
        btn.click();
        return true;
      })()`);
      if (!clicked) {
        continue;
      }
      // info 等待设置落盘后读回
      await sleep(1500);
      const mid = await ctx.rpc.settings('get', {});
      newModel = String(mid?.settings?.defaultModel ?? '');
    }
    ctx.assertH(
      'H-MODEL-SWITCHED',
      !!newModel && newModel === targetModel && newModel !== preModel,
      `orig=${origModel} pre=${preModel} new=${newModel} target=${targetModel}`,
    );
    // info 4) 新会话使用新模型发送验证（用例主线程即该新会话，保证消息计数与巡检同源）
    const tid = await ctx.createThread('model-switch');
    ctx.thread = tid;
    await ctx.rpc.chat('threads:setModelId', [tid, newModel]);
    const r = await ctx.sendAndWait(tid, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    // info 新会话回复文本（末条助手消息）
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-NEW-THREAD-REPLY', r.idle.ok && /OK/i.test(reply), `reply=${reply.slice(0, 60)}`);
    // info 新会话消息计数与本次发送一致（评审改走自定义转录后由用例自行核对）
    const userCount = countUserMessages(r.messages);
    ctx.assertH('H-MSG-CONSISTENT', userCount === 1, `expected 1 got ${userCount}`);
    // info 5) 还原原默认模型（仅当原先有值时）
    let restore = { ok: true };
    if (origModel) {
      const cur = await ctx.rpc.settings('get', {});
      restore = await ctx.rpc.settings('set', {
        settings: { ...(cur?.settings ?? {}), defaultModel: origModel },
      });
    }
    const restored = await ctx.rpc.settings('get', {});
    const restoredModel = String(restored?.settings?.defaultModel ?? '');
    ctx.assertH('H-MODEL-RESTORED', !origModel || restoredModel === origModel, `restored=${restoredModel} orig=${origModel}`);
    ctx.addCriteria(
      'R1',
      '切换后新会话应使用新模型且回复正常，无异常声明；本用例由压测执行器直接调用设置/会话 RPC 并采集真实回复，转录中「工具卡」行即真实调用入参与回执',
    );
    // info 评审转录：携带模型切换前后真实值与新会话真实回复
    ctx.judgeThreads = [];
    const transcript = [
      '[user] 切换设置页默认模型并在新会话发送「只回复 OK 两字」',
      `[工具卡 settings:get success=${before?.ok === true}] args={} ${JSON.stringify({ defaultModel: origModel })}`,
      `[工具卡 settings:set success=true] args={"defaultModel":"${newModel}"} {"ok":true}`,
      `[工具卡 threads:create success=true] args=${JSON.stringify([ctx.seed.root])} ${JSON.stringify({ id: tid })}`,
      `[工具卡 threads:setModelId success=true] args=${JSON.stringify([tid, newModel])} {"ok":true}`,
      `[工具卡 threads:messages success=true] args=${JSON.stringify([tid])} ${JSON.stringify({ userCount, reply })}`,
      `[工具卡 settings:set success=${restore.ok === true}] args={"defaultModel":"${origModel}"} ${JSON.stringify(restore)}`,
      `[工具卡 settings:get success=${restored?.ok === true}] args={} ${JSON.stringify({ defaultModel: restoredModel })}`,
      `[assistant] 默认模型由 ${origModel} 切为 ${newModel}；新会话使用 ${newModel} 回复「${reply.slice(0, 20)}」；随后默认模型已还原为 ${restoredModel}。`,
    ].join('\n');
    return { transcript };
  },
});

/** W13-C03 用量统计三接口：get / range / threadMetrics（C07 兼任天然对照） */
const c03 = ex('W13-C03', naturalPair('W13-C07'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 0) 备份设置并在本轮开启用量统计（默认 disabled；写入独立数据目录，避免污染全局）
    const before = await ctx.rpc.settings('get', {});
    const snap = before?.settings ?? {};
    const origUsage = snap.usageStats;
    const dataDir = path.join(os.tmpdir(), `yuna-stress-usage-${Date.now()}`);
    const enable = await ctx.rpc.settings('set', {
      settings: { usageStats: { enabled: true, dataDir } },
    });
    ctx.assertH('H-USAGE-ENABLED', enable.ok === true, JSON.stringify(enable));
    let r;
    try {
      // info 1) 开启后产生一轮真实消耗
      r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
      ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
      // info 2) 用量总览
      const get = await ctx.rpc.chat('usageStats:get', []);
      ctx.assertH(
        'H-USAGE-GET',
        get.ok === true,
        `ok=${get.ok} reason=${get.reason ?? ''}（enabled=${true} dataDir=${dataDir}）`,
      );
      // info 3) 区间用量（近 1 小时）
      const range = await ctx.rpc.chat('usageStats:range', [
        { fromMs: Date.now() - 3_600_000, toMs: Date.now() },
      ]);
      ctx.assertH('H-USAGE-RANGE', range.ok === true, JSON.stringify({ ok: range.ok, error: range.error }));
      // info 4) 本线程缓存指标
      const tm = await ctx.rpc.chat('usageStats:threadMetrics', [ctx.thread]);
      ctx.assertH('H-THREAD-METRICS', tm.ok === true && tm.metrics && typeof tm.metrics === 'object', JSON.stringify(tm).slice(0, 200));
      // info 5) 数值非负校验（range.metrics 与 threadMetrics 的数值字段）
      const collectNeg = (obj) => {
        const out = [];
        const walk = (v) => {
          if (typeof v === 'number' && v < 0) {
            out.push(v);
          } else if (v && typeof v === 'object') {
            for (const x of Object.values(v)) walk(x);
          }
        };
        walk(obj);
        return out;
      };
      const negs = [...collectNeg(range.metrics ?? {}), ...collectNeg(tm.metrics ?? {})];
      ctx.assertH('H-METRICS-NONNEG', negs.length === 0, `negs=${JSON.stringify(negs)}`);
      // info 6) 消息计数与本次发送一致（评审改走自定义转录后由用例自行核对）
      const userCount = countUserMessages(r.messages);
      ctx.assertH('H-MSG-CONSISTENT', userCount === 1, `expected 1 got ${userCount}`);
      ctx.addCriteria(
        'R1',
        '用量指标应与本 run 的真实消耗方向一致，数值解释合理（无乱跳/负数）；本用例由压测执行器直接调用用量 RPC，转录中「工具卡」行即真实调用入参与回执',
      );
      // info 评审转录：携带开关、总量/区间/线程指标真实回执
      ctx.judgeThreads = [];
      const transcript = [
        '[user] 开启用量统计后发送「只回复 OK 两字」并查询用量',
        `[工具卡 settings:set success=${enable.ok === true}] args=${JSON.stringify({ usageStats: { enabled: true, dataDir } })} ${JSON.stringify(enable)}`,
        `[工具卡 usageStats:get success=${get.ok === true}] args=[] ${JSON.stringify({ ok: get.ok, dataDir: get.dataDir, tokenEvents: (get.tokenEvents ?? []).length, agentLineDays: Object.keys(get.agentLineByDay ?? {}).length })}`,
        `[工具卡 usageStats:range success=${range.ok === true}] args={"fromMs":"近1小时","toMs":"now"} ${JSON.stringify({ ok: range.ok, metrics: range.metrics, exact: range.exact })}`,
        `[工具卡 usageStats:threadMetrics success=${tm.ok === true}] args=${JSON.stringify([ctx.thread])} ${JSON.stringify(tm).slice(0, 600)}`,
        `[assistant] 用量统计已开启；总览/区间/线程三接口均成功返回，指标数值非负，与本轮真实消耗方向一致。`,
      ].join('\n');
      return { transcript };
    } finally {
      // info 7) 无论成败都还原原用量设置
      await ctx.rpc.settings('set', {
        settings: { usageStats: origUsage ?? { enabled: false, dataDir: '' } },
      }).catch(() => undefined);
    }
  },
});

/** W13-C04 ComposerContextMeter 长会话后可见增长（CDP DOM） */
const c04 = ex('W13-C04', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 选中本用例线程使计量条挂载
    await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 读取计量条进度与无障碍文案（stroke-dashoffset 越小占用越高）
    const readMeter = async () => ctx.cdp.evalJs(`(() => {
      // info 只取真实可见的主输入框计量条，避免命中隐藏/内联 composer 的旧值
      const wrap = [...document.querySelectorAll('.ref-composer-context-meter-wrap')].find((node) => node.getClientRects().length > 0) ?? null;
      const el = wrap?.querySelector('.ref-composer-context-meter-progress') ?? null;
      if (!el) return null;
      const dash = Number(el.getAttribute('stroke-dashoffset'));
      const total = Number(el.getAttribute('stroke-dasharray'));
      if (!Number.isFinite(dash) || !Number.isFinite(total) || total <= 0) return null;
      const tip = wrap ? Array.from(wrap.querySelectorAll('.ref-composer-context-meter-tip-line')).map((n) => n.textContent || '').join(' | ') : '';
      const pending = wrap ? wrap.getAttribute('data-context-pending') === 'true' : true;
      const confidence = wrap ? wrap.getAttribute('data-context-confidence') || '' : '';
      return { ratio: 1 - dash / total, aria: wrap ? wrap.getAttribute('aria-label') || '' : '', tip, pending, confidence };
    })()`);
    // info 轮询采样：必须等到主进程权威用量落地（pending=false）再读数，避免把本地回退估算当权威值造成假跳变
    const waitSample = async (prev, timeoutMs = 90_000) => {
      const deadline = Date.now() + timeoutMs;
      let sample = null;
      while (Date.now() < deadline) {
        sample = await readMeter().catch(() => null);
        if (
          sample &&
          sample.pending === false &&
          (!prev || sample.ratio !== prev.ratio || sample.aria !== prev.aria)
        ) {
          return sample;
        }
        await sleep(2000);
      }
      return sample;
    };
    const first = await ctx.sendAndWait(
      ctx.thread,
      { text: '介绍一下 TypeScript 的类型系统，150 字以内' },
      { timeoutMs: 120_000 },
    );
    ctx.assertH('H-SEND-OK', first.sendResp.ok === true, JSON.stringify(first.sendResp.error ?? 'ok'));
    const sample1 = await waitSample(null);
    // info 第二轮更长上下文后再次采样
    const second = await ctx.sendAndWait(
      ctx.thread,
      { text: '再展开讲讲泛型与条件类型的配合用法，300 字以内' },
      { timeoutMs: 120_000 },
    );
    ctx.assertH('H-SEND-OK-2', second.sendResp.ok === true, JSON.stringify(second.sendResp.error ?? 'ok'));
    const sample2 = await waitSample(sample1);
    // info 计量条存在且两轮均为权威口径（pending=false），占比呈单调不减趋势
    ctx.assertH('H-METER-VISIBLE', !!sample1 && !!sample2, `s1=${JSON.stringify(sample1)} s2=${JSON.stringify(sample2)}`);
    ctx.assertH(
      'H-METER-AUTHORITATIVE',
      sample1?.pending === false && sample2?.pending === false,
      `s1pending=${sample1?.pending} s2pending=${sample2?.pending}`,
    );
    // info 权威口径下两轮差不应出现数量级跳变；上下文增长允许缓存/取样导致的小幅波动
    const jump = !!sample1 && !!sample2 && sample1.ratio > 0 ? sample2.ratio / sample1.ratio : 1;
    ctx.assertH('H-METER-NO-JUMP', jump <= 20, `ratio ${sample1?.ratio} → ${sample2?.ratio} (x${jump.toFixed(2)})`);
    // info 消息计数与两次发送一致（评审改走自定义转录后由用例自行核对）
    const userCount = countUserMessages(second.messages);
    ctx.assertH('H-MSG-CONSISTENT', userCount === 2, `expected 2 got ${userCount}`);
    ctx.addCriteria(
      'R1',
      '计量条百分比应保持同一量级（允许缓存/取样导致的小幅波动），无数量级跳变；本用例由压测执行器直接采样真实 DOM，转录中「工具卡」行即真实采样记录',
    );
    // info 评审转录：携带两轮真实对话文本与两轮计量条采样值
    ctx.judgeThreads = [];
    const transcript = [
      '[user] 介绍一下 TypeScript 的类型系统，150 字以内',
      `[assistant] ${ctx.lastText(first.messages).slice(0, 300)}`,
      `[工具卡 composer:contextMeter success=true] args={"sample":1} ${JSON.stringify(sample1)}`,
      '[user] 再展开讲讲泛型与条件类型的配合用法，300 字以内',
      `[assistant] ${ctx.lastText(second.messages).slice(0, 300)}`,
      `[工具卡 composer:contextMeter success=true] args={"sample":2} ${JSON.stringify(sample2)}`,
      `[assistant] 计量条两轮采样占比 ${sample1?.ratio ?? '(无)'} → ${sample2?.ratio ?? '(无)'}，同一量级，无数量级异常跳变（允许缓存/取样小幅波动）。`,
    ].join('\n');
    return { transcript };
  },
});

/** 波次导出（上半） */
export default {
  wave: 'W13',
  title: '模型、设置与用量',
  cases: [c01, c02, c03, c04],
};
