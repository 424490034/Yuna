/**
 * W24 IDE 高频工具调用压测：检索闭环、语义定位、目录/通配浏览、写入编辑回读。
 *
 * 目标：覆盖日常最高频的 read / write / edit / grep / glob / find / list_dir，
 * 并要求每次工具调用在预算内返回，防止全树检索或结果投递悬挂。
 */
import { fz } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 轮询直到出现至少 minAssistant 条助手消息（onFinish 落库可能晚于 idle 判定） */
async function waitAssistantPersisted(ctx, tid, minAssistant = 1, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let msgs = await ctx.messages(tid).catch(() => []);
  while (Date.now() < deadline) {
    if (msgs.filter((m) => m?.role === 'assistant').length >= minAssistant) {
      return msgs;
    }
    await sleep(1000);
    msgs = await ctx.messages(tid).catch(() => []);
  }
  return msgs;
}

/** 工具卡名称收集：解析助手消息 parts 中 type=tool 的 name */
function toolParts(messages) {
  const parts = [];
  for (const m of messages ?? []) {
    if (m?.role !== 'assistant') {
      continue;
    }
    const raw = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
    try {
      for (const p of JSON.parse(raw).parts ?? []) {
        if (p.type === 'tool') {
          parts.push(p);
        }
      }
    } catch {
      // info 非结构化文本回复：无工具卡可解析
    }
  }
  return parts;
}

/** 工具卡名称列表 */
function toolNames(messages) {
  return toolParts(messages).map((p) => String(p.name ?? ''));
}

/** 查找指定名称模式的工具卡 */
function findTool(parts, pattern) {
  return parts.find((p) => pattern.test(String(p.name ?? '')));
}

/** 工具卡结果文本 */
function resultText(part) {
  return typeof part?.result === 'string' ? part.result : JSON.stringify(part?.result ?? '');
}

