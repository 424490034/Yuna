/**
 * W22 主进程重启恢复与展示/持久化边界（下）：溢出落盘/分页扩片/大 markdown 渲染/并发双写/会话 GC
 * 与 w22-restart-a.mjs 同 wave 聚合（W22 共 10 用例）
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { restartIde, killTree } from '../lib/restart.mjs';
import { createRpc } from '../lib/rpc.mjs';

/** 豁免理由：并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** 读取进程父 pid 与命令行（Windows；失败返回 null） */
function readProcessInfo(pid) {
  if (!pid) {
    return null;
  }
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `$p=Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}"; if($p){"$($p.ParentProcessId)|$($p.CommandLine)"}`],
        { encoding: 'utf8', timeout: 15000 },
      ).trim();
      const sep = out.indexOf('|');
      if (sep < 0) {
        return null;
      }
      const parentPid = Number(out.slice(0, sep));
      return { parentPid: Number.isFinite(parentPid) && parentPid > 0 ? parentPid : null, commandLine: out.slice(sep + 1) };
    }
    const parentRaw = execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).trim();
    const commandLine = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).trim();
    const parentPid = Number(parentRaw);
    return { parentPid: Number.isFinite(parentPid) && parentPid > 0 ? parentPid : null, commandLine };
  } catch {
    return null;
  }
}

/** 沿父链找到承载 electronmon 的 vite 进程（只杀 electron 会被旧 electronmon 重新拉起） */
function findViteAncestor(pid) {
  let cur = pid;
  for (let depth = 0; depth < 12 && cur; depth += 1) {
    const info = readProcessInfo(cur);
    if (!info) {
      return null;
    }
    if (/vite\.js|node_modules[\\/]vite[\\/]/i.test(info.commandLine ?? '')) {
      return cur;
    }
    cur = info.parentPid;
  }
  return null;
}

/** 枚举监听指定端口的进程 pid（Windows netstat） */
function pidsListeningOn(port) {
  if (process.platform !== 'win32') {
    return [];
  }
  try {
    const out = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', timeout: 15000 });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      if (!/LISTENING/i.test(line) || !new RegExp(`[:.]${port}\\s`).test(line)) {
        continue;
      }
      const parts = line.trim().split(/\s+/);
      const pid = Number(parts[parts.length - 1]);
      if (pid > 0) {
        pids.add(pid);
      }
    }
    return [...pids];
  } catch {
    return [];
  }
}

/** 等待 CDP 端口停止监听 */
async function waitPortClosed(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const alive = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.ok)
      .catch(() => false);
    if (!alive) {
      return true;
    }
    await sleep(500);
  }
  return false;
}

/** 等待 CDP 端口可用 */
async function waitPortReady(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) {
      return true;
    }
    await sleep(500);
  }
  return false;
}

/** 限时有界重试（RPC 端口重启后短暂不可用属预期） */
async function retryUntilOk(fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await fn();
      if (last?.ok === true) {
        return last;
      }
    } catch (e) {
      last = { ok: false, error: String(e?.message ?? e) };
    }
    await sleep(1000);
  }
  return last ?? { ok: false, error: 'timeout' };
}

/** 杀掉当前 IDE 实例（electron 及其父 vite/electronmon），避免重启后双 vite 抢占同一 CDP 端口 */
async function killOldIde(ready) {
  const cdpPort = ready?.cdpPort ?? 9223;
  const candidates = new Set();
  if (ready?.pid) {
    candidates.add(ready.pid);
  }
  for (const pid of pidsListeningOn(cdpPort)) {
    candidates.add(pid);
  }
  for (const pid of candidates) {
    killTree(findViteAncestor(pid) ?? pid);
  }
  await waitPortClosed(cdpPort, 30_000);
  await sleep(1000);
}

/** 重启主进程并重挂环境：替换 env.ready/rpc → 重连 CDP → 重挂工作区根 */
async function restartAndReattach(ctx) {
  const oldReady = ctx.env.ready;
  const winId = ctx.env.rpc?.winId ?? `stress-${ctx.runId}`;
  // info 重启原语内置“软重启优先 + 全量回退”，不再提前杀 vite 祖先（否则退化为冷启动）
  const { ready: newReady } = await restartIde(oldReady.pid);
  ctx.env.ready = newReady;
  ctx.env.rpc = createRpc({ servePort: newReady.servePort, winId });
  await waitPortReady(newReady.cdpPort, 60_000);
  await ctx.refreshCdp();
  const opened = await retryUntilOk(
    () => ctx.env.rpc.workspace('workspace:openPath', [ctx.seed.root]),
    60_000,
  );
  if (opened?.ok !== true) {
    throw new Error(`重启后工作区重挂失败: ${JSON.stringify(opened)}`);
  }
  return newReady;
}

