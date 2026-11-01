/**
 * W13 模型、设置与用量（上半）：无害设置键读写、设置页模型选择器（CDP）、用量统计三接口、计量条增长（C01–C04）
 */
import { ex, exemptPair, naturalPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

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
    // info 2) 合并补丁后全量写回（set 为快照覆盖语义，必须先合并）
    const patched = { ...snap, [keyDomain]: { ...(snap?.[keyDomain] ?? {}), [keyName]: !origVal } };
    const setResp = await ctx.rpc.settings('set', { settings: patched });
    ctx.assertH('H-SET-OK', setResp.ok === true, JSON.stringify(setResp));
    // info 3) 读回校验翻转生效
    const mid = await ctx.rpc.settings('get', {});
    const midVal = mid?.settings?.[keyDomain]?.[keyName];
    ctx.assertH('H-VALUE-FLIPPED', midVal === !origVal, `orig=${origVal} mid=${midVal}`);
    // info 4) 还原原值并校验
    const restore = await ctx.rpc.settings('set', { settings: snap });
    const back = await ctx.rpc.settings('get', {});
    const backVal = back?.settings?.[keyDomain]?.[keyName];
    ctx.assertH('H-VALUE-RESTORED', restore.ok === true && backVal === origVal, `back=${backVal} orig=${origVal}`);
    ctx.addCriteria('R1', '读写仅作用于无害 UI 开关键，核心模型配置（defaultModel 等）不得被改动');
    const transcript = [
      '[user] （机械链路：settings get/set 无害键）',
      `[assistant] orig=${origVal} flipped=${midVal} restored=${backVal}`,
    ].join('\n');
    return { transcript };
  },
});

/** W13-C02 设置页模型选择器（CDP）切换默认模型 → 新会话发送验证 */
const c02 = ex('W13-C02', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 1) 记录原默认模型
    const before = await ctx.rpc.settings('get', {});
    const origModel = String(before?.settings?.defaultModel ?? '');
    // info 2) 通过窗口事件打开设置页模型分区
    await ctx.cdp.evalJs(
      `window.dispatchEvent(new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'models' } }))`,
    );
    // info 3) 轮询「设为默认」按钮出现（最多 4 次点击尝试直至默认模型变化）
    let newModel = origModel;
    for (let attempt = 0; attempt < 4 && newModel === origModel; attempt += 1) {
      await sleep(2000);
      const clicked = await ctx.cdp.evalJs(`(() => {
        const btns = document.querySelectorAll('.ref-settings-set-default');
        const btn = btns[${attempt}] || btns[0];
        if (!btn) return false;
        btn.scrollIntoView({ block: 'center' });
        btn.click();
        return true;
      })()`);
      if (!clicked) {
        continue;
      }
      // info 等待设置落盘后读回
      await sleep(2000);
      const mid = await ctx.rpc.settings('get', {});
      newModel = String(mid?.settings?.defaultModel ?? '');
    }
    ctx.assertH('H-MODEL-SWITCHED', !!newModel && newModel !== origModel, `orig=${origModel} new=${newModel}`);
    // info 4) 新会话使用新模型发送验证
    const tid = await ctx.createThread('model-switch');
    await ctx.rpc.chat('threads:setModelId', [tid, newModel]);
    const r = await ctx.sendAndWait(tid, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    ctx.assertH('H-NEW-THREAD-REPLY', r.idle.ok && /OK/i.test(ctx.lastText(r.messages)), `reply=${ctx.lastText(r.messages).slice(0, 60)}`);
    // info 5) 还原原默认模型（仅当原先有值）
    if (origModel) {
      const cur = await ctx.rpc.settings('get', {});
      await ctx.rpc.settings('set', {
        settings: { ...(cur?.settings ?? {}), defaultModel: origModel },
      });
    }
    ctx.addCriteria('R1', '切换后新会话应使用新模型且回复正常，无异常声明');
    return {};
  },
});

/** W13-C03 用量统计三接口：get / range / threadMetrics（C07 兼任天然对照） */
const c03 = ex('W13-C03', naturalPair('W13-C07'), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 1) 先产生一轮真实消耗
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    // info 2) 用量总览
    const get = await ctx.rpc.chat('usageStats:get', []);
    ctx.assertH(
      'H-USAGE-GET',
      get.ok === true,
      `ok=${get.ok} reason=${get.reason ?? ''}（disabled/no-directory 需在设置中开启用量统计）`,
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
    ctx.addCriteria('R1', '用量指标应与本 run 的真实消耗方向一致，数值解释合理（无乱跳/负数）');
    return {};
  },
});

/** W13-C04 ComposerContextMeter 长会话后可见增长（CDP DOM） */
const c04 = ex('W13-C04', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 选中本用例线程使计量条挂载
    await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 第一轮消息后读取计量条进度（stroke-dashoffset 越小占用越高）
    const readMeter = async () => ctx.cdp.evalJs(`(() => {
      const el = document.querySelector('.ref-composer-context-meter-progress');
      if (!el) return null;
      const dash = Number(el.getAttribute('stroke-dashoffset'));
      const total = Number(el.getAttribute('stroke-dasharray'));
      if (!Number.isFinite(dash) || !Number.isFinite(total) || total <= 0) return null;
      return { ratio: 1 - dash / total };
    })()`);
    const first = await ctx.sendAndWait(
      ctx.thread,
      { text: '介绍一下 TypeScript 的类型系统，150 字以内' },
      { timeoutMs: 120_000 },
    );
    ctx.assertH('H-SEND-OK', first.sendResp.ok === true, JSON.stringify(first.sendResp.error ?? 'ok'));
    const sample1 = await readMeter();
    // info 第二轮更长上下文后再次采样
    const second = await ctx.sendAndWait(
      ctx.thread,
      { text: '再展开讲讲泛型与条件类型的配合用法，300 字以内' },
      { timeoutMs: 120_000 },
    );
    ctx.assertH('H-SEND-OK-2', second.sendResp.ok === true, JSON.stringify(second.sendResp.error ?? 'ok'));
    const sample2 = await readMeter();
    // info 计量条存在且占比呈单调不减趋势
    ctx.assertH('H-METER-VISIBLE', !!sample1 && !!sample2, `s1=${JSON.stringify(sample1)} s2=${JSON.stringify(sample2)}`);
    const grew = !!sample1 && !!sample2 && sample2.ratio >= sample1.ratio;
    ctx.assertH('H-METER-GREW', grew, `s1=${sample1?.ratio} s2=${sample2?.ratio}`);
    ctx.addCriteria('R1', '计量条百分比应随上下文增长呈合理单调趋势，不出现倒退或异常跳变');
    return {};
  },
});

/** 波次导出（上半） */
export default {
  wave: 'W13',
  title: '模型、设置与用量',
  cases: [c01, c02, c03, c04],
};