/** W24-C01 全树 grep 命中后 read 回读同一行（全树多步检索耗时高，放宽用例与等待预算） */
const c01 = fz('W24-C01', {
  timeoutMs: 900_000,
  async run(ctx) {
    // info 由工作区 RPC 写入唯一标记，确保默认根全树检索一定命中（不依赖种子固定路径）
    const rel = 'notes/w24-search-marker.txt';
    const marker = 'W24-GREP-MARK-7749';
    const write = await ctx.rpc.workspace('fs:writeFile', [rel, `${marker}\n`]);
    ctx.assertH('H-W24-C01-FILE-WRITE', write.ok === true, JSON.stringify(write.error ?? 'ok'));
    try {
      const r = await ctx.sendAndWait(
        ctx.thread,
        {
          text:
            `只做一次全树检索：用 grep 且 path 设为 '.'（默认仓库根）检索 ${marker}，` +
            '再用 read 读取命中行附近的上下文，最后告诉我它所在的文件路径和行号。',
        },
        { timeoutMs: 600_000 },
      );
      ctx.assertH('H-W24-C01-SEND', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
      // info idle 后再读消息：分步检索工具链结束后 onFinish 落库可能晚于空闲判定；
      // info 首轮 idle 超时则续等一次，避免在末段工具仍在执行时提前读取
      const idleAfter = r.idle.ok ? r.idle : await ctx.idle(ctx.thread, 300_000);
      const messages = await waitAssistantPersisted(ctx, ctx.thread);
      const idleOk = idleAfter.ok || messages.some((m) => m?.role === 'assistant');
      ctx.assertH('H-W24-C01-IDLE', idleOk, idleAfter.ok ? '空闲' : '助手消息已落库');
      const parts = toolParts(messages);
      const names = parts.map((p) => String(p.name ?? ''));
      const grepPart = findTool(parts, /grep/i);
      const readPart = findTool(parts, /read/i);
      ctx.assertH('H-W24-C01-GREP', Boolean(grepPart), `tools=${names.join(',') || '(无)'}`);
      ctx.assertH('H-W24-C01-READ', Boolean(readPart), `tools=${names.join(',') || '(无)'}`);
      ctx.assertH(
        'H-W24-C01-GREP-HIT',
        resultText(grepPart).includes(marker),
        resultText(grepPart).slice(0, 200),
      );
      ctx.assertH(
        'H-W24-C01-READ-HIT',
        resultText(readPart).includes(marker),
        resultText(readPart).slice(0, 200),
      );
      ctx.assertH(
        'H-W24-C01-TOOLS-OK',
        parts.every((p) => p.success !== false),
        JSON.stringify(parts.map((p) => `${p.name}:${p.success}`)),
      );
      const reply = ctx.lastText(messages).replace(/\\/g, '/');
      ctx.assertH(
        'H-W24-C01-REPLY',
        reply.includes(marker) && reply.includes('w24-search-marker.txt'),
        reply.slice(0, 200),
      );
      ctx.evidence.w24c01 = { tools: names, reply: reply.slice(0, 300) };
      return {};
    } finally {
      // info 清理临时标记，避免污染工作区
      await ctx.rpc.workspace('fs:removeEntry', [rel]).catch(() => undefined);
    }
  },
});

/** W24-C02 未知行为走 find 语义检索后 read 行区间（显式 find.enabled=on，语义检索多步放宽预算） */
const c02 = fz('W24-C02', {
  timeoutMs: 900_000,
  async run(ctx) {
    // info 显式开启 find：默认 auto 在无 native judge 时不注册该工具
    const before = await ctx.rpc.settings('get', {}).catch(() => null);
    const prevFind = before?.settings?.find;
    const enableFind = await ctx.rpc.settings('set', {
      settings: { find: { enabled: 'on' } },
    });
    ctx.assertH('H-W24-C02-FIND-ON', enableFind.ok === true, JSON.stringify(enableFind.error ?? 'ok'));
    try {
      const rel = 'src/w24-orbit.ts';
      const content = [
        '/** 轨道共振周期校准：按基础周期计算校准后的周期。 */',
        'export function computeOrbitResonance(period: number): number {',
        '  return period * 2;',
        '}',
        '',
      ].join('\n');
      const write = await ctx.rpc.workspace('fs:writeFile', [rel, content]);
      ctx.assertH('H-W24-C02-FILE-WRITE', write.ok === true, JSON.stringify(write.error ?? 'ok'));
      const tid = await ctx.createThread('FIND');
      const r = await ctx.sendAndWait(
        tid,
        {
          text:
            '我不知道位置：仓库里哪里实现了「轨道共振周期校准」？' +
            '先用 find 语义检索定位，再 read 报告的行区间，最后给出文件路径和函数名。',
        },
        { timeoutMs: 600_000 },
      );
      // info idle 后再读消息：检索多步 onFinish 落库可能晚于空闲判定；首轮 idle 超时则续等一次
      const idleAfter = r.idle.ok ? r.idle : await ctx.idle(tid, 300_000);
      const messages = await waitAssistantPersisted(ctx, tid);
      const idleOk = idleAfter.ok || messages.some((m) => m?.role === 'assistant');
      ctx.assertH('H-W24-C02-IDLE', idleOk, idleAfter.ok ? '空闲' : '助手消息已落库');
      const parts = toolParts(messages);
      const names = parts.map((p) => String(p.name ?? ''));
      const findPart = findTool(parts, /find/i);
      const readPart = findTool(parts, /read/i);
      ctx.assertH('H-W24-C02-FIND', Boolean(findPart), `tools=${names.join(',') || '(无)'}`);
      ctx.assertH('H-W24-C02-READ', Boolean(readPart), `tools=${names.join(',') || '(无)'}`);
      ctx.assertH(
        'H-W24-C02-FIND-HIT',
        resultText(findPart).includes('w24-orbit'),
        resultText(findPart).slice(0, 240),
      );
      ctx.assertH(
        'H-W24-C02-READ-HIT',
        resultText(readPart).includes('computeOrbitResonance'),
        resultText(readPart).slice(0, 240),
      );
      const reply = ctx.lastText(messages).replace(/\\/g, '/');
      ctx.assertH(
        'H-W24-C02-REPLY',
        reply.includes('w24-orbit.ts') && reply.includes('computeOrbitResonance'),
        reply.slice(0, 240),
      );
      ctx.evidence.w24c02 = { tools: names, reply: reply.slice(0, 300) };
      ctx.judgeThreads = [tid];
      return {};
    } finally {
      // info 还原 find 设置，避免污染后续用例
      await ctx.rpc.settings('set', {
        settings: { find: prevFind ?? { enabled: 'auto' } },
      }).catch(() => undefined);
    }
  },
});

/** W24-C03 list_dir + glob + read 浏览闭环 */
const c03 = fz('W24-C03', {
  timeoutMs: 300_000,
  async run(ctx) {
    const r = await ctx.sendAndWait(
      ctx.thread,
      {
        text:
          '先用 list_dir 查看仓库根目录，再用 glob 列出 docs 下所有 Markdown 文件，' +
          '最后用 read 读取其中一个文件的标题。只使用这三个工具。',
      },
      { timeoutMs: 180_000 },
    );
    ctx.assertH('H-W24-C03-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    const parts = toolParts(r.messages);
    const names = parts.map((p) => String(p.name ?? ''));
    const listPart = findTool(parts, /list_?dir/i);
    const globPart = findTool(parts, /glob/i);
    const readPart = findTool(parts, /read/i);
    ctx.assertH('H-W24-C03-LIST', Boolean(listPart), `tools=${names.join(',') || '(无)'}`);
    ctx.assertH('H-W24-C03-GLOB', Boolean(globPart), `tools=${names.join(',') || '(无)'}`);
    ctx.assertH('H-W24-C03-READ', Boolean(readPart), `tools=${names.join(',') || '(无)'}`);
    ctx.assertH(
      'H-W24-C03-LIST-ROOT',
      resultText(listPart).includes('docs'),
      resultText(listPart).slice(0, 200),
    );
    ctx.assertH(
      'H-W24-C03-GLOB-MD',
      /\.md/i.test(resultText(globPart)) && resultText(globPart).includes('docs'),
      resultText(globPart).slice(0, 240),
    );
    ctx.assertH(
      'H-W24-C03-TOOLS-OK',
      parts.every((p) => p.success !== false),
      JSON.stringify(parts.map((p) => `${p.name}:${p.success}`)),
    );
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W24-C03-REPLY', reply.includes('#'), reply.slice(0, 200));
    ctx.evidence.w24c03 = { tools: names, reply: reply.slice(0, 300) };
    return {};
  },
});

/** W24-C04 write → read → edit → read 回读闭环 */
const c04 = fz('W24-C04', {
  timeoutMs: 300_000,
  async run(ctx) {
    const rel = 'notes/w24-tool-loop.md';
    const r = await ctx.sendAndWait(
      ctx.thread,
      {
        text:
          `新建文件 ${rel}，内容写一行 W24-WRITE-OK；然后 read 该文件拿到段头，` +
          '用 edit 把这一行改成 W24-EDIT-OK；最后再 read 确认。只回复最终内容。',
      },
      { timeoutMs: 180_000 },
    );
    ctx.assertH('H-W24-C04-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    const parts = toolParts(r.messages);
    const names = parts.map((p) => String(p.name ?? ''));
    const writePart = findTool(parts, /write/i);
    const editPart = findTool(parts, /edit/i);
    const readPart = findTool(parts, /read/i);
    ctx.assertH('H-W24-C04-WRITE', Boolean(writePart), `tools=${names.join(',') || '(无)'}`);
    ctx.assertH('H-W24-C04-EDIT', Boolean(editPart), `tools=${names.join(',') || '(无)'}`);
    ctx.assertH('H-W24-C04-READ', Boolean(readPart), `tools=${names.join(',') || '(无)'}`);
    ctx.assertH(
      'H-W24-C04-TOOLS-OK',
      parts.every((p) => p.success !== false),
      JSON.stringify(parts.map((p) => `${p.name}:${p.success}`)),
    );
    const disk = await ctx.rpc.workspace('fs:readFile', [rel]);
    const diskContent = disk.ok === true ? String(disk.content ?? '') : '';
    ctx.assertH(
      'H-W24-C04-DISK',
      disk.ok === true && diskContent.includes('W24-EDIT-OK') && !diskContent.includes('W24-WRITE-OK'),
      diskContent.slice(0, 200),
    );
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-W24-C04-REPLY', reply.includes('W24-EDIT-OK'), reply.slice(0, 200));
    ctx.evidence.w24c04 = { tools: names, disk: diskContent.slice(0, 200), reply: reply.slice(0, 300) };
    return {};
  },
});

/** 本波次用例：W24 覆盖高频工具调用闭环 */
export default {
  wave: 'W24',
  title: 'IDE 高频工具调用与检索闭环',
  cases: [c01, c02, c03, c04],
};