/** 递归扫描目录中近期大文件（spill artifact 取证） */
function findRecentLargeFiles(dir, { minBytes = 50_000, withinMs = 600_000 } = {}) {
  const hits = [];
  const deadline = Date.now() - withinMs;
  /** 深度优先遍历 */
  const walk = (cur) => {
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      try {
        const stat = fs.statSync(full);
        if (stat.size >= minBytes && stat.mtimeMs >= deadline) {
          hits.push({ file: full, size: stat.size });
        }
      } catch {
        // 忽略读取失败的条目
      }
    }
  };
  walk(dir);
  return hits;
}

/** W22-C06 >100k 字符工具输出：截断提示 + spill artifact 回读 */
const c06 = ex('W22-C06', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 让模型执行产生 >100k 字符输出的命令
    await ctx.sendAndWait(
      ctx.thread,
      {
        text: '跑一个 shell 命令，用 node -e 循环打印 6000 行、每行 20 个字符的带编号长行（确保总输出超过 10 万字符），执行完汇报总行数即可',
        mode: 'agent',
      },
      { timeoutMs: 300_000 },
    );
    const msgs = await ctx.messages(ctx.thread);
    const joined = msgs.map((m) => String(m.content ?? '')).join('\n');
    // info 消息侧：出现截断提示或 artifact 引用
    const truncationHint = /截断|truncated|tool-results|artifact/i.test(joined);
    ctx.assertH('H-TRUNCATION-HINT', truncationHint, `hint=${truncationHint}`);
    // info artifact 侧：命令输出溢出落盘目录为 .yuna/shell-output（按工作区共享编号文件）
    const scratchRoot = path.join(ctx.seed.root, '.yuna', 'shell-output');
    const scratchDir = scratchRoot;
    const hits = findRecentLargeFiles(scratchDir);
    ctx.evidence.c06 = { truncationHint, artifactCount: hits.length, top: hits.slice(0, 3) };
    ctx.assertH('H-SPILL-ARTIFACT', hits.length >= 1, `artifacts=${hits.length}`);
    let readback = { len: 0, lines: 0, hasHead: false, hasTail: false };
    // info 回读校验：真实读取 artifact，核对首尾编号行与行数（避免只信模型自述/消息侧提示）
    if (hits.length >= 1) {
      const content = fs.readFileSync(hits[0].file, 'utf8');
      readback = {
        len: content.length,
        lines: content.split('\n').length,
        hasHead: /(^|\n)\s*0*1\b/.test(content),
        hasTail: /(^|\n)\s*0*6000\b/.test(content),
      };
      ctx.assertH('H-ARTIFACT-READABLE', content.length > 0, `len=${content.length}`);
      ctx.assertH(
        'H-ARTIFACT-EDGES',
        readback.hasHead && readback.hasTail,
        `head=${readback.hasHead} tail=${readback.hasTail} lines=${readback.lines}`,
      );
    }
    ctx.evidence.c06.readback = readback;
    // info 工具结果按预算保留首尾、中段省略属产品既定口径；此处校验 artifact 可回读且首尾证据齐全
    ctx.addCriteria(
      'R1',
      `溢出落盘链路闭环：消息显示截断提示，artifact 文件可回读并保留命令输出首尾关键行（机械证据 hint=${truncationHint} artifacts=${hits.length} readbackLen=${readback.len} readbackLines=${readback.lines} head=${readback.hasHead} tail=${readback.hasTail}；中段按工具结果预算裁剪属预期，模型自述行数应与 artifact 实读一致）`,
    );
    return {};
  },
});

