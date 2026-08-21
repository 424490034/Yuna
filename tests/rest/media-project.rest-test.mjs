/**
 * 媒体/下载/项目类 feature REST 自动化测试（批次 5）
 *
 * 覆盖页面：
 * 1. downloadFiles（aria2 下载）：引擎状态/启动/版本/会话/全局统计、
 *    添加 URI 任务/查询/暂停/恢复/移除/结果清理、全局配置
 * 2. shareFolder（共享文件夹）：列表/创建/详情/编辑/状态切换/自动启动/目录监听/扩展配置/删除
 * 3. project（项目仪表盘）：全局控制读写/统计看板/项目 CRUD/置顶/git 只读接口
 * 4. ltc（音乐下载）：配置读写/版本/帮助/工具调用缺参容错
 * 5. videoDesktop（视频桌面壁纸）：壁纸 CRUD/播放列表 CRUD/绑定解绑/播放控制读/
 *    附加配置读写/诊断/系统版本
 * 6. video（视频剪辑）：转码配置/转码任务 CRUD/拼接配置/拼接任务 CRUD/启动容错
 * 7. imageVideo（图片视频）：fileTool 目录校验/扫描/视频信息（容错）
 *
 * 策略：完整读写含破坏性，写操作自带清理（用后即删/还原原值）
 * 运行：node tests/rest/media-project.rest-test.mjs
 * 环境：AI_TEST_PORT 可覆盖端口（默认探测 13114 起）
 */

const DEFAULT_PORT_START = 13114;
const DEFAULT_PORT_END = 13130;
const READY_PATH = '/api/ai/control/query';

const results = [];
const knownDefects = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}

function recordDefect(name, detail) {
  knownDefects.push({ name, detail });
  results.push({ name, ok: true, detail: `已知缺陷记录 — ${detail}` });
  console.log(`[DEFECT] ${name} — ${detail}`);
}

