// info L2 真实模型冒烟用例：R1~R5（默认账户模型，硬副作用断言为主）
import {
  chatStream,
  getSessionDetail,
  getYunaThreadMessages,
  waitChatDone,
  listEdgeSessions,
} from '../harness/client';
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
  // info beforeIds=打开抽屉前的会话 id 集合（UI 模式回退定位新会话用）
  // info uiSid=引导实际发送的目标会话 id（driver 从应用 window 读取，UI 模式轮询目标）
  // info 返回可选 dump：UI 模式用例返回最终会话 dump，供软断言复用（避免对已静默会话重复轮询）
  hard: (
    a: Assert,
    ctx: CaseCtx,
    baseline: number,
    topicId: string,
    beforeIds: ReadonlySet<string>,
    uiSid: string,
  ) => Promise<string | void>;
  // info 软断言关键词（不通过仅 WARN 不改判 FAIL）
  softKeywords?: string[];
  // info true=通过 AI 抽屉 UI 输入发送（首问自动建会话，断言走最新会话）；缺省走 chatStream API
  viaUi?: boolean;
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
    (detail.messages?.messages ?? [])
      .slice(baselineCount)
      .map((m) => m.message),
  );
}

// info UI 模式专用：轮询目标会话直到消息增长稳定，返回 dump
// info uiSid 由引导写入（driver 从应用 window 读取），精确指向本轮实际发送的会话，
// info 避免扫描全部历史会话（DB 中残留大量历史会话，逐个采样每秒可达数十次请求）。
// info 完成信号 = 会话 dump 出现增长后连续 N 次采样长度不变（静默收敛）；
// info 真实模型首 token 延迟可达数秒，增长前不累计静默计数，避免把思考中的空会话判为完成
async function waitSessionQuiet(
  ctx: CaseCtx,
  uiSid: string,
  beforeIds: ReadonlySet<string>,
  timeoutMs = 420000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lastLen = -1;
  let quietCount = 0;
  let lastDump = '';
  let sawGrowth = false;
  while (Date.now() < deadline) {
    // info 目标会话：优先引导写入的 uiSid；缺失时回退扫描「本轮新建」会话（排除历史残留）
    let sid = uiSid;
    // info 已有 yuna 线程 id 时无需扫描旧 Edge 新会话（旧会话可能为空）
    if (!sid && !ctx.yunaThreadId) {
      const sessions = await listEdgeSessions(ctx.servePort);
      const fresh = sessions.find((s) => {
        const id = s.id ?? s.conversationId ?? '';
        return id && !beforeIds.has(id);
      });
      sid = fresh?.id ?? fresh?.conversationId ?? '';
      if (!sid) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
    }
    // info 优先读 yuna 线程消息（UI 发送已切 yuna）；无 yuna 线程 id 时回退旧 Edge 会话明细
    let dump: string;
    if (ctx.yunaThreadId) {
      dump = JSON.stringify(await getYunaThreadMessages(ctx.servePort, ctx.yunaThreadId));
    } else {
      const detail = await getSessionDetail(ctx.servePort, sid);
      dump = JSON.stringify(
        (detail.messages?.messages ?? []).map((m) => m.message),
      );
    }
    if (dump.length > lastLen) {
      if (lastLen >= 0) sawGrowth = true;
      quietCount = 0;
      lastLen = dump.length;
      lastDump = dump;
    } else if (dump.length === lastLen) {
      // info 仅在会话已出现增长且内容非空时累计静默计数（避免空会话/思考期误判）
      if (sawGrowth && dump.length > 0) {
        quietCount += 1;
        if (quietCount >= 8) return dump;
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return lastDump;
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
        a.that(
          ev.value === 'e2e-smoke',
          `form-submit 值应=e2e-smoke，实际=${JSON.stringify(ev.value)}`,
        );
      },
      softKeywords: ['SUBMITTED:e2e-smoke', 'E2E-FORM'],
    },
    {
      id: 'R2',
      name: '真实模型 · 多页读取任务',
      message: `依次打开 __FIX__/console-noise 和 __FIX__/hover-menu 两个页面，分别读取每页内容，告诉我两页各自的主要看点。`,
      hard: async (a, ctx, baseline, topicId) => {
        const dump = await waitQuiet(ctx, baseline, topicId);
        const navCount =
          (dump.match(/page_navigate_page/g) ?? []).length +
          (dump.match(/page_open_page/g) ?? []).length;
        a.that(
          navCount >= 2,
          `应至少打开/导航 2 个页面，实际工具调用计数=${navCount}`,
        );
        a.that(
          dump.includes('NOISE-TITLE') || dump.includes('HOVER-ME'),
          '读取结果应包含至少一个页面锚点文本',
        );
      },
      softKeywords: ['NOISE-TITLE', 'HOVER-ME'],
    },
    {
      id: 'R3',
      name: '真实模型 · 截图描述任务',
      message: `打开 __FIX__/drag 页面并对它截图，然后用一句话描述页面上有什么。`,
      hard: async (a, ctx, baseline, topicId) => {
        const dump = await waitQuiet(ctx, baseline, topicId);
        a.that(
          dump.includes('page_screenshot'),
          '应存在 page_screenshot 工具调用',
        );
      },
      softKeywords: ['A', 'B', 'C'],
    },
    {
      id: 'R4',
      name: '真实模型 · 真实网页百度搜索并总结',
      message:
        `打开 https://www.baidu.com，在搜索框输入 "Edge浏览器 E2E测试" 并点击"百度一下"按钮进行搜索。` +
        `等待搜索结果加载后，读取结果页并总结前 3 条搜索结果的标题，每条一行。`,
      hard: async (a, ctx, baseline, topicId) => {
        const dump = await waitQuiet(ctx, baseline, topicId, 420000);
        // info 硬断言 1：发生了导航（真实网页打开）
        const navCount =
          (dump.match(/page_navigate_page/g) ?? []).length +
          (dump.match(/page_open_page/g) ?? []).length;
        a.that(
          navCount >= 1,
          `应至少打开/导航 1 次（真实网页），实际工具调用计数=${navCount}`,
        );
        // info 硬断言 2：发生了输入操作（搜索词输入）
        a.that(
          dump.includes('page_type_in_page'),
          '应存在 page_type_in_page 输入工具调用',
        );
        // info 硬断言 3：最终回答包含搜索结果特征（百度结果页标题/链接或总结文本）
        a.that(
          /百度|baidu|搜索结果|Edge/i.test(dump),
          '最终回答应包含搜索相关内容（百度/搜索结果关键词）',
        );
      },
      softKeywords: ['总结', '标题'],
    },
    {
      id: 'R5',
      name: '真实模型 · UI 抽屉驱动百度搜索并总结',
      message:
        `打开 https://www.baidu.com，在搜索框输入 "AI自动化测试" 并点击"百度一下"按钮进行搜索。` +
        `等待搜索结果加载后，总结前 3 条搜索结果的标题。`,
      // info UI 模式：真实点击打开抽屉，应用内部引导自动发起对话（真实发送 API）
      viaUi: true,
      hard: async (a, ctx, _baseline, _topicId, beforeIds, uiSid) => {
        const dump = await waitSessionQuiet(ctx, uiSid, beforeIds, 420000);
        const navCount =
          (dump.match(/page_navigate_page/g) ?? []).length +
          (dump.match(/page_open_page/g) ?? []).length;
        a.that(
          navCount >= 1,
          `应至少打开/导航 1 次（真实网页 baidu），实际工具调用计数=${navCount}`,
        );
        // info 输入类操作（模型可用 page_type_in_page / 底层 insertText / page_run_playwright_code 等合法输入途径）
        const typed =
          dump.includes('page_type_in_page') ||
          dump.includes('insertText') ||
          dump.includes('Input.') ||
          dump.includes('page_run_playwright_code') ||
          dump.includes('fill(') ||
          dump.includes('"fill"') ||
          dump.includes("'fill'");
        a.that(
          typed,
          '应存在输入类操作（page_type_in_page / insertText / 其他合法输入途径）',
        );
        a.that(
          /百度|baidu|搜索结果|AI/i.test(dump),
          '最终回答应包含搜索相关内容（百度/搜索结果关键词）',
        );
        return dump;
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

    let topicId: string;
    let uiSid = '';
    // info 打开抽屉前的会话 id 集合：引导若未写入目标会话 id 时回退定位「本轮新建」会话
    const beforeSessions = await listEdgeSessions(ctx.servePort);
    const beforeIds = new Set(
      beforeSessions.map((s) => s.id ?? s.conversationId ?? '').filter(Boolean),
    );
    if (def.viaUi) {
      // info ── UI 抽屉驱动模式：真实点击打开抽屉，应用内部引导自动发起对话 ──
      // info openAiDrawer 注入引导标记并真实点击 ✨ 打开抽屉，edge/index.tsx 引导逻辑
      // info 检测标记 + 抽屉打开后经 handleSendMessage（应用真实发送 API）自动发出消息，
      // info 走真实后端模型管线在真实网页执行。返回引导实际发送的会话 id 供精确轮询
      // info 显式传入真实模型 id：引导经 handleSendMessage 发送时指定真实账户，避免 agent 默认模型不响应
      uiSid = await ctx.driver.openAiDrawer(modelId);
      // info UI 发送已切 yuna：记录 yuna 线程 id 供 waitSessionQuiet 读取线程消息
      ctx.yunaThreadId = ctx.driver.getProbeYunaThreadId();
      // info 引导可能新建会话或复用既有会话，UI 模式断言不依赖 topicId（置空避免误导）
      topicId = '';
      console.log(
        `[e2e][L2][UI] 已打开抽屉，引导会话=${uiSid || '（未写入，回退新会话扫描）'}`,
      );
    } else {
      const r = await chatStream(ctx.servePort, {
        message,
        conversationId: ctx.conversationId,
        permissionMode: ctx.permissionMode,
        modelId,
        tabId: ctx.tabId,
      });
      topicId = r.topicId;
    }
    const hardDump =
      (await def.hard(a, ctx, baseline, topicId, beforeIds, uiSid)) ?? '';

    // info UI 模式硬断言失败时附带渲染进程 console（捕获 sendMessage 静默失败的底层错误）
    if (def.viaUi && a.failures.length > 0) {
      const logs = ctx.driver
        .rendererLog()
        .filter((l) =>
          /e2e-ui-probe|__YUNA|uncaught|Uncaught|TypeError|ReferenceError|ChatError|chat error/i.test(
            l,
          ),
        );
      if (logs.length > 0) {
        a.failures.push(
          `--- 渲染进程 console（引导相关）---\n${logs.slice(-25).join('\n')}`,
        );
      }
    }

    // info 软断言：等话题终态后取窗口内增量，仅记录 WARN 不判 FAIL
    let warn = false;
    if (def.softKeywords?.length) {
      let dump: string;
      if (def.viaUi) {
        // info UI 模式：软断言直接复用硬断言阶段返回的 dump（会话已静默，避免重复轮询空转）
        dump = hardDump;
      } else {
        await waitChatDone(ctx.servePort, topicId, 300000).catch(
          () => undefined,
        );
        const detail = await getSessionDetail(
          ctx.servePort,
          ctx.conversationId,
        );
        dump = JSON.stringify(
          (detail.messages?.messages ?? []).slice(baseline),
        );
      }
      warn = !def.softKeywords.some((kw) => dump.includes(kw));
    }

    return {
      id: def.id,
      name: def.name,
      status:
        a.failures.length === 0
          ? warn
            ? 'WARN'
            : 'PASS'
          : warn
            ? ('WARN-FAIL' as CaseResult['status'])
            : 'FAIL',
      durationMs: Date.now() - startedAt,
      failures: a.failures,
      evidence: '',
      cursor: -1,
    };
  } catch (err) {
    const base = err instanceof Error ? err.message : String(err);
    // info UI 模式失败时附带渲染进程 console（仅保留引导相关行，避免无关 error 淹没）
    let detail = base;
    if (def.viaUi) {
      const logs = ctx.driver
        .rendererLog()
        .filter((l) =>
          /e2e-ui-probe|__YUNA|uncaught|Uncaught|TypeError|ReferenceError/i.test(
            l,
          ),
        );
      if (logs.length > 0) {
        detail = `${base}\n--- 渲染进程 console（引导相关）---\n${logs.slice(-20).join('\n')}`;
      }
    }
    a.failures.push(detail);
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