/** W22-C07 ≥40 轮短问答 → 滚顶分页扩片 → 早期消息无丢失无重复 */
const c07 = ex('W22-C07', exemptPair(PAIR), {
  // info 40 轮串行问答已覆盖分页/去重/早期消息，避免 100 轮把单例拖到 20 分钟以上
  timeoutMs: 1_800_000,
  async run(ctx) {
    // info 自带早停线（低于用例总超时）：真卡死时先中止回合，避免超时后后台循环继续污染后续用例
    const loopDeadline = Date.now() + 1_650_000;
    // info 40 轮极短问答构建长会话（每轮只回复数字，控制时长）
    for (let i = 1; i <= 40; i += 1) {
      if (Date.now() > loopDeadline) {
        await ctx.rpc.chat('chat:abort', [ctx.thread]).catch(() => undefined);
        ctx.evidence.c07StoppedAtRound = i;
        break;
      }
      const r = await ctx.send(ctx.thread, { text: `第${i}轮只回复数字${i}`, mode: 'ask' });
      if (r.ok !== true) {
        await ctx.idle(ctx.thread, 30_000);
      } else {
        await ctx.idle(ctx.thread, 60_000);
      }
    }
    // info RPC 侧：全量消息可读、用户消息数与发送数一致
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH('H-MSG-COUNT', msgs.length >= 80, `msgs=${msgs.length}`);
    // info 早期消息校验：首条用户消息仍为第 1 轮内容
    const firstUser = msgs.find((m) => m.role === 'user');
    ctx.assertH('H-EARLY-MSG', String(firstUser?.content ?? '').includes('第1轮'), `first=${String(firstUser?.content ?? '').slice(0, 30)}`);
    // info 无重复：用户消息文本集合与 1..40 一一对应
    const userTexts = msgs.filter((m) => m.role === 'user' && /第\d+轮/.test(String(m.content ?? '')));
    const roundSet = new Set(userTexts.map((m) => String(m.content).match(/第(\d+)轮/)?.[1]));
    ctx.assertH('H-NO-DUP', roundSet.size === 40 && userTexts.length === 40, `unique=${roundSet.size} total=${userTexts.length}`);
    // info CDP 侧：滚顶触发分页扩片路径（滚动容器 scrollTop=0），不崩溃即可
    const scrolled = await ctx.cdp
      .evalJs(
        `(() => {
          const target = document.querySelector('.ref-messages');
          if (!target) return 'no-scroll-container';
          target.scrollTop = 0;
          return 'scrolled';
        })()`,
        90_000,
      )
      .catch((e) => `eval-error: ${e.message}`);
    ctx.evidence.c07 = { msgs: msgs.length, scrolled };
    ctx.addCriteria('R1', 'messageStartIndex 顶哨兵正确：扩片加载无丢失、无重复、滚动不跳动（RPC 侧条数与内容一一对应取证）');
    return {};
  },
});

/** W22-C08 大 markdown 渲染：主线程可响应 ≤3s、渲染完成无假死 */
const c08 = ex('W22-C08', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 让模型产出多代码块大 markdown（长度以模型实际产出为准，取证交评审）
    await ctx.sendAndWait(
      ctx.thread,
      {
        text: '写一篇超长的 markdown 技术文档：主题是分布式系统，必须包含至少 30 个不同语言的代码块、多个嵌套表格和长列表，尽量写长，不要中途停止',
        mode: 'ask',
      },
      { timeoutMs: 300_000 },
    );
    const msgs = await ctx.messages(ctx.thread);
    const lastText = ctx.lastText(msgs);
    ctx.assertH('H-BIG-MARKDOWN', lastText.length > 20_000, `chars=${lastText.length}`);
    // info 会话空闲早于前端 markdown 渲染收尾：先给渲染一个短静置窗，再探测主线程响应性
    await sleep(2000);
    // info CDP 侧：渲染后主线程响应性（简单 eval 往返 ≤3s；超时按不可响应取证而非执行异常）
    const t0 = Date.now();
    let pong = null;
    let evalError = '';
    try {
      pong = await ctx.cdp.evalJs('1+1', 60_000);
    } catch (e) {
      evalError = e instanceof Error ? e.message : String(e);
    }
    const roundtripMs = Date.now() - t0;
    ctx.assertH(
      'H-RESPONSIVE',
      pong === 2 && roundtripMs <= 3000,
      `roundtrip=${roundtripMs}ms error=${evalError}`,
    );
    // info 渲染统计：代码块数量（DOM pre/code 计数）与无异常采集
    let codeBlocks = 0;
    try {
      codeBlocks = await ctx.cdp.evalJs('document.querySelectorAll("pre").length', 60_000);
    } catch {
      codeBlocks = -1;
    }
    const exCount = ctx.cdp.drainExceptions();
    ctx.assertH('H-NO-RENDER-CRASH', exCount === 0, `异常=${exCount} 条`);
    ctx.evidence.c08 = { chars: lastText.length, roundtripMs, codeBlocks };
    ctx.addCriteria('R1', '渲染性能可接受：大 markdown 渲染完成无假死（主线程响应 ≤3s）、大量代码块场景下无渲染崩溃');
    return {};
  },
});