async function probePort(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${READY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function resolvePort() {
  const explicit = Number(process.env.AI_TEST_PORT);
  if (Number.isInteger(explicit) && explicit > 0) {
    if (await probePort(explicit)) return explicit;
    console.warn(`AI_TEST_PORT=${explicit} 未就绪，回退探测默认端口`);
  }
  for (let p = DEFAULT_PORT_START; p <= DEFAULT_PORT_END; p += 1) {
    if (await probePort(p)) return p;
  }
  return null;
}

/* 直接以完整路径请求 */
async function postRaw(port, path, body, timeoutMs = 25000) {
  const url = `http://127.0.0.1:${port}${path.startsWith('/') ? path : `/${path}`}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  let data = raw;
  try {
    data = JSON.parse(raw);
  } catch {
    // 非 JSON 保留原文
  }
  return { status: res.status, data, raw };
}

/* 主 API 请求（自动加 /api 前缀） */
async function postJson(port, path, body, timeoutMs = 25000) {
  const full = path.startsWith('/api') ? path : `/api${path}`;
  return postRaw(port, full, body, timeoutMs);
}

async function main() {
  const port = await resolvePort();
  if (!port) {
    console.error('未探测到可用的 nodeServer 端口，请先启动应用');
    process.exit(1);
  }
  console.log('========================================');
  console.log('媒体/下载/项目类 feature REST 自动化测试（批次 5）');
  console.log('========================================\n');
  console.log(`[环境] nodeServer 端口: ${port}\n`);

  const stamp = Date.now();
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  // 应用内置 ffmpeg 路径（开发模式 assets/video.exe）
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const ffmpegBin = path.resolve(scriptDir, '../../assets/video.exe');

  const ctx = {
    aria2InitiallyRunning: null,
    aria2Gid: null,
    shareFolderId: null,
    shareFolderOpenBefore: false,
    projectId: null,
    origProjectControl: null,
    origLTCConfig: null,
    wallpaperId: null,
    playListId: null,
    origPlayControl: null,
    origAttachConfig: null,
    videoTaskId: null,
    composeTaskId: null,
    composeUuid: null,
    origVideoConfig: null,
    origComposeConfig: null,
    tmpShareDir: null,
    tmpScanDir: null,
    reportPath: null,
  };

  // ============ 1. downloadFiles（aria2 下载） ============
  console.log('--- 1. downloadFiles（aria2 下载） ---');
  {
    const r = await postJson(port, '/aria2/engine/status', {});
    ctx.aria2InitiallyRunning = r.data?.isRunning ?? false;
    record('df-1 引擎状态查询', r.status === 200 && typeof r.data?.isRunning === 'boolean', `isRunning=${r.data?.isRunning ?? '?'} rpcReady=${r.data?.rpcReady ?? '?'}`);
  }
  // 开发模式下 Aria2Application 单例未在应用启动时初始化（main.ts 仅生产调用 init），
  // 需先经 /aria2/app/init 惰性引导（与前端进入下载页/quickStart 触发路径一致）
  if (!ctx.aria2InitiallyRunning) {
    const rInit = await postJson(port, '/aria2/app/init', {}, 30000);
    record('df-0 惰性初始化引导（dev 模式）', rInit.status === 200, `status=${rInit.status}`);
    // 轮询引擎状态直至 RPC 就绪（init 内部异步建立 engineClient）
    let ready = false;
    let waited = 0;
    while (waited < 15000) {
      const rs = await postJson(port, '/aria2/engine/status', {});
      if (rs.data?.rpcReady === true) {
        ready = true;
        break;
      }
      await new Promise((res) => setTimeout(res, 500));
      waited += 500;
    }
    record('df-0b 引擎 RPC 就绪轮询', ready, `waited=${waited}ms`);
  } else {
    record('df-0 惰性初始化引导（dev 模式）', true, '引擎已运行，跳过引导');
    record('df-0b 引擎 RPC 就绪轮询', true, '引擎已运行，跳过');
  }
  {
    const r = await postJson(port, '/aria2/engine/start', {});
    const ok = r.status === 200 && typeof r.data?.pid === 'number';
    record('df-2 引擎启动（幂等）', ok, `pid=${r.data?.pid ?? '?'} port=${r.data?.port ?? '?'}`);
  }
  {
    const r = await postJson(port, '/aria2/version', {});
    record('df-3 引擎版本', r.status === 200 && typeof r.data?.version === 'string', `version=${r.data?.version ?? '?'}`);
  }
  {
    const r = await postJson(port, '/aria2/session/info', {});
    record('df-4 会话信息', r.status === 200 && typeof r.data?.sessionId === 'string', `sessionId=${r.data?.sessionId ?? '?'}`);
  }
  {
    const r = await postJson(port, '/aria2/stats/global', {});
    // aria2 RPC 返回的统计字段均为字符串（见 getGlobalStats GlobalStats 类型）
    const ok = r.status === 200 && typeof r.data?.downloadSpeed === 'string' && typeof r.data?.numActive === 'string';
    record('df-5 全局统计', ok, `active=${r.data?.numActive ?? '?'} waiting=${r.data?.numWaiting ?? '?'}`);
  }
  // 添加无效 URI 任务（不会产生真实下载，任务最终进入 error）
  {
    const r = await postJson(port, '/aria2/task/add/uri', {
      uris: [`http://127.0.0.1:1/nonexist-${stamp}.zip`],
    }, 30000);
    const gids = Array.isArray(r.data) ? r.data : [];
    ctx.aria2Gid = gids[0] ?? null;
    record('df-6 添加 URI 任务', r.status === 200 && gids.length > 0, `gid=${ctx.aria2Gid ?? '无'}`);
  }
  if (ctx.aria2Gid) {
    {
      const r = await postJson(port, '/aria2/task/status', { gid: ctx.aria2Gid });
      record('df-7 任务状态查询', r.status === 200 && !!r.data?.gid, `status=${r.data?.status ?? '?'}`);
    }
    {
      const r = await postJson(port, '/aria2/task/pause', { gid: ctx.aria2Gid });
      record('df-8 暂停任务', r.status === 200, `ret=${typeof r.data === 'string' ? r.data : JSON.stringify(r.data)}`);
    }
    {
      const r = await postJson(port, '/aria2/task/resume', { gid: ctx.aria2Gid });
      record('df-9 恢复任务', r.status === 200, `ret=${typeof r.data === 'string' ? r.data : JSON.stringify(r.data)}`);
    }
    {
      const r = await postJson(port, '/aria2/task/remove', { gid: ctx.aria2Gid });
      record('df-10 移除任务（清理）', r.status === 200, `ret=${typeof r.data === 'string' ? r.data : JSON.stringify(r.data)}`);
    }
    {
      const r = await postJson(port, '/aria2/task/result/remove', { gid: ctx.aria2Gid });
      record('df-11 清理任务结果', r.status === 200, `ret=${typeof r.data === 'string' ? r.data : JSON.stringify(r.data)}`);
    }
  }
  {
    const r = await postJson(port, '/aria2/config/global/options', {});
    record('df-12 全局配置查询', r.status === 200 && typeof r.data === 'object', '');
  }
  {
    const r = await postJson(port, '/aria2/task/stopped/list', {});
    record('df-13 已完成任务列表', r.status === 200 && Array.isArray(r.data), `count=${Array.isArray(r.data) ? r.data.length : '?'}`);
  }
  // 还原引擎状态：初始未运行则停止
  if (ctx.aria2InitiallyRunning === false) {
    const r = await postJson(port, '/aria2/engine/stop', {});
    record('df-14 停止引擎（还原）', r.status === 200, '');
  } else {
    record('df-14 停止引擎（还原）', true, '初始已在运行，保持不动');
  }

  // ============ 2. shareFolder（共享文件夹） ============
  console.log('\n--- 2. shareFolder（共享文件夹） ---');
  const shareName = `rest-share-${stamp}`;
  ctx.tmpShareDir = path.join(os.tmpdir(), `rest-share-dir-${stamp}`);
  fs.mkdirSync(ctx.tmpShareDir, { recursive: true });
  {
    const r = await postJson(port, '/share/folder/list', {});
    const list = r.data?.list ?? [];
    ctx.shareFolderOpenBefore = list.some((x) => x?.status === 'OPEN');
    record('sf-1 分享任务列表', r.status === 200 && Array.isArray(list), `total=${list.length}`);
  }
  {
    const r = await postJson(port, '/share/folder/add', {
      name: shareName,
      fileType: 'FOLDER',
      sharePath: ctx.tmpShareDir,
      autoStart: 0,
    });
    record('sf-2 创建分享', r.status === 200 && r.data === 'success', `raw=${r.raw.slice(0, 60)}`);
  }
  {
    const r = await postJson(port, '/share/folder/list', {});
    const found = (r.data?.list ?? []).find((x) => x?.name === shareName);
    ctx.shareFolderId = found?.id ?? null;
    record('sf-3 列表定位分享', r.status === 200 && !!ctx.shareFolderId, `id=${ctx.shareFolderId ?? '无'}`);
  }
  if (ctx.shareFolderId) {
    {
      const r = await postJson(port, '/share/folder/info', { id: ctx.shareFolderId });
      record('sf-4 分享详情', r.status === 200 && r.data?.name === shareName, `status=${r.data?.status ?? '?'}`);
    }
    {
      const r = await postJson(port, '/share/folder/edit', { id: ctx.shareFolderId, data: { name: `${shareName}-v2`, fileType: 'FOLDER', sharePath: ctx.tmpShareDir, autoStart: 0 } });
      record('sf-5 编辑分享', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/share/folder/edit/status', { id: ctx.shareFolderId, status: 'OPEN' });
      record('sf-6 开启分享（OPEN）', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/share/folder/edit/status', { id: ctx.shareFolderId, status: 'STOP' });
      record('sf-7 停止分享（STOP）', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/share/folder/edit/auto/start/status', { id: ctx.shareFolderId, autoStart: 1 });
      record('sf-8 修改自动启动', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/share/folder/edit/auto/start/status', { id: ctx.shareFolderId, autoStart: 0 });
      record('sf-9 还原自动启动', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/share/folder/edit/folder/listen/status', { id: ctx.shareFolderId, openFolderListen: 1 });
      record('sf-10 修改目录监听', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/share/folder/edit/extend/json/status', { id: ctx.shareFolderId, extendJson: { openClipboard: 1 } });
      record('sf-11 修改扩展配置', r.status === 200 && r.data === 'success', '');
    }
    // 全量启动/停止：仅在用户无真实 OPEN 任务时执行，避免影响用户环境
    if (!ctx.shareFolderOpenBefore) {
      const r1 = await postJson(port, '/share/folder/start/all/task', {});
      record('sf-12 全量启动任务', r1.status === 200 && r1.data === 'success', '');
      const r2 = await postJson(port, '/share/folder/stop/all/task', {});
      record('sf-13 全量停止任务', r2.status === 200 && r2.data === 'success', '');
    } else {
      record('sf-12 全量启动任务', true, '用户存在 OPEN 任务，跳过');
      record('sf-13 全量停止任务', true, '用户存在 OPEN 任务，跳过');
    }
    {
      const r = await postJson(port, '/share/folder/del', { id: ctx.shareFolderId });
      record('sf-14 删除分享（清理）', r.status === 200 && r.data === 'success', '');
    }
  }
  try {
    if (fs.existsSync(ctx.tmpShareDir)) fs.rmSync(ctx.tmpShareDir, { recursive: true, force: true });
    record('sf-15 清理临时目录', true, '');
  } catch (e) {
    record('sf-15 清理临时目录', false, String(e.message ?? e));
  }

  // ============ 3. project（项目仪表盘） ============
  console.log('\n--- 3. project（项目仪表盘） ---');
  const projectName = `rest-proj-${stamp}`;
  const projectPath = 'd:\\code\\me\\yuan-platform';
  {
    const r = await postJson(port, '/project/control/query', {});
    ctx.origProjectControl = r.data && typeof r.data === 'object' ? { ...r.data } : null;
    record('p-1 全局控制配置查询', r.status === 200 && typeof r.data === 'object', '');
  }
  if (ctx.origProjectControl) {
    const target = ctx.origProjectControl.terminalOpenType === 'CMD' ? 'POWERSHELL' : 'CMD';
    {
      const r = await postJson(port, '/project/control/edit', { terminalOpenType: target });
      record('p-2 修改终端打开方式', r.status === 200 && r.data === 'success', `target=${target}`);
    }
    {
      const r = await postJson(port, '/project/control/edit', { terminalOpenType: ctx.origProjectControl.terminalOpenType });
      record('p-3 还原终端打开方式', r.status === 200 && r.data === 'success', '');
    }
  }
  for (const type of ['WEEK', 'MONTH', 'ALL']) {
    {
      const r = await postJson(port, '/project/statistics/stat', { type });
      const ok = r.status === 200 && typeof r.data?.total === 'number';
      record(`p-4 统计看板（${type}）`, ok, `total=${r.data?.total ?? '?'}`);
    }
  }
  {
    const r = await postJson(port, '/project/newBasicsInfo/create', {
      projectName,
      projectType: 'WEB',
      projectLocalPath: projectPath,
      customOrders: [],
    });
    record('p-5 创建项目', r.status === 200 && r.data === 'success', '');
  }
  {
    const r = await postJson(port, '/project/newBasicsInfo/query', { page: 1, pageSize: 50 });
    const found = (r.data?.list ?? []).find((x) => x?.projectName === projectName);
    ctx.projectId = found?.id ?? null;
    record('p-6 项目列表定位', r.status === 200 && !!ctx.projectId, `id=${ctx.projectId ?? '无'}`);
  }
  if (ctx.projectId) {
    {
      const r = await postJson(port, '/project/newBasicsInfo/detail', { id: ctx.projectId });
      record('p-7 项目详情', r.status === 200 && r.data?.projectName === projectName, `isGit=${r.data?.isGit ?? '?'}`);
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/edit', { id: ctx.projectId, projectData: { projectName: `${projectName}-v2`, projectType: 'WEB', projectLocalPath: projectPath, customOrders: [] } });
      record('p-8 编辑项目', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/top', { id: ctx.projectId, isTop: 'on' });
      record('p-9 项目置顶', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/top', { id: ctx.projectId, isTop: 'off' });
      record('p-10 取消置顶', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/queryOrderOptions', { id: ctx.projectId });
      record('p-11 查询指令选项', r.status === 200, '');
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/queryPackage', { id: ctx.projectId });
      record('p-12 查询 package.json', r.status === 200, '');
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/git/basicsQuery', { id: ctx.projectId });
      const ok = r.status === 200 && typeof r.data === 'object';
      ctx.nowBranch = r.data?.nowBranch ?? null;
      record('p-13 git 基础信息', ok, `branch=${ctx.nowBranch ?? '?'} commits=${r.data?.commitTotal ?? '?'}`);
    }
    if (ctx.nowBranch) {
      {
        const r = await postJson(port, '/project/newBasicsInfo/git/commitsQuery', { id: ctx.projectId, branch: { branch: ctx.nowBranch } });
        const ok = r.status === 200 && Array.isArray(r.data?.commits);
        record('p-14 git 提交列表', ok, `count=${Array.isArray(r.data?.commits) ? r.data.commits.length : '?'}`);
      }
      {
        const r = await postJson(port, '/project/newBasicsInfo/git/commitsStat', { id: ctx.projectId, branch: ctx.nowBranch });
        const ok = r.status === 200 && Array.isArray(r.data?.statList);
        record('p-15 git 提交统计', ok, `count=${Array.isArray(r.data?.statList) ? r.data.statList.length : '?'}`);
      }
      {
        const r = await postJson(port, '/project/newBasicsInfo/git/fileQuery', { id: ctx.projectId });
        record('p-16 git 文件树', r.status === 200 && typeof r.data === 'object', '');
      }
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/stat/localInfo', { localPath: projectPath });
      const ok = r.status === 200 && typeof r.data === 'object';
      record('p-17 本地项目探测', ok, `type=${r.data?.projectType ?? '?'} branches=${Array.isArray(r.data?.gitBranchList) ? r.data.gitBranchList.length : '?'}`);
    }
    {
      const r = await postJson(port, '/project/newBasicsInfo/del', { id: ctx.projectId });
      record('p-18 删除项目（清理）', r.status === 200 && r.data === 'success', '');
    }
  }

  // ============ 4. ltc（音乐下载） ============
  console.log('\n--- 4. ltc（音乐下载） ---');
  {
    const r = await postJson(port, '/ltc/config/query', {});
    ctx.origLTCConfig = r.data && typeof r.data === 'object' ? { ...r.data } : null;
    record('l-1 配置查询', r.status === 200 && typeof r.data === 'object', `format=${r.data?.format ?? '?'}`);
  }
  if (ctx.origLTCConfig) {
    const target = ctx.origLTCConfig.format === 'srt' ? 'ass' : 'srt';
    {
      const r = await postJson(port, '/ltc/config/edit', { format: target });
      record('l-2 修改配置', r.status === 200 && r.data === 'success', `format=${target}`);
    }
    {
      const r = await postJson(port, '/ltc/config/edit', { format: ctx.origLTCConfig.format });
      record('l-3 还原配置', r.status === 200 && r.data === 'success', '');
    }
  }
  {
    const r = await postJson(port, '/ltc/get/version', {});
    const ok = r.status === 200 && typeof r.data?.success === 'boolean';
    record('l-4 获取版本', ok, r.data?.success ? `output=${r.data.output?.slice(0, 40)}` : `error=${r.data?.error?.slice(0, 40) ?? '?'}`);
  }
  {
    const r = await postJson(port, '/ltc/get/help', {});
    const ok = r.status === 200 && typeof r.data?.success === 'boolean';
    record('l-5 获取帮助', ok, r.data?.success ? '' : `error=${r.data?.error?.slice(0, 40) ?? '?'}`);
  }
  // callTool 缺参错误路径（不依赖真实 LTC 可执行文件）
  {
    const r = await postJson(port, '/ltc/call/tool', { outputFile: '', input: '' });
    const ok = r.status === 200 && r.data?.success === false && !!r.data?.error;
    record('l-6 工具调用缺参容错', ok, `error=${r.data?.error?.slice(0, 40) ?? '?'}`);
  }

  // ============ 5. videoDesktop（视频桌面壁纸） ============
  console.log('\n--- 5. videoDesktop（视频桌面壁纸） ---');
  const wallpaperName = `rest-wallpaper-${stamp}`;
  const playListName = `rest-playlist-${stamp}`;
  {
    const r = await postJson(port, '/desktop/wallpaper/query', { page: 1, pageSize: 50 });
    record('vd-1 壁纸列表查询', r.status === 200 && Array.isArray(r.data?.list), `total=${r.data?.total ?? '?'}`);
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/add', {
      name: wallpaperName,
      wallpaperType: 'video',
      videoPath: `C:\\nonexist\\${stamp}.mp4`,
      tags: '',
    });
    record('vd-2 新增壁纸', r.status === 200 && r.data === 'success', '');
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/query', { page: 1, pageSize: 100 });
    const found = (r.data?.list ?? []).find((x) => x?.name === wallpaperName);
    ctx.wallpaperId = found?.id ?? null;
    record('vd-3 壁纸列表定位', r.status === 200 && !!ctx.wallpaperId, `id=${ctx.wallpaperId ?? '无'}`);
  }
  if (ctx.wallpaperId) {
    {
      const r = await postJson(port, '/desktop/wallpaper/detail', { id: ctx.wallpaperId });
      record('vd-4 壁纸详情', r.status === 200 && r.data?.name === wallpaperName, `type=${r.data?.wallpaperType ?? '?'}`);
    }
    {
      const r = await postJson(port, '/desktop/wallpaper/edit', { id: ctx.wallpaperId, name: `${wallpaperName}-v2`, wallpaperType: 'video', videoPath: `C:\\nonexist\\${stamp}.mp4`, tags: [] });
      record('vd-5 编辑壁纸', r.status === 200 && r.data === 'success', '');
    }
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/playList/query', { page: 1, pageSize: 50 });
    record('vd-6 播放列表查询', r.status === 200 && Array.isArray(r.data?.list), `total=${r.data?.total ?? '?'}`);
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/playList/add', { name: playListName });
    record('vd-7 新增播放列表', r.status === 200 && r.data === 'success', '');
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/playList/query', { page: 1, pageSize: 100 });
    const found = (r.data?.list ?? []).find((x) => x?.name === playListName);
    ctx.playListId = found?.id ?? null;
    record('vd-8 播放列表定位', r.status === 200 && !!ctx.playListId, `id=${ctx.playListId ?? '无'}`);
  }
  if (ctx.playListId) {
    {
      const r = await postJson(port, '/desktop/wallpaper/playList/edit', { id: ctx.playListId, name: `${playListName}-v2` });
      record('vd-9 编辑播放列表', r.status === 200 && r.data === 'success', '');
    }
    if (ctx.wallpaperId) {
      {
        const r = await postJson(port, '/desktop/wallpaper/playList/bind/assign/video', { listId: ctx.playListId, wallpaperId: ctx.wallpaperId });
        record('vd-10 绑定壁纸到播放列表', r.status === 200 && r.data === 'success', '');
      }
      {
        const r = await postJson(port, '/desktop/wallpaper/playList/del/assign/video', { listId: ctx.playListId, wallpaperId: ctx.wallpaperId });
        record('vd-11 解绑壁纸', r.status === 200 && r.data === 'success', '');
      }
    }
  }
  {
    const r = await postJson(port, '/desktop/play/control/query', {});
    ctx.origPlayControl = r.data && typeof r.data === 'object' ? { ...r.data } : null;
    record('vd-12 播放控制查询', r.status === 200 && typeof r.data === 'object', `volume=${r.data?.playVolume ?? '?'}`);
  }
  if (ctx.origPlayControl) {
    const target = ctx.origPlayControl.playVolume === 50 ? 60 : 50;
    {
      const r = await postJson(port, '/desktop/play/control/edit', { playVolume: target });
      record('vd-13 修改播放音量', r.status === 200 && r.data?.playVolume === target, `volume=${r.data?.playVolume ?? '?'}`);
    }
    {
      const r = await postJson(port, '/desktop/play/control/edit', { playVolume: ctx.origPlayControl.playVolume });
      record('vd-14 还原播放音量', r.status === 200 && r.data?.playVolume === ctx.origPlayControl.playVolume, '');
    }
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/attachConfig/query', {});
    ctx.origAttachConfig = r.data && typeof r.data === 'object' ? { ...r.data } : null;
    record('vd-15 附加配置查询', r.status === 200 && typeof r.data === 'object', '');
  }
  if (ctx.origAttachConfig) {
    // 只改非实时系统应用字段（idlePause），避免触发系统音量/任务栏副作用
    const target = ctx.origAttachConfig.idlePause === true ? false : true;
    {
      const r = await postJson(port, '/desktop/wallpaper/attachConfig/edit', { idlePause: target });
      record('vd-16 修改附加配置', r.status === 200 && r.data?.idlePause === target, `idlePause=${r.data?.idlePause ?? '?'}`);
    }
    {
      const r = await postJson(port, '/desktop/wallpaper/attachConfig/edit', { idlePause: ctx.origAttachConfig.idlePause });
      record('vd-17 还原附加配置', r.status === 200 && r.data?.idlePause === ctx.origAttachConfig.idlePause, '');
    }
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/attachConfig/diagnostic', { action: 'healthCheck' }, 15000);
    const ok = r.status === 200 && r.data && typeof r.data === 'object';
    record('vd-18 附加配置诊断', ok, `keys=${ok ? Object.keys(r.data).join(',') : JSON.stringify(r.data).slice(0, 60)}`);
  }
  {
    const r = await postJson(port, '/desktop/wallpaper/attachConfig/windowsVersion', {});
    record('vd-19 系统版本查询', r.status === 200 && typeof r.data === 'object', '');
  }
  // 清理：删除播放列表与壁纸
  if (ctx.playListId) {
    const r = await postJson(port, '/desktop/wallpaper/playList/del', { id: ctx.playListId });
    record('vd-20 删除播放列表（清理）', r.status === 200 && r.data === 'success', '');
  }
  if (ctx.wallpaperId) {
    const r = await postJson(port, '/desktop/wallpaper/del', { id: ctx.wallpaperId });
    record('vd-21 删除壁纸（清理）', r.status === 200 && r.data === 'success', '');
  }

  // ============ 6. video（视频剪辑） ============
  console.log('\n--- 6. video（视频剪辑） ---');
  const videoTaskName = `rest-vtask-${stamp}`;
  const composeTaskName = `rest-ctask-${stamp}`;
  {
    const r = await postJson(port, '/video/task/config/query', {});
    ctx.origVideoConfig = r.data && typeof r.data === 'object' ? { ...r.data } : null;
    record('v-1 转码配置查询', r.status === 200 && typeof r.data === 'object', '');
  }
  if (ctx.origVideoConfig) {
    {
      const r = await postJson(port, '/video/task/config/add', { autoFormat: false });
      record('v-2 修改转码配置', r.status === 200 && r.data === 'success', '');
    }
    {
      const r = await postJson(port, '/video/task/config/add', { autoFormat: ctx.origVideoConfig.autoFormat });
      record('v-3 还原转码配置', r.status === 200 && r.data === 'success', '');
    }
  }
  {
    const r = await postJson(port, '/video/task/add', [{
      name: videoTaskName,
      filePath: `C:\\nonexist\\${stamp}.mp4`,
      exportPath: os.tmpdir(),
      rename: `rest-out-${stamp}`,
      formatType: '.mp4',
    }]);
    record('v-4 新增转码任务', r.status === 200 && r.data === 'success', '');
  }
  {
    const r = await postJson(port, '/video/task/query', {});
    const found = (r.data?.list ?? []).find((x) => x?.name === videoTaskName);
    ctx.videoTaskId = found?.id ?? null;
    record('v-5 转码任务列表定位', r.status === 200 && !!ctx.videoTaskId, `id=${ctx.videoTaskId ?? '无'}`);
  }
  if (ctx.videoTaskId) {
    {
      const r = await postJson(port, '/video/task/edit', {
        id: ctx.videoTaskId,
        name: `${videoTaskName}-v2`,
        filePath: `C:\\nonexist\\${stamp}.mp4`,
        exportPath: os.tmpdir(),
        rename: `rest-out-${stamp}`,
        formatType: '.mp4',
      });
      record('v-6 编辑转码任务', r.status === 200 && r.data === 'success', '');
    }
    {
      // start 对不存在的源文件静默返回（回显 body）
      const r = await postJson(port, '/video/format/start', { id: ctx.videoTaskId });
      record('v-7 启动转码（源文件缺失容错）', r.status === 200 && r.data?.id === ctx.videoTaskId, '');
    }
    {
      const r = await postJson(port, '/video/task/del', { id: ctx.videoTaskId });
      record('v-8 删除转码任务（清理）', r.status === 200 && r.data === 'success', '');
    }
  }
  {
    const r = await postJson(port, '/video/compose/config/query', {});
    ctx.origComposeConfig = r.data && typeof r.data === 'object' ? { ...r.data } : null;
    record('v-9 拼接配置查询', r.status === 200 && typeof r.data === 'object', '');
  }
  if (ctx.origComposeConfig) {
    {
      const r = await postJson(port, '/video/compose/config/edit', { autoCompose: false });
      record('v-10 修改拼接配置', r.status === 200 && typeof r.data === 'object', '');
    }
    {
      const r = await postJson(port, '/video/compose/config/edit', { autoCompose: ctx.origComposeConfig.autoCompose });
      record('v-11 还原拼接配置', r.status === 200 && typeof r.data === 'object', '');
    }
  }
  {
    const r = await postJson(port, '/video/compose/task/add', [{
      name: composeTaskName,
      videoPath: `C:\\nonexist\\${stamp}.mp4`,
      audioPath: `C:\\nonexist\\${stamp}.mp3`,
      exportPath: os.tmpdir(),
      rename: `rest-compose-${stamp}`,
      mode: 'video',
      subtitleStyle: 'default',
      fontSizeMode: 'auto',
    }]);
    record('v-12 新增拼接任务', r.status === 200 && r.data === 'success', '');
  }
  {
    const r = await postJson(port, '/video/compose/task/query', {});
    const found = (r.data?.list ?? []).find((x) => x?.name === composeTaskName);
    ctx.composeTaskId = found?.id ?? null;
    record('v-13 拼接任务列表定位', r.status === 200 && !!ctx.composeTaskId, `id=${ctx.composeTaskId ?? '无'}`);
  }
  if (ctx.composeTaskId) {
    {
      const r = await postJson(port, '/video/compose/task/edit', {
        id: ctx.composeTaskId,
        name: `${composeTaskName}-v2`,
      });
      record('v-14 编辑拼接任务', r.status === 200 && r.data === 'success', '');
    }
    {
      // start 对不存在的源文件应快速失败或返回 uuid
      const r = await postJson(port, '/video/compose/start', { id: ctx.composeTaskId }, 30000);
      const ok = r.status === 200 && (!!r.data?.uuid || r.data?.success === false);
      ctx.composeUuid = r.data?.uuid ?? null;
      record('v-15 启动拼接（源文件缺失容错）', ok, `uuid=${ctx.composeUuid ?? '无'}`);
    }
    if (ctx.composeUuid) {
      {
        const r = await postJson(port, '/video/compose/progress/query', { uuid: ctx.composeUuid });
        record('v-16 拼接进度查询', r.status === 200 && typeof r.data?.progress === 'number', `progress=${r.data?.progress ?? '?'} status=${r.data?.status ?? '?'}`);
      }
    }
    {
      const r = await postJson(port, '/video/compose/task/del', { id: ctx.composeTaskId });
      record('v-17 删除拼接任务（清理）', r.status === 200 && r.data === 'success', '');
    }
  }

  // ============ 7. imageVideo（图片视频 - fileTool） ============
  console.log('\n--- 7. imageVideo（图片视频 - fileTool） ---');
  ctx.tmpScanDir = path.join(os.tmpdir(), `rest-scan-${stamp}`);
  fs.mkdirSync(ctx.tmpScanDir, { recursive: true });
  fs.writeFileSync(path.join(ctx.tmpScanDir, `a-${stamp}.mp4`), Buffer.from('fake'));
  fs.writeFileSync(path.join(ctx.tmpScanDir, `b-${stamp}.jpg`), Buffer.from('fake'));
  fs.writeFileSync(path.join(ctx.tmpScanDir, `c-${stamp}.txt`), Buffer.from('fake'));
  {
    const r = await postJson(port, '/file/tool/folder/verify', { folderPath: ctx.tmpScanDir, type: 'folder' });
    record('iv-1 目录校验（folder）', r.status === 200 && r.data?.result === true, `result=${r.data?.result ?? '?'}`);
  }
  {
    const r = await postJson(port, '/file/tool/folder/verify', { folderPath: path.join(ctx.tmpScanDir, `a-${stamp}.mp4`), type: 'file' });
    record('iv-2 文件校验（file）', r.status === 200 && r.data?.result === true, `result=${r.data?.result ?? '?'}`);
  }
  {
    const r = await postJson(port, '/file/tool/folder/verify', { folderPath: path.join(ctx.tmpScanDir, `nonexist-${stamp}`), type: 'have' });
    record('iv-3 存在性校验（have）', r.status === 200 && r.data?.result === false, `result=${r.data?.result ?? '?'}`);
  }
  {
    const r = await postJson(port, '/file/tool/fileScan', { folderPath: ctx.tmpScanDir, fileType: 'mp4,jpg' });
    const files = r.data?.files ?? [];
    record('iv-4 目录扫描', r.status === 200 && Array.isArray(files) && files.length === 2, `count=${files.length}`);
  }
  {
    const r = await postJson(port, '/file/tool/fileScan', { folderPath: `Z:\\nonexist\\${stamp}`, fileType: 'mp4' });
    record('iv-5 目录扫描（不存在容错）', r.status >= 400 || (r.data?.error ?? '').includes('不存在'), `status=${r.status}`);
  }
  // 用应用内置 ffmpeg 生成 1 秒真实测试视频，使 videoInfoTake 返回真实元数据
  const realVideoPath = path.join(ctx.tmpScanDir, `real-${stamp}.mp4`);
  {
    const gen = spawnSync(ffmpegBin, ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64:d=1', '-pix_fmt', 'yuv420p', realVideoPath], { stdio: 'ignore', timeout: 25000 });
    const ok = gen.status === 0 && fs.existsSync(realVideoPath);
    record('iv-0 生成真实测试视频', ok, `status=${gen.status} exists=${fs.existsSync(realVideoPath)}`);
  }
  {
    const r = await postJson(port, '/file/tool/video/infoTake', { filePath: realVideoPath }, 20000);
    const ok = r.status === 200 && typeof r.data?.path === 'string' && !!r.data?.id;
    record('iv-6 视频信息获取', ok, ok ? `id=${r.data?.id ?? '?'} size=${r.data?.stat?.size ?? '?'}` : `status=${r.status} raw=${r.raw.slice(0, 60)}`);
  }
  {
    const r = await postJson(port, '/file/tool/batch/video/infoTake', { filePaths: [path.join(ctx.tmpScanDir, `a-${stamp}.mp4`), path.join(ctx.tmpScanDir, `b-${stamp}.jpg`)] }, 20000);
    const ok = r.status === 200 && Array.isArray(r.data);
    record('iv-7 批量视频信息获取（容错）', ok, `count=${Array.isArray(r.data) ? r.data.length : '?'}`);
  }
  try {
    if (fs.existsSync(ctx.tmpScanDir)) fs.rmSync(ctx.tmpScanDir, { recursive: true, force: true });
    record('iv-8 清理临时目录', true, '');
  } catch (e) {
    record('iv-8 清理临时目录', false, String(e.message ?? e));
  }

  // ============ 汇总 ============
  console.log('\n========================================');
  console.log('测试汇总');
  console.log('========================================');
  const passed = results.filter((x) => x.ok).length;
  for (const x of results) {
    console.log(`  [${x.ok ? 'PASS' : 'FAIL'}] ${x.name}${x.detail ? ` — ${x.detail}` : ''}`);
  }
  console.log(`\n通过 ${passed} / ${results.length}，失败 ${results.length - passed}`);
  // 写 UTF-8 报告文件，避免终端编码干扰诊断
  try {
    fs.writeFileSync(
      path.join(import.meta.dirname, '.b5-report.json'),
      JSON.stringify({ passed, total: results.length, results, knownDefects }, null, 2),
      'utf8'
    );
  } catch { /* 报告文件非关键 */ }
  if (knownDefects.length > 0) {
    console.log(`\n[已知缺陷记录 ${knownDefects.length} 项]`);
    for (const d of knownDefects) {
      console.log(`  - ${d.name}: ${d.detail}`);
    }
  }
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error('测试脚本异常:', err);
  process.exit(1);
});
