import { ROUTES } from '../constants.js';
import { serverError, usageError } from '../errors.js';
import { loadSource } from '../torrent.js';

// 构建引擎选项
function buildEngineOptions(options) {
  const engineOptions = {};
  if (typeof options.dir === 'string' && options.dir.trim()) {
    engineOptions.dir = options.dir.trim();
  }
  return Object.keys(engineOptions).length > 0 ? engineOptions : undefined;
}

// 通过 MDXP 添加任务
async function runMdxpAdd(context, loaded) {
  const { mdxpClient, options, write } = context;
  const uris = loaded.filter((item) => item.kind === 'uri');
  const magnets = loaded.filter((item) => item.kind === 'magnet');
  const torrents = loaded.filter((item) => item.kind === 'torrent');
  const outs = options.out ?? [];
  if (outs.length > 0 && outs.length !== uris.length) {
    throw usageError(
      `--out 数量（${outs.length}）必须与 URL 数量（${uris.length}）一致`,
    );
  }
  if (outs.length > 0 && (magnets.length > 0 || torrents.length > 0)) {
    throw usageError('--out 仅支持 URL 任务');
  }
  const gids = [];
  for (let index = 0; index < uris.length; index += 1) {
    const uri = uris[index].uri;
    const result = await mdxpClient.call('download/add', {
      kind: 'url',
      uri,
      saveDir: options.dir,
      filename: outs[index],
    });
    if (Array.isArray(result?.gids)) {
      gids.push(...result.gids);
    }
  }
  for (const item of magnets) {
    const result = await mdxpClient.call('download/add', {
      kind: 'magnet',
      uri: item.torrent,
      saveDir: options.dir,
    });
    if (Array.isArray(result?.gids)) {
      gids.push(...result.gids);
    }
  }
  for (const item of torrents) {
    const result = await mdxpClient.call('download/add', {
      kind: 'torrent',
      torrent: item.torrent,
      saveDir: options.dir,
    });
    if (Array.isArray(result?.gids)) {
      gids.push(...result.gids);
    }
  }
  if (context.json) {
    write(`${JSON.stringify({ ok: true, gids }, null, 2)}\n`);
  } else {
    for (const gid of gids) {
      write(`已添加任务 ${gid}\n`);
    }
  }
  return gids;
}

// 添加下载任务
export async function runAdd(context) {
  const { client, options, positionals, write } = context;
  const loaded = positionals.map((source) => loadSource(source));
  if (context.mdxpClient) {
    return runMdxpAdd(context, loaded);
  }

  const uris = [];
  const torrents = [];
  for (const item of loaded) {
    if (item.kind === 'uri') {
      uris.push(item);
    } else {
      torrents.push(item);
    }
  }

  const outs = options.out ?? [];
  if (outs.length > 0) {
    if (torrents.length > 0) {
      throw usageError('--out 仅支持 URL 下载源');
    }
    if (outs.length !== uris.length) {
      throw usageError(
        `--out 数量（${outs.length}）必须与 URL 数量（${uris.length}）一致`,
      );
    }
  }

  const engineOptions = buildEngineOptions(options);
  const duplicatePolicy = options['duplicate-policy'];
  const gids = [];

  // 普通 URL 合并为一次 addUri 调用
  if (uris.length > 0) {
    const body = { uris: uris.map((item) => item.uri) };
    if (outs.length > 0) {
      body.outs = outs;
    }
    if (engineOptions) {
      body.options = engineOptions;
    }
    if (duplicatePolicy) {
      body.duplicatePolicy = duplicatePolicy;
    }
    const result = await client.post(ROUTES.addUri, body);
    if (!Array.isArray(result)) {
      throw serverError('添加任务响应格式异常', { code: 'INVALID_RESPONSE' });
    }
    gids.push(...result);
  }

  // 磁力链接和种子文件逐个走 addTorrent
  for (const item of torrents) {
    const body = { torrent: item.torrent };
    if (engineOptions) {
      body.options = engineOptions;
    }
    if (duplicatePolicy) {
      body.duplicatePolicy = duplicatePolicy;
    }
    const result = await client.post(ROUTES.addTorrent, body);
    if (!Array.isArray(result)) {
      throw serverError('添加任务响应格式异常', { code: 'INVALID_RESPONSE' });
    }
    gids.push(...result);
  }

  if (context.json) {
    write(`${JSON.stringify({ ok: true, gids }, null, 2)}\n`);
  } else if (gids.length === 0) {
    write('未添加任务（可能已存在或服务端未返回 GID）。\n');
  } else {
    for (const gid of gids) {
      write(`已添加任务 ${gid}\n`);
    }
  }

  return gids;
}
