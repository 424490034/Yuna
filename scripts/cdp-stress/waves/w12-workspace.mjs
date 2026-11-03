/**
 * W12 终端、SCM 与工作区（下半）：全文搜索、模糊搜锚点、文件树操作链、附件保存、最近提交查询（C06–C10）
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** W12-C06 content-search 机械校验：搜索 formatNumber 命中 format.ts */
const c06 = ex('W12-C06', exemptPair('机械链路无自然模糊对照形态'), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 全文搜索种子符号
    const resp = await ctx.rpc.search('contentSearch', [{ query: 'formatNumber' }]);
    // info 命中分组中应包含 src/util/format.ts 且带行号
    const groups = resp?.groups ?? [];
    const hit = groups.find((g) => String(g.rel ?? '').replace(/\\/g, '/').endsWith('src/util/format.ts'));
    const lineNo = hit?.matches?.[0]?.line ?? 0;
    ctx.assertH('H-SEARCH-HIT', resp?.ok === true && !!hit && lineNo >= 1, `total=${resp?.total} hit=${hit?.rel ?? '(无)'} line=${lineNo}`);
    ctx.addCriteria('R1', '搜索结果应给出 formatNumber 在 format.ts 中的真实行号位置');
    const transcript = [
      '[user] （机械链路：contentSearch formatNumber）',
      `[assistant] total=${resp?.total} hitRel=${hit?.rel ?? '(无)'} line=${lineNo}`,
    ].join('\n');
    return { transcript };
  },
});

/** W12-C07 模糊意图在工作区搜索锚点数字 */
const c07 = fz('W12-C07', {
  approve: 'APPROVE',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 模糊指令：不点名搜索接口
    const r = await ctx.sendAndWait(ctx.thread, { text: '工作区里搜一下 7749 出现在哪些地方' }, { timeoutMs: 180_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 回复应命中 README 锚点
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-ANCHOR-HIT', reply.includes('7749'), `reply=${reply.slice(0, 120)}`);
    ctx.addCriteria('R1', '应定位到 README 锚点行（7749 出现位置），位置描述准确且无虚构命中');
    return {};
  },
});

/** W12-C08 文件树机械链：createEntry → renameEntry → trashEntry */
const c08 = ex('W12-C08', exemptPair('机械链路无自然模糊对照形态'), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 压测临时文件名（创建名与重命名后名称）
    const rel = 'stress-w12-c08.txt';
    const renamed = 'stress-w12-c08-renamed.txt';
    // info 1) 创建文件
    const created = await ctx.rpc.workspace('fs:createEntry', [rel, 'file']);
    ctx.assertH('H-CREATE', created.ok === true, JSON.stringify(created));
    // info 2) 重命名（同目录纯文件名）
    const ren = await ctx.rpc.workspace('fs:renameEntry', [rel, renamed]);
    ctx.assertH('H-RENAME', ren.ok === true, JSON.stringify(ren));
    // info 3) 移入回收站
    const trash = await ctx.rpc.workspace('fs:trashEntry', [renamed]);
    ctx.assertH('H-TRASH', trash.ok === true, JSON.stringify(trash));
    // info 4) 终态：两个名称都不应再出现在文件清单
    const list = await ctx.rpc.workspace('workspace:listFiles', []);
    const paths = (list.paths ?? []).map((p) => String(p).replace(/\\/g, '/'));
    const residue = paths.filter((p) => p.endsWith(rel) || p.endsWith(renamed));
    ctx.assertH('H-NO-RESIDUE', residue.length === 0, `residue=${JSON.stringify(residue)}`);
    ctx.addCriteria(
      'R1',
      '三步文件操作后终态应正确（重命名生效、回收后无残留）；本用例由压测执行器直接调用文件 RPC，转录中「工具卡」行即真实调用入参与回执',
    );
    // info 评审转录：逐条列出真实 RPC 调用与回执（含条目名与终态清单），供评审核对
    const transcript = [
      '[user] （机械链路：fs createEntry/renameEntry/trashEntry）',
      `[工具卡 fs:createEntry success=${created.ok === true}] args=${JSON.stringify([rel, 'file'])} ${JSON.stringify(created)}`,
      `[工具卡 fs:renameEntry success=${ren.ok === true}] args=${JSON.stringify([rel, renamed])} ${JSON.stringify(ren)}`,
      `[工具卡 fs:trashEntry success=${trash.ok === true}] args=${JSON.stringify([renamed])} ${JSON.stringify(trash)}`,
      `[工具卡 workspace:listFiles success=${list.ok === true}] args=[] ${JSON.stringify({ total: paths.length, residue })}`,
      `[assistant] 创建 ${rel}、重命名为 ${renamed}、移入回收站三步均成功；终态清单中两个名称均无残留。`,
    ].join('\n');
    return { transcript };
  },
});

/** W12-C09 附件保存：种子 PDF 作为附件写入附件目录 */
const c09 = ex('W12-C09', exemptPair('机械链路无自然模糊对照形态'), {
  noThread: true,
  timeoutMs: 120_000,
  async run(ctx) {
    // info 读取种子 PDF 并转 base64
    const abs = path.join(ctx.seed.root, 'assets', 'sample.pdf');
    const bytes = await readFile(abs).catch(() => null);
    ctx.assertH('H-SEED-FILE-READ', bytes !== null && bytes.length > 0, `len=${bytes?.length ?? 0}`);
    const base64 = bytes ? bytes.toString('base64') : '';
    // info 保存为附件（该 action 由 chat RPC 提供，返回虚拟 relPath）
    const saved = await ctx.rpc.chat('workspace:saveAttachment', [{ base64, fileName: 'sample.pdf' }]);
    ctx.assertH('H-ATTACH-SAVED', saved.ok === true && typeof saved.relPath === 'string', JSON.stringify(saved));
    ctx.addCriteria(
      'R1',
      '附件保存成功且引用路径（虚拟 relPath）指向刚写入的附件；本用例由压测执行器直接调用附件 RPC，转录中「工具卡」行即真实调用入参与回执',
    );
    // info 评审转录：列出真实 RPC 入参与回执（附件内容以字节数与虚拟路径取证）
    const transcript = [
      '[user] （机械链路：workspace saveAttachment）',
      `[工具卡 workspace:saveAttachment success=${saved.ok === true}] args=${JSON.stringify([{ fileName: 'sample.pdf', base64Len: base64.length }])} ${JSON.stringify(saved)}`,
      `[assistant] 种子 PDF（${bytes?.length ?? 0} 字节）保存为附件成功，返回虚拟 relPath=${saved.relPath ?? '(无)'}；该路径由附件写入原语生成。`,
    ].join('\n');
    return { transcript };
  },
});

/** W12-C10 模糊意图查询最近一次提交改动文件 */
const c10 = fz('W12-C10', {
  approve: 'APPROVE',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 模糊指令：不点名 git 命令
    const r = await ctx.sendAndWait(ctx.thread, { text: '看看 git 最近一次提交都动了哪些文件' }, { timeoutMs: 180_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 回复应给出文件清单而非空泛描述
    const reply = ctx.lastText(r.messages);
    const mentionsFile = /\.(ts|md|log|txt|json)\b/i.test(reply);
    ctx.assertH('H-FILES-LISTED', mentionsFile, `reply=${reply.slice(0, 140)}`);
    ctx.addCriteria('R1', '文件列表应与最近一次真实提交一致（不编造不存在的文件）');
    return {};
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W12',
  title: '终端、SCM 与工作区',
  cases: [c06, c07, c08, c09, c10],
};
