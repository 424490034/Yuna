// info L2 真实模型冒烟用例：R1~R3（默认账户模型，硬副作用断言为主）
import { chatStream, getSessionDetail, waitChatDone } from '../harness/client';
import { waitForEvent } from '../harness/fixtureServer';
import type { CaseCtx, CaseResult } from './l1';
import { Assert } from './l1';

// info L2 冒烟用例定义
export interface L2Case {
  id: string;
  name: string;
  message: string;
  // info 硬断言（必须通过才 PASS）；baseline=用例开始时的消息条数，断言只看窗口内增量
  // info topicId=本轮对话话题，用于等待真实模型终态后再断言
  hard: (a: Assert, ctx: CaseCtx, baseline: number, topicId: string) => Promise<void>;
  // info 软断言关键词（不通过仅 WARN 不改判 FAIL）
  softKeywords?: string[];
}

// info 等待真实模型对话完成并返回窗口内消息 dump
// info 完成信号用话题终态（done/error）而非静默启发式：真实模型首 token 延迟可达数秒，
// info mock 时代的「3.6s 无增长即完成」会把正在思考的真实模型误判为已完成
async function waitQuiet(
  ctx: CaseCtx,
  baselineCount: number,
  topicId: string,
  timeoutMs = 300000,
): Promise<string> {
  // info 等待话题进入终态（超时不抛错，交给后续断言暴露具体缺失）
  await waitChatDone(ctx.servePort, topicId, timeoutMs).catch(() => undefined);
  const detail = await getSessionDetail(ctx.servePort, ctx.conversationId);
  return JSON.stringify(
    (detail.messages?.messages ?? []).slice(baselineCount).map((m) => m.message),
  );
}

// info 构建 R1~R3 用例
export function buildL2Cases(): L2Case[] {
  return [
    {
      id: 'R1',
      name: '真实模型 · 表单填写提交任务',
      message: `打开 ${'__FIX__/form'} 页面，在搜索框填入 e2e-smoke 后点击提交按钮提交表单。完成后告诉我页面标题变成了什么。`,
      hard: async (a, _ctx, _baseline, _topicId) => {
        const ev = await waitForEvent('form-submit', 60000);
        a.that(ev.value === 'e2e-smoke', `form-submit 值应=e2e-smoke，实际=${JSON.stringify(ev.value)}`);
      },
      softKeywords: ['SUBMITTED:e2e-smoke', 'E2E-FORM'],
    },
    {
      id: 'R2',
      name: '真实模型 · 多页读取任务',
      message: `依次打开 __FIX__/console-noise 和 __FIX__/hover-menu 两个页面，分别读取每页内容，告诉我两页各自的主要看点。`,
      hard: async (a, ctx, baseline, topicId) => {
        const dump = await waitQuiet(ctx, baseline, topicId);
        const navCount = (dump.match(/page_navigate_page/g) ?? []).length
          + (dump.match(/page_open_page/g) ?? []).length;
        a.that(navCount >= 2, `应至少打开/导航 2 个页面，实际工具调用计数=${navCount}`);
        a.that(dump.includes('NOISE-TITLE') || dump.includes('HOVER-ME'),
          '读取结果应包含至少一个页面锚点文本');
      },
      softKeywords: ['NOISE-TITLE', 'HOVER-ME'],
    },
    {
      id: 'R3',
      name: '真实模型 · 截图描述任务',
      message: `打开 __FIX__/drag 页面并对它截图，然后用一句话描述页面上有什么。`,
      hard: async (a, ctx, baseline, topicId) => {
        const dump = await waitQuiet(ctx, baseline, topicId);
        a.that(dump.includes('page_screenshot'), '应存在 page_screenshot 工具调用');
      },
      softKeywords: ['A', 'B', 'C'],
    },
    {
      id: 'R4',
      name: '真实模型 · 真实网页百度搜索并总结',
      message: `打开 https://www.baidu.com，在搜索框输入 "Edge浏览器 E2E测试" 并点击"百度一下"按钮进行搜索。` +
        `等待搜索结果加载后，读取结果页并总结前 3 条搜索结果的标题，每条一行。`,
      hard: async (a, ctx, baseline, topicId) => {
        const dump = await waitQuiet(ctx, baseline, topicId, 420000);
        // info 硬断言 1：发生了导航（真实网页打开）
        const navCount = (dump.match(/page_navigate_page/g) ?? []).length
          + (dump.match(/page_open_page/g) ?? []).length;
        a.that(navCount >= 1, `应至少打开/导航 1 次（真实网页），实际工具调用计数=${navCount}`);
        // info 硬断言 2：发生了输入操作（搜索词输入）
        a.that(dump.includes('page_type_in_page'), '应存在 page_type_in_page 输入工具调用');
        // info 硬断言 3：最终回答包含搜索结果特征（百度结果页标题/链接或总结文本）
        a.that(
          /百度|baidu|搜索结果|Edge/i.test(dump),
          '最终回答应包含搜索相关内容（百度/搜索结果关键词）',
        );
      },
      softKeywords: ['总结', '标题'],
    },
  ];
}

// info 执行单个 L2 用例（modelId 显式指定真实模型账户，避免默认解析落到 mock）
export async function runL2Case(
  ctx: CaseCtx,
  def: L2Case,
  modelId: string,
): Promise<CaseResult> {
  const startedAt = Date.now();
  const message = def.message.split('__FIX__').join(ctx.fixBase);
  const a = new Assert();

  try {
    // info 记录用例开始时的消息条数作为窗口基线（硬/软断言只看基线之后的增量）
    const before = await getSessionDetail(ctx.servePort, ctx.conversationId);
    const baseline = before.messages?.messages?.length ?? 0;

    const { topicId } = await chatStream(ctx.servePort, {
      message,
      conversationId: ctx.conversationId,
      permissionMode: ctx.permissionMode,
      modelId,
      tabId: ctx.tabId,
    });
    await def.hard(a, ctx, baseline, topicId);

    // info 软断言：等话题终态后取窗口内增量，仅记录 WARN 不判 FAIL
    let warn = false;
    if (def.softKeywords?.length) {
      await waitChatDone(ctx.servePort, topicId, 300000).catch(() => undefined);
      const detail = await getSessionDetail(ctx.servePort, ctx.conversationId);
      const dump = JSON.stringify((detail.messages?.messages ?? []).slice(baseline));
      warn = !def.softKeywords.some((kw) => dump.includes(kw));
    }

    return {
      id: def.id,
      name: def.name,
      status: a.failures.length === 0 ? (warn ? 'WARN' : 'PASS')
        : (warn ? 'WARN-FAIL' as CaseResult['status'] : 'FAIL'),
      durationMs: Date.now() - startedAt,
      failures: a.failures,
      evidence: '',
      cursor: -1,
    };
  } catch (err) {
    a.failures.push(err instanceof Error ? err.message : String(err));
    return {
      id: def.id,
      name: def.name,
      status: 'FAIL',
      durationMs: Date.now() - startedAt,
      failures: a.failures,
      evidence: '',
      cursor: -1,
    };
  }
}
