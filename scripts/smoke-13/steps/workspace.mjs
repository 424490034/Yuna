// 13 步升级冒烟：步骤 4/5/6/8 搜索、Git、设置、终端
import { clickSelector, evaluate, waitForSelector } from '../lib/cdp.mjs';
import { poll, safeJson, sleep } from '../lib/util.mjs';

/** 步骤 4 工作区内容搜索 */
export const searchStep = {
  id: 4,
  name: '搜索',
  async run(ctx) {
    // 搜索响应
    const result = await ctx.rpc.search('contentSearch', [{ query: ctx.fixture.searchMarker }]);
    if (result?.ok !== true) {
      throw new Error(`contentSearch 失败: ${safeJson(result)}`);
    }
    // 命中分组
    const groups = Array.isArray(result.groups) ? result.groups : [];
    // 是否命中夹具文件
    const hit = groups.some((group) => String(group?.rel ?? '').replace(/\\/g, '/').endsWith('src/search-target.ts'));
    if (!hit) {
      throw new Error(`未命中夹具文件: total=${result.total ?? 0} groups=${groups.length}`);
    }
    return { summary: `搜索命中 ${result.total ?? 0} 条，夹具文件已定位` };
  },
};

/** 步骤 5 Git 状态 */
export const gitStep = {
  id: 5,
  name: 'Git',
  async run(ctx) {
    if (ctx.fixture.gitReady !== true) {
      throw new Error(`夹具 git 初始化失败: ${ctx.fixture.gitError || '未知原因'}`);
    }
    // Git 状态
    const status = await ctx.rpc.git('git:status', []);
    if (status?.ok !== true || status?.isRepo !== true) {
      throw new Error(`夹具工作区不是有效 git 仓库: ${safeJson(status)}`);
    }
    // 未提交改动
    const changed = [
      ...(Array.isArray(status.stagedRels) ? status.stagedRels : []),
      ...(Array.isArray(status.unstagedRels) ? status.unstagedRels : []),
      ...(Array.isArray(status.untrackedRels) ? status.untrackedRels : []),
    ];
    if (changed.length < 1) {
      throw new Error('git:status 未报告夹具脏文件');
    }
    return { summary: `仓库正常 branch=${status.branch || '(空)'} 改动=${changed.length}` };
  },
};

/** 步骤 6 设置读写与设置页渲染 */
export const settingsStep = {
  id: 6,
  name: '设置',
  async run(ctx) {
    // 设置快照
    const before = await ctx.rpc.settings('get', {});
    if (before?.ok !== true) {
      throw new Error(`settings:get 失败: ${safeJson(before)}`);
    }
    // 原开关值
    const original = before?.settings?.workspace?.confirmSaveUntitled ?? true;
    try {
      // 写入翻转值
      const setResult = await ctx.rpc.settings('set', {
        settings: { workspace: { confirmSaveUntitled: !original } },
      });
      if (setResult?.ok !== true) {
        throw new Error(`settings:set 失败: ${safeJson(setResult)}`);
      }
      // 读回翻转值
      const mid = await ctx.rpc.settings('get', {});
      const flipped = mid?.settings?.workspace?.confirmSaveUntitled;
      if (flipped !== !original) {
        throw new Error(`设置翻转未生效: before=${original} after=${String(flipped)}`);
      }
    } finally {
      // 还原原值
      await ctx.rpc.settings('set', { settings: { workspace: { confirmSaveUntitled: original } } }).catch(() => undefined);
    }
    // 设置页 UI
    await evaluate(
      ctx.runtime.cdp,
      "window.dispatchEvent(new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'general' } }))",
    );
    await waitForSelector(ctx.runtime.cdp, '.ref-settings-root', 20_000);
    // 关闭设置页
    if (!(await clickSelector(ctx.runtime.cdp, '.ref-settings-back-btn'))) {
      await evaluate(
        ctx.runtime.cdp,
        "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))",
      );
    }
    await sleep(500);
    return { summary: '设置读写一致，设置页可见并已关闭' };
  },
};

/** 步骤 8 终端会话链路 */
export const terminalStep = {
  id: 8,
  name: '终端',
  async run(ctx) {
    // 创建终端会话
    const created = await ctx.rpc.terminal('sessionCreate', [{ cwd: ctx.fixture.root }]);
    // 会话 id
    const sessionId = typeof created?.session?.id === 'string' ? created.session.id : '';
    if (created?.ok !== true || !sessionId) {
      throw new Error(`终端会话创建失败: ${safeJson(created)}`);
    }
    try {
      // 执行 echo
      const exec = await ctx.rpc.terminal('sessionExecLine', [`echo ${ctx.fixture.terminalMarker}`]);
      if (exec?.ok !== true) {
        throw new Error(`终端命令执行失败: ${safeJson(exec)}`);
      }
      // 轮询缓冲区
      const buffer = await poll(
        () => ctx.rpc.terminal('sessionBuffer', [sessionId]).catch(() => null),
        (value) => String(value?.slice?.content ?? '').includes(ctx.fixture.terminalMarker),
        30_000,
        500,
      );
      return { summary: `终端会话 ${sessionId} 回显正常`, details: [String(buffer?.slice?.content ?? '').slice(-120)] };
    } finally {
      await ctx.rpc.terminal('sessionKill', [sessionId]).catch(() => undefined);
    }
  },
};
