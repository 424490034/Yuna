import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_HOST,
  DEFAULT_PORTS,
  DEFAULT_REMOTE_PORTS,
  ENV,
} from './constants.js';
import {
  checkConfigPermissions,
  getDefaultConfigPath,
  readConfigFile,
  readEndpointFile,
} from './config.js';
import { discoverAppEndpoint } from './discover.js';
import { endpointError } from './errors.js';

// 判断是否为本机回环地址
export function isLocalHost(host) {
  const value = String(host ?? '').trim().toLowerCase();
  return (
    value === '127.0.0.1' ||
    value === 'localhost' ||
    value === '::1' ||
    value === '[::1]'
  );
}

// 拒绝非本机地址，显式远程模式除外
export function assertLocalHost(host, { allowRemote = false } = {}) {
  if (!allowRemote && !isLocalHost(host)) {
    throw endpointError(
      `拒绝连接非本机地址：${host}。默认仅允许 127.0.0.1 / localhost / ::1；远程模式请使用 --remote 并启用 HTTPS。`,
    );
  }
}

// 返回第一个非空值
function firstDefined(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return undefined;
}

// 规范化端口号
function normalizePort(value) {
  const port = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw endpointError(`端口无效：${value}`);
  }
  return port;
}

// 去重并保持顺序
function dedupe(values) {
  return [...new Set(values.map(normalizePort))];
}

// 规范化协议
function normalizeProtocol(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const protocol = String(value).trim().toLowerCase();
  if (protocol !== 'http' && protocol !== 'https') {
    throw endpointError(`不支持的协议：${value}（仅支持 http/https）`);
  }
  return protocol;
}

// 解析 endpoint 来源并应用优先级
export function resolveEndpoint({ cli = {}, env = process.env, deps = {} } = {}) {
  const platform = deps.platform ?? process.platform;
  const home = deps.home ?? os.homedir();
  const cwd = deps.cwd ?? process.cwd();
  const fsImpl = deps.fsImpl ?? fs;

  // 用户 CLI 配置文件
  const configPath =
    cli.config ?? env[ENV.config] ?? getDefaultConfigPath(home);
  const configExplicit =
    Boolean(cli.config ?? env[ENV.config]) && !cli.allowMissingConfig;
  const { config = {} } = readConfigFile(configPath, {
    required: configExplicit,
    fsImpl,
  });

  // 显式 endpoint 文件
  const explicitEndpointPath =
    cli['endpoint-file'] ?? env[ENV.endpointFile] ?? config.endpointFile;
  let explicitEndpoint;
  if (explicitEndpointPath) {
    const resolved = path.isAbsolute(explicitEndpointPath)
      ? explicitEndpointPath
      : path.resolve(cwd, explicitEndpointPath);
    const { endpoint } = readEndpointFile(resolved, {
      required: true,
      fsImpl,
    });
    if (endpoint) {
      explicitEndpoint = { source: 'endpoint-file', file: resolved, ...endpoint };
    }
  }

  // 自动发现应用侧 endpoint
  const discovered = discoverAppEndpoint({ env, platform, home, cwd, fsImpl });
  const discoveredEndpoints = discovered.entries.filter(
    (entry) => entry.source === 'app-endpoint',
  );
  const discoveredStores = discovered.entries.filter(
    (entry) => entry.source === 'app-store',
  );
  const discoveredDebug = discovered.entries.filter(
    (entry) => entry.source === 'debug-ready',
  );
  const endpointEntries = explicitEndpoint
    ? [explicitEndpoint]
    : discoveredEndpoints;

  // 按优先级组织来源
  const cliSource = {
    source: cli.tokenFromStdin ? 'stdin' : 'cli',
    host: cli.host,
    port: cli.port,
    token: cli.token,
    protocol: cli.protocol,
  };
  const envSource = {
    source: 'env',
    host: env[ENV.host],
    port: env[ENV.port],
    token: env[ENV.token],
    protocol: env[ENV.protocol],
  };
  const configSource = {
    source: 'config',
    file: configPath,
    host: config.host,
    port: config.port,
    token: config.token,
    protocol: config.protocol,
  };
  const ordered = [
    cliSource,
    envSource,
    configSource,
    ...endpointEntries,
    ...discoveredStores,
  ];

  // 解析主机，仅允许本机地址
  const remote = Boolean(cli.remote);
  const host =
    firstDefined(
      cliSource.host,
      envSource.host,
      configSource.host,
      ...endpointEntries.map((entry) => entry.host),
      ...discoveredStores.map((entry) => entry.host),
    ) ?? DEFAULT_HOST;
  assertLocalHost(host, { allowRemote: remote });

  // 解析协议；远程默认 HTTPS
  const protocol =
    normalizeProtocol(
      firstDefined(
        cliSource.protocol,
        envSource.protocol,
        configSource.protocol,
        ...endpointEntries.map((entry) => entry.protocol),
      ),
    ) ?? (remote ? 'https' : 'http');
  if (remote && protocol === 'http' && !cli['allow-insecure']) {
    throw endpointError(
      '远程连接默认要求 HTTPS；确需明文 HTTP 时请显式使用 --allow-insecure。',
    );
  }

  // 解析端口：显式端口只尝试一个，否则按发现顺序回退
  const explicitPort = firstDefined(
    cliSource.port,
    envSource.port,
    configSource.port,
    explicitEndpoint ? explicitEndpoint.port : undefined,
  );
  const ports =
    explicitPort !== undefined
      ? [normalizePort(explicitPort)]
      : dedupe(
          [
            ...endpointEntries.map((entry) => entry.port),
            ...discoveredStores.map((entry) => entry.port),
            ...discoveredDebug.map((entry) => entry.port),
            ...(remote ? DEFAULT_REMOTE_PORTS : DEFAULT_PORTS),
          ].filter((value) => value !== undefined),
        );

  // token 优先跟随端口来源，避免不同来源错配
  const portSource = ordered.find(
    (source) => source.port !== undefined && source.port !== null && source.port !== '',
  );
  const tokenSource =
    portSource && typeof portSource.token === 'string' && portSource.token.trim()
      ? portSource
      : ordered.find(
          (source) =>
            typeof source.token === 'string' && source.token.trim().length > 0,
        );
  const token = tokenSource ? tokenSource.token.trim() : undefined;

  // 汇总安全提示
  const warnings = [];
  if (tokenSource?.source === 'cli') {
    warnings.push(
      'token 通过命令行参数传入，可能被 shell 历史记录；建议使用环境变量、--token-stdin 或配置文件。',
    );
  }
  if (token && tokenSource?.file) {
    const warning = checkConfigPermissions(tokenSource.file, {
      platform,
      hasToken: true,
      fsImpl,
    });
    if (warning) warnings.push(warning);
  }
  if (discovered.warnings.length > 0) {
    warnings.push(...discovered.warnings);
  }

  return {
    host,
    ports,
    token,
    tokenSource: tokenSource?.source,
    protocol,
    configPath,
    warnings,
    sources: ordered,
  };
}