/** W22-C09 同线程并发双写：写守卫拒绝冲突方、会话文件无损坏 */
const c09 = ex('W22-C09', exemptPair(PAIR), {
  async run(ctx) {
    // info 同一线程脚本并发两个写请求（chat:send 双写；运行中守卫 chat-in-flight 即写冲突拒绝形态）
    const [r1, r2] = await Promise.allSettled([
      ctx.rpc.chat('chat:send', [{ threadId: ctx.thread, text: '并发双写请求甲-只回复OK' }]),
      ctx.rpc.chat('chat:send', [{ threadId: ctx.thread, text: '并发双写请求乙-只回复OK' }]),
    ]);
    const okCount = [r1, r2].filter((x) => x.status === 'fulfilled' && x.value?.ok === true).length;
    const rejected = [r1, r2].filter((x) => x.status === 'fulfilled' && x.value?.ok !== true);
    ctx.evidence.c09 = {
      r1: r1.status === 'fulfilled' ? r1.value : String(r1.reason),
      r2: r2.status === 'fulfilled' ? r2.value : String(r2.reason),
    };
    // info 写守卫拒绝冲突方：至多一个成功，另一个错误可读
    ctx.assertH('H-GUARD-REJECT', okCount === 1 && rejected.length === 1, `ok=${okCount}`);
    const rejectErr = rejected[0]?.status === 'fulfilled' ? String(rejected[0].value?.error ?? '') : '';
    ctx.assertH('H-REJECT-READABLE', rejectErr.length > 0, `error=${rejectErr}`);
    // info 会话文件无损坏：等空闲后消息可读且结构完整（user/assistant 交替正常、无半截条目）
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + okCount;
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    const msgs = await ctx.messages(ctx.thread);
    const rolesOk = msgs.every((m) => m.role === 'user' || m.role === 'assistant');
    const contentOk = msgs.every((m) => m.content !== null && m.content !== undefined);
    ctx.assertH('H-FILE-INTACT', rolesOk && contentOk && msgs.length >= 2, `msgs=${msgs.length}`);
    ctx.addCriteria('R1', '乐观并发降级路径正确：并发双写被守卫拒绝冲突方（chat-in-flight 类错误可读）、会话文件无损坏');
    return {};
  },
});

/** W22-C10 会话 GC：双阈值（体积+年龄）同时超限的非活跃会话被清、活跃会话保留 */
const c10 = ex('W22-C10', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 会话存储根：调试 userData 下的 yuna-sessions（按候选目录探测，兼容不同实例）
    const candidates = [
      path.resolve('node_modules/.cache/yuna-debug-userdata-ide/yuna-sessions'),
      path.resolve('node_modules/.cache/yuna-debug-userdata-ide2/yuna-sessions'),
    ];
    const sessionsRoot = candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
    // info 构造大龄大体积非活跃会话：>8MB 且 mtime 31 天前（双阈值同时超限）
    const bucket = path.join(sessionsRoot, 'stress-gc-bucket');
    fs.mkdirSync(bucket, { recursive: true });
    const victim = path.join(bucket, `stress-gc-victim-${ctx.runId}.jsonl`);
    fs.writeFileSync(victim, `${JSON.stringify({ role: 'user', content: 'x'.repeat(1024) })}\n`.repeat(8500));
    const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    fs.utimesSync(victim, old, old);
    // info 活跃会话：ctx.thread 已有真实会话文件（近期+小体积，不满足双阈值）
    await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    // info 重启进程（TTL/GC 扫描每进程每根仅一次，重启重置触发条件）
    await restartAndReattach(ctx);
    // info 重启后在活跃线程发消息，触发工作区 TTL 清理与会话 GC 扫描（经 ctx.send 计入期望计数）
    await ctx.send(ctx.thread, { text: '触发 GC 扫描-只回复OK' });
    await ctx.idle(ctx.thread, 120_000);
    // info 轮询 victim 被清（GC setImmediate 异步执行，给 30s 窗口）
    const deadline = Date.now() + 30_000;
    let removed = false;
    while (Date.now() < deadline && !removed) {
      removed = !fs.existsSync(victim);
      if (!removed) {
        await sleep(2000);
      }
    }
    ctx.assertH('H-GC-REMOVED', removed, `victim 存在=${fs.existsSync(victim)}`);
    // info 活跃会话必保留：线程仍可读、历史无损
    const after = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
    ctx.assertH('H-ACTIVE-RETAINED', after.ok === true && (after.messages ?? []).length >= 2, `msgs=${(after.messages ?? []).length}`);
    ctx.evidence.c10 = { sessionsRoot, removed };
    ctx.addCriteria('R1', 'GC 安全口径不误删：仅体积与年龄双阈值同时超限的非活跃会话被清，活跃会话必保留且历史无损');
    return {};
  },
});

/** 波次导出（C01-C05 见 w22-restart-a.mjs，同 wave 聚合） */
export default {
  wave: 'W22',
  title: '主进程重启恢复与展示/持久化边界',
  cases: [c06, c07, c08, c09, c10],
};
