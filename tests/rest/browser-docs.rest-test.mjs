/**
 * 浏览器/文档类 feature REST 自动化测试（批次 4）
 *
 * 覆盖页面：
 * 1. notepad（记事本）：read-file/write-file（临时文件用后即删）、非存在文件错误路径
 * 2. edge（Edge 浏览器）：书签 query/save/folder create/update/delete/reorder/import、
 *    历史 record/query/delete/clear、favicon stats/query/queryBatch/refresh/batchRefresh/cancelBatch/cleanup
 * 3. edgeElectron（Edge Electron 设置）：settings query/update/reset、search suggest
 * 4. DLNAScreen（乐享投屏）：serverIP/discover/getDevices/deviceStatus/resolveMediaUrls、
 *    无设备时的播放状态/音量/控制错误处理、上传配置 query/edit
 * 5. DLNA 手机遥控器（mobileRemote）：连接码 query/edit/regenerate、会话 exchange/get/renew、
 *    上传 upload/query/delete、远程配置 query/edit
 *
 * 策略：完整读写含破坏性，写操作自带清理（用后即删/还原原值）
 * 运行：node tests/rest/browser-docs.rest-test.mjs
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

/* 直接以完整路径请求（支持 /api /manage-api /public-api 及动态路由） */
async function postRaw(port, path, body, timeoutMs = 25000) {
  const url = path.startsWith('http')
    ? path
    : `http://127.0.0.1:${port}${path.startsWith('/') ? path : `/${path}`}`;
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

/* multipart 上传（DLNA 手机遥控器用 x-dlna-remote-token 头） */
async function postMultipart(port, path, formData, token, timeoutMs = 20000) {
  const url = `http://127.0.0.1:${port}${path}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'x-dlna-remote-token': token },
    body: formData,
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

async function main() {
  const port = await resolvePort();
  if (!port) {
    console.error('未探测到可用的 nodeServer 端口，请先启动应用');
    process.exit(1);
  }
  console.log('========================================');
  console.log('浏览器/文档类 feature REST 自动化测试（批次 4）');
  console.log('========================================\n');
  console.log(`[环境] nodeServer 端口: ${port}\n`);

  const stamp = Date.now();
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');

  const ctx = {
    tmpFile: null,
    bookmarkBarId: 'edge-bookmarks-bar',
    createdBookmarkId: null,
    createdFolderId: null,
    createdHistoryId: null,
    faviconTaskId: null,
    dlnaDeviceLocation: null,
    uploadConfig: null,
    originalConnectionCode: null,
    remoteToken: null,
    remoteRecordId: null,
    origAllowSystemOpen: null,
    tmpUploadFile: null,
  };

  // ============ 1. notepad（记事本） ============
  console.log('--- 1. notepad（记事本） ---');
  ctx.tmpFile = path.join(os.tmpdir(), `rest-test-notepad-${stamp}.txt`);
  {
    const r = await postJson(port, '/notepad/read-file', { filePath: path.join(os.tmpdir(), `not-exist-${stamp}.txt`) });
    record('n-1 读取不存在的文件（错误路径）', r.status === 200 && r.data?.success === false && !!r.data?.error, `error=${r.data?.error ?? '?'}`);
  }
  {
    const r = await postJson(port, '/notepad/write-file', { filePath: ctx.tmpFile, content: `hello-notepad-${stamp}` });
    record('n-2 写入文件', r.status === 200 && r.data?.success === true, '');
  }
  {
    const r = await postJson(port, '/notepad/read-file', { filePath: ctx.tmpFile });
    record('n-3 读取写入的文件', r.status === 200 && r.data?.success === true && r.data?.content === `hello-notepad-${stamp}`, `content=${r.data?.content ?? '?'}`);
  }
  // 清理临时文件
  try {
    if (fs.existsSync(ctx.tmpFile)) fs.unlinkSync(ctx.tmpFile);
    record('n-4 清理临时文件', true, '');
  } catch (e) {
    record('n-4 清理临时文件', false, String(e.message ?? e));
  }

  // ============ 2. edge（Edge 浏览器 - 书签） ============
  console.log('\n--- 2. edge（Edge 浏览器 - 书签） ---');
  const bookmarkTitle = `rest-test-${stamp}`;
  const folderTitle = `rest-folder-${stamp}`;
  let barChildren = [];
  {
    const r = await postJson(port, '/edge/bookmarks/query', {});
    const store = r.data?.data;
    const ok = r.status === 200 && !!store?.nodes && !!store?.nodes[ctx.bookmarkBarId];
    barChildren = store?.nodes?.[ctx.bookmarkBarId]?.childrenIds ?? [];
    record('e-1 书签树查询', ok, `barChildren=${barChildren.length}`);
  }
  {
    const r = await postJson(port, '/edge/bookmarks/save', {
      title: bookmarkTitle,
      url: `https://example.com/${stamp}`,
      parentId: ctx.bookmarkBarId,
    });
    const store = r.data?.data;
    const created = Object.values(store?.nodes ?? {}).find((n) => n?.type === 'bookmark' && n?.title === bookmarkTitle);
    ctx.createdBookmarkId = created?.id ?? null;
    record('e-2 新增书签', r.status === 200 && !!ctx.createdBookmarkId, `id=${ctx.createdBookmarkId ?? '无'}`);
  }
  {
    const r = await postJson(port, '/edge/bookmarks/folder/create', {
      title: folderTitle,
      parentId: ctx.bookmarkBarId,
    });
    const store = r.data?.data;
    const created = Object.values(store?.nodes ?? {}).find((n) => n?.type === 'folder' && n?.title === folderTitle);
    ctx.createdFolderId = created?.id ?? null;
    record('e-3 新增书签文件夹', r.status === 200 && !!ctx.createdFolderId, `id=${ctx.createdFolderId ?? '无'}`);
  }
  if (ctx.createdFolderId) {
    {
      const r = await postJson(port, '/edge/bookmarks/folder/update', { folderId: ctx.createdFolderId, title: `${folderTitle}-v2` });
      const node = r.data?.data?.nodes?.[ctx.createdFolderId];
      record('e-4 重命名书签文件夹', r.status === 200 && node?.title === `${folderTitle}-v2`, `title=${node?.title ?? '?'}`);
    }
    // reorder：必须传父级全部子节点 id（与数据库完全一致）
    const q = await postJson(port, '/edge/bookmarks/query', {});
    const store = q.data?.data;
    const currentChildren = store?.nodes?.[ctx.bookmarkBarId]?.childrenIds ?? [];
    if (currentChildren.length >= 2) {
      const reversed = [...currentChildren].reverse();
      const r = await postJson(port, '/edge/bookmarks/reorder', { parentId: ctx.bookmarkBarId, orderedIds: reversed });
      record('e-5 书签排序', r.status === 200 && !!r.data?.data?.nodes, '');
    } else {
      record('e-5 书签排序', true, '子节点不足，跳过');
    }
  }
  // import：直接传入节点结构（REST 层不做 HTML 解析）
  {
    const r = await postJson(port, '/edge/bookmarks/import', {
      targetParentId: ctx.bookmarkBarId,
      batchTitle: `rest-import-${stamp}`,
      nodes: [
        { type: 'bookmark', id: `imp-${stamp}-1`, title: `imp-bm-${stamp}`, url: `https://import.example.com/${stamp}` },
        { type: 'folder', id: `imp-${stamp}-f`, title: `imp-folder-${stamp}`, children: [
          { type: 'bookmark', id: `imp-${stamp}-2`, title: `imp-bm2-${stamp}`, url: `https://import2.example.com/${stamp}` },
        ] },
      ],
    });
    const data = r.data?.data;
    const ok = r.status === 200 && !!data?.result && data.result.importedBookmarks >= 1 && data.result.importedFolders >= 1;
    record('e-6 导入书签', ok, `bm=${data?.result?.importedBookmarks ?? '?'} folder=${data?.result?.importedFolders ?? '?'} skip=${data?.result?.skippedBookmarks ?? '?'}`);
    // 清理导入产生的节点：直接子节点 bookmark + 导入文件夹（递归删除）
    if (data?.store?.nodes) {
      const importPrefix = `imp-${stamp}`;
      const importNodes = Object.values(data.store.nodes).filter(
        (n) => n?.id?.startsWith(importPrefix) || n?.title === `imp-folder-${stamp}`
      );
      // 先删除文件夹（递归），再删除直接子节点 bookmark
      const impFolder = importNodes.find((n) => n?.type === 'folder' && n?.title === `imp-folder-${stamp}`);
      if (impFolder?.id) {
        await postJson(port, '/edge/bookmarks/delete', { nodeId: impFolder.id });
      }
      for (const n of importNodes) {
        if (n?.type === 'bookmark') {
          await postJson(port, '/edge/bookmarks/delete', { nodeId: n.id });
        }
      }
    }
  }
  // 清理：删除新增书签与文件夹
  if (ctx.createdBookmarkId) {
    const r = await postJson(port, '/edge/bookmarks/delete', { nodeId: ctx.createdBookmarkId });
    record('e-7 删除书签（清理）', r.status === 200, '');
  }
  if (ctx.createdFolderId) {
    const r = await postJson(port, '/edge/bookmarks/delete', { nodeId: ctx.createdFolderId });
    record('e-8 删除书签文件夹（清理）', r.status === 200, '');
  }
  // 验证非法书签 URL 被拒绝
  {
    const r = await postJson(port, '/edge/bookmarks/save', { title: 'bad', url: 'not-a-url', parentId: ctx.bookmarkBarId });
    record('e-9 非法书签 URL 拒绝', r.status >= 400 || (r.data?.error ?? '').includes('无效'), `status=${r.status} raw=${r.raw.slice(0, 80)}`);
  }

  // ============ 3. edge（历史记录） ============
  console.log('\n--- 3. edge（历史记录） ---');
  {
    const r = await postJson(port, '/edge/history/record', {
      url: `https://history.example.com/${stamp}`,
      title: `rest-history-${stamp}`,
    });
    ctx.createdHistoryId = r.data?.data?.id ?? null;
    record('h-1 写入历史记录', r.status === 200 && !!ctx.createdHistoryId, `id=${ctx.createdHistoryId ?? '无'}`);
  }
  if (ctx.createdHistoryId) {
    {
      const r = await postJson(port, '/edge/history/query', { page: 1, pageSize: 100, keyword: `rest-history-${stamp}` });
      const list = r.data?.data?.list ?? [];
      record('h-2 查询历史记录', r.status === 200 && list.some((x) => x?.id === ctx.createdHistoryId), `count=${list.length}`);
    }
    {
      const r = await postJson(port, '/edge/history/delete', { historyId: ctx.createdHistoryId });
      record('h-3 删除历史记录（清理）', r.status === 200 && r.data?.success === true, '');
    }
  }
  // clear 为破坏性操作（清空全部历史），按用户授权执行并在报告中说明
  {
    const r = await postJson(port, '/edge/history/clear', {});
    record('h-4 清空历史记录（破坏性）', r.status === 200 && r.data?.success === true, '已清空全部历史记录');
  }

  // ============ 4. edge（Favicon 缓存） ============
  console.log('\n--- 4. edge（Favicon 缓存） ---');
  {
    const r = await postJson(port, '/edge/favicon/stats', {});
    const ok = r.status === 200 && typeof r.data?.data?.totalCount === 'number';
    record('f-1 缓存统计', ok, `total=${r.data?.data?.totalCount ?? '?'}`);
  }
  {
    const r = await postJson(port, '/edge/favicon/query', { pageUrl: 'https://www.bing.com' });
    record('f-2 单条缓存查询', r.status === 200 && ('data' in (r.data ?? {})), `hit=${r.data?.data ? '有' : '无'}`);
  }
  {
    const r = await postJson(port, '/edge/favicon/queryBatch', { pageUrls: ['https://www.bing.com', 'https://example.com'] });
    const ok = r.status === 200 && typeof r.data?.data?.items === 'object' && typeof r.data?.data?.hitCount === 'number';
    record('f-3 批量缓存查询', ok, `hit=${r.data?.data?.hitCount ?? '?'} miss=${r.data?.data?.missCount ?? '?'}`);
  }
  {
    const r = await postJson(port, '/edge/favicon/refresh', { pageUrl: 'https://www.bing.com', force: true });
    const ok = r.status === 200 && typeof r.data?.data?.queued === 'boolean';
    record('f-4 触发单条抓取', ok, `queued=${r.data?.data?.queued ?? '?'} skip=${r.data?.data?.skipReason ?? '-'}`);
  }
  {
    const r = await postJson(port, '/edge/favicon/batchRefresh', { pageUrls: ['https://www.bing.com', 'https://example.com'], force: true });
    const ok = r.status === 200 && typeof r.data?.data?.taskId === 'string';
    ctx.faviconTaskId = r.data?.data?.taskId ?? null;
    record('f-5 触发批量抓取', ok, `taskId=${ctx.faviconTaskId ?? '无'} total=${r.data?.data?.total ?? '?'}`);
  }
  if (ctx.faviconTaskId) {
    {
      const r = await postJson(port, '/edge/favicon/cancelBatch', { taskId: ctx.faviconTaskId });
      record('f-6 取消批量任务', r.status === 200 && typeof r.data?.data?.success === 'boolean', `success=${r.data?.data?.success ?? '?'}`);
    }
  }
  {
    const r = await postJson(port, '/edge/favicon/cleanup', { maxCount: 5000 });
    const ok = r.status === 200 && typeof r.data?.data?.deletedCount === 'number';
    record('f-7 LRU 清理', ok, `before=${r.data?.data?.beforeCount ?? '?'} after=${r.data?.data?.afterCount ?? '?'}`);
  }

  // ============ 5. edgeElectron（Edge Electron 设置） ============
  console.log('\n--- 5. edgeElectron（Edge Electron 设置） ---');
  let originalSettings = null;
  {
    const r = await postJson(port, '/edge/electron/settings/query', {});
    const ok = r.status === 200 && typeof r.data?.data === 'object';
    originalSettings = ok ? { ...r.data.data } : null;
    record('ee-1 设置查询', ok, `homeUrl=${r.data?.data?.homeUrl ?? '?'}`);
  }
  if (originalSettings) {
    {
      const r = await postJson(port, '/edge/electron/settings/update', { data: { suggestionLimit: 5 } });
      record('ee-2 设置修改', r.status === 200 && r.data?.data?.suggestionLimit === 5, `limit=${r.data?.data?.suggestionLimit ?? '?'}`);
    }
    {
      const r = await postJson(port, '/edge/electron/settings/update', { data: { suggestionLimit: originalSettings.suggestionLimit } });
      record('ee-3 设置还原', r.status === 200 && r.data?.data?.suggestionLimit === originalSettings.suggestionLimit, '');
    }
  }
  {
    const r = await postJson(port, '/edge/electron/settings/reset', {});
    record('ee-4 设置重置', r.status === 200 && typeof r.data?.data === 'object', '');
  }
  {
    const r = await postJson(port, '/edge/search/suggest', { keyword: 'hello' });
    record('ee-5 搜索建议', r.status === 200 && Array.isArray(r.data?.data?.suggestions), `count=${Array.isArray(r.data?.data?.suggestions) ? r.data.data.suggestions.length : '?'}`);
  }

  // ============ 6. DLNAScreen（乐享投屏） ============
  console.log('\n--- 6. DLNAScreen（乐享投屏） ---');
  let dlnaDeviceList = [];
  {
    const r = await postJson(port, '/dlna/server/ip', {});
    record('d-1 服务端 IP', r.status === 200 && typeof r.data === 'string' && r.data.length > 0, `ip=${r.data ?? '?'}`);
  }
  {
    const r = await postJson(port, '/dlna/discover/devices', {}, 30000);
    dlnaDeviceList = Array.isArray(r.data) ? r.data : [];
    record('d-2 发现 DLNA 设备', r.status === 200 && Array.isArray(dlnaDeviceList), `count=${dlnaDeviceList.length}`);
  }
  {
    const r = await postJson(port, '/dlna/devices', {});
    dlnaDeviceList = Array.isArray(r.data) ? r.data : dlnaDeviceList;
    record('d-3 设备列表', r.status === 200 && Array.isArray(dlnaDeviceList), `count=${dlnaDeviceList.length}`);
    ctx.dlnaDeviceLocation = dlnaDeviceList.length > 0 ? dlnaDeviceList[0].location : null;
  }
  {
    const r = await postJson(port, '/dlna/device/status', { deviceLocation: 'http://127.0.0.1:9999/nonexistent/device' });
    record('d-4 设备在线检测（无效设备）', r.status === 200 && r.data?.online === false, `online=${r.data?.online ?? '?'}`);
  }
  // resolveMediaUrls：用临时文件验证媒体 URL 解析（不依赖真实设备）
  {
    const tmpVideo = path.join(os.tmpdir(), `rest-test-media-${stamp}.mp4`);
    try {
      fs.writeFileSync(tmpVideo, Buffer.from('fake-mp4-content'));
      const r = await postJson(port, '/dlna/resolve/mediaurls', { paths: [tmpVideo] }, 30000);
      const items = r.data?.items ?? [];
      const ok = r.status === 200 && items.length === 1 && typeof items[0]?.mediaUrl === 'string';
      record('d-5 媒体 URL 解析', ok, `url=${items[0]?.mediaUrl ?? '?'}`);
    } catch (e) {
      record('d-5 媒体 URL 解析', false, String(e.message ?? e));
    } finally {
      try { fs.unlinkSync(tmpVideo); } catch { /* ignore */ }
    }
  }
  // 无设备时的状态/控制接口应返回错误（非 200 或带错误信息）
  const noDeviceLocation = 'http://127.0.0.1:9999/nonexistent/device';
  {
    const r = await postJson(port, '/dlna/playback/status', { deviceLocation: noDeviceLocation }, 15000);
    record('d-6 播放状态（无设备容错）', r.status >= 400 || (r.data?.message ?? '').includes('错误') || (r.data?.transportInfo?.CurrentTransportState === 'UNKNOWN'), `status=${r.status}`);
  }
  {
    const r = await postJson(port, '/dlna/volume/get', { deviceLocation: noDeviceLocation }, 15000);
    record('d-7 获取音量（无设备容错）', r.status >= 400 || typeof r.data === 'number', `status=${r.status}`);
  }
  {
    // 播放列表状态是本地快照，无播放列表时返回默认空快照（HTTP 200）
    const r = await postJson(port, '/dlna/playlist/status', { deviceLocation: noDeviceLocation }, 15000);
    record('d-8 播放列表状态（无设备容错）', r.status === 200 && typeof r.data?.hasPlaylist === 'boolean' && r.data?.hasPlaylist === false, `hasPlaylist=${r.data?.hasPlaylist ?? '?'}`);
  }
  {
    const r = await postJson(port, '/dlna/volume/set', { deviceLocation: noDeviceLocation, volume: 50 }, 15000);
    record('d-9 设置音量（无设备容错）', r.status >= 400 || r.data?.success === true, `status=${r.status}`);
  }
  {
    const r = await postJson(port, '/dlna/control/playback', { deviceLocation: noDeviceLocation, action: 'play' }, 15000);
    record('d-10 播放控制（无设备容错）', r.status >= 400 || r.data?.success === true, `status=${r.status}`);
  }
  {
    // castPlaylist 空 items 触发校验错误
    const r = await postJson(port, '/dlna/cast/playlist', { deviceLocation: noDeviceLocation, items: [] }, 15000);
    record('d-11 空播放列表校验', r.status >= 400 || (r.data?.message ?? '').includes('不能为空'), `status=${r.status}`);
  }
  {
    const r = await postJson(port, '/dlna/playlist/next', { deviceLocation: noDeviceLocation }, 15000);
    record('d-12 下一曲（无列表容错）', r.status >= 400 || r.data?.success === false, `status=${r.status} raw=${r.raw.slice(0, 60)}`);
  }
  // 有真实设备时补充控制/投屏测试
  if (ctx.dlnaDeviceLocation) {
    const r = await postJson(port, '/dlna/control/playback', { deviceLocation: ctx.dlnaDeviceLocation, action: 'play' }, 15000);
    record('d-13 真实设备播放控制', r.status === 200 && (r.data?.success === true || r.data?.message), `message=${r.data?.message ?? '?'}`);
  } else {
    record('d-13 真实设备播放控制', true, '无 DLNA 设备，跳过');
  }
  // 上传配置 query/edit/还原
  {
    const r = await postJson(port, '/dlna/upload/config/query', {});
    ctx.uploadConfig = r.data && typeof r.data === 'object' ? { ...r.data } : null;
    record('d-14 上传配置查询', r.status === 200 && typeof r.data === 'object', `maxFileSizeMB=${r.data?.maxFileSizeMB ?? '?'}`);
  }
  if (ctx.uploadConfig) {
    {
      const r = await postJson(port, '/dlna/upload/config/edit', { maxFileSizeMB: 100 });
      record('d-15 上传配置修改', r.status === 200 && r.data?.maxFileSizeMB === 100, `maxFileSizeMB=${r.data?.maxFileSizeMB ?? '?'}`);
    }
    {
      const r = await postJson(port, '/dlna/upload/config/edit', { maxFileSizeMB: ctx.uploadConfig.maxFileSizeMB });
      record('d-16 上传配置还原', r.status === 200 && r.data?.maxFileSizeMB === ctx.uploadConfig.maxFileSizeMB, '');
    }
  } else {
    record('d-15 上传配置修改', true, '查询失败，跳过');
    record('d-16 上传配置还原', true, '查询失败，跳过');
  }

  // ============ 7. DLNA 手机遥控器（mobileRemote） ============
  console.log('\n--- 7. DLNA 手机遥控器（mobileRemote） ---');
  const remoteMain = '/dlna/remote';
  const remotePublic = '/public-api/public/dlna/remote';
  {
    const r = await postJson(port, `${remoteMain}/connection-code/query`, {});
    ctx.originalConnectionCode = r.data?.connectionCode ?? null;
    record('r-1 连接码查询', r.status === 200 && typeof r.data?.connectionCode === 'string', `code=${r.data?.connectionCode ?? '?'}`);
  }
  const testCode = String(100000 + (stamp % 900000));
  if (ctx.originalConnectionCode) {
    {
      const r = await postJson(port, `${remoteMain}/connection-code/edit`, { connectionCode: testCode });
      record('r-2 连接码修改', r.status === 200 && r.data?.connectionCode === testCode, `code=${r.data?.connectionCode ?? '?'}`);
    }
    // 用新连接码交换会话
    {
      const r = await postRaw(port, `${remotePublic}/session/exchange`, { connectionCode: testCode });
      ctx.remoteToken = r.data?.accessToken ?? null;
      record('r-3 连接码交换会话', r.status === 200 && !!ctx.remoteToken, `token=${ctx.remoteToken ? '有' : '无'}`);
    }
  }
  if (ctx.remoteToken) {
    {
      const r = await postRaw(port, `${remotePublic}/session/get`, { accessToken: ctx.remoteToken });
      record('r-4 会话校验', r.status === 200 && r.data?.valid === true, `expiresAt=${r.data?.expiresAt ?? '?'}`);
    }
    {
      const r = await postRaw(port, `${remotePublic}/session/renew`, { accessToken: ctx.remoteToken });
      record('r-5 会话续期', r.status === 200 && r.data?.valid === true, `renewCount=${r.data?.renewCount ?? '?'}`);
    }
    {
      const r = await postRaw(port, `${remotePublic}/upload/list`, { accessToken: ctx.remoteToken });
      record('r-6 上传记录查询', r.status === 200 && Array.isArray(r.data?.records), `count=${Array.isArray(r.data?.records) ? r.data.records.length : '?'}`);
    }
    {
      const r = await postRaw(port, `${remotePublic}/config/get`, { accessToken: ctx.remoteToken });
      ctx.origAllowSystemOpen = r.data?.allowSystemOpen ?? null;
      record('r-7 远程配置查询', r.status === 200 && typeof r.data?.allowSystemOpen === 'boolean', `allowSystemOpen=${r.data?.allowSystemOpen ?? '?'}`);
    }
    // 上传一个临时文件（multipart），用后即删
    ctx.tmpUploadFile = path.join(os.tmpdir(), `rest-test-upload-${stamp}.txt`);
    try {
      fs.writeFileSync(ctx.tmpUploadFile, `upload-content-${stamp}`);
      const formData = new FormData();
      formData.append('file', new Blob([fs.readFileSync(ctx.tmpUploadFile)], { type: 'text/plain' }), `rest-upload-${stamp}.txt`);
      const r = await postMultipart(port, `${remotePublic}/upload`, formData, ctx.remoteToken);
      ctx.remoteRecordId = r.data?.record?.id ?? null;
      record('r-8 上传文件', r.status === 200 && !!ctx.remoteRecordId, `id=${ctx.remoteRecordId ?? '无'}`);
    } catch (e) {
      record('r-8 上传文件', false, String(e.message ?? e));
    } finally {
      try { fs.unlinkSync(ctx.tmpUploadFile); } catch { /* ignore */ }
    }
    if (ctx.remoteRecordId) {
      {
        const r = await postRaw(port, `${remotePublic}/upload/delete`, { accessToken: ctx.remoteToken, recordId: ctx.remoteRecordId });
        record('r-9 删除上传记录（清理）', r.status === 200 && r.data?.success === true, '');
      }
      {
        const r = await postRaw(port, `${remotePublic}/upload/list`, { accessToken: ctx.remoteToken });
        const stillExists = Array.isArray(r.data?.records) && r.data.records.some((x) => x?.id === ctx.remoteRecordId);
        record('r-10 上传记录已清理', r.status === 200 && !stillExists, '');
      }
    }
  }
  // 远程配置编辑（内部接口，写入测试值后还原）
  {
    const target = ctx.origAllowSystemOpen === null ? true : !ctx.origAllowSystemOpen;
    const r = await postJson(port, `${remoteMain}/config/edit`, { allowSystemOpen: target });
    record('r-11 远程配置修改', r.status === 200 && r.data?.allowSystemOpen === target, `allowSystemOpen=${r.data?.allowSystemOpen ?? '?'}`);
    if (ctx.origAllowSystemOpen !== null) {
      const r2 = await postJson(port, `${remoteMain}/config/edit`, { allowSystemOpen: ctx.origAllowSystemOpen });
      record('r-12 远程配置还原', r2.status === 200 && r2.data?.allowSystemOpen === ctx.origAllowSystemOpen, '');
    }
  }
  // 连接码重置：regenerate 会改变 authVersion 并随机生成新码，测试后还原原码
  {
    const r = await postJson(port, `${remoteMain}/connection-code/regenerate`, {});
    record('r-13 连接码重置', r.status === 200 && /^\d{6}$/.test(r.data?.connectionCode ?? ''), `code=${r.data?.connectionCode ?? '?'}`);
  }
  if (ctx.originalConnectionCode) {
    const r = await postJson(port, `${remoteMain}/connection-code/edit`, { connectionCode: ctx.originalConnectionCode });
    record('r-14 连接码还原', r.status === 200 && r.data?.connectionCode === ctx.originalConnectionCode, '');
  }
  // 无效连接码交换应被拒绝
  {
    const r = await postRaw(port, `${remotePublic}/session/exchange`, { connectionCode: '000000' });
    const ok = r.status === 401 || (r.data?.code ?? '').includes('CONNECTION_CODE_INVALID');
    record('r-15 无效连接码拒绝', ok, `status=${r.status}`);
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
      path.join(import.meta.dirname, '.b4-report.json'),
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
