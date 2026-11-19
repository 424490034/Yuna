import { parseArgv } from './args.js';
import { runAdd } from './commands/add.js';
import { runInstall } from './commands/install.js';
import { runList } from './commands/list.js';
import { runPair } from './commands/pair.js';
import { runStatus } from './commands/status.js';
import { runPause, runRemove, runResume } from './commands/taskActions.js';
import { runWatch } from './commands/watch.js';
import {
  CLI_VERSION,
  DEFAULT_TIMEOUT_MS,
  ROUTES,
} from './constants.js';
import { resolveEndpoint } from './endpoint.js';
import {
  CliError,
  ExitCode,
  connectionError,
  formatError,
  usageError,
} from './errors.js';
import { printHelp } from './help.js';
import { createClient } from './http.js';
import { createMdxpClient } from './mdxp.js';
import { readTokenFromStdin } from './stdin.js';

// 命令到执行器的映射
const COMMAND_RUNNERS = {
  add: runAdd,
  list: runList,
  status: runStatus,
  watch: runWatch,
  pause: runPause,
  resume: runResume,
  remove: runRemove,
  pair: runPair,
  install: runInstall,
};

// 轻量探测某个端口是否可连接
async function probeClient(client, timeoutMs) {
  try {
    await client.post(ROUTES.activeList, {}, { timeoutMs });
    return true;
  } catch (error) {
    if (error instanceof CliError && error.exitCode === ExitCode.CONNECTION) {
      return false;
    }
    throw error;
  }
}

// 在多个候选端口中选择可用客户端
async function selectClient(endpoint, options, deps) {
  const build = (port) =>
    createClient({
      host: endpoint.host,
      port,
      protocol: endpoint.protocol,
      token: endpoint.token,
      timeout: options.timeout,
      fetchImpl: deps.fetchImpl,
    });

  // 显式端口不额外探测，直接交给实际命令处理
  if (endpoint.ports.length === 1) {
    return build(endpoint.ports[0]);
  }

  const timeoutMs = Math.min(options.timeout ?? DEFAULT_TIMEOUT_MS, 1500);
  for (const port of endpoint.ports) {
    const client = build(port);
    if (await probeClient(client, timeoutMs)) {
      return client;
    }
  }

  throw connectionError(
    `无法连接下载中心（已尝试 ${endpoint.ports
      .map((port) => `${endpoint.host}:${port}`)
      .join(', ')}）。请确认 Yuna 正在运行，或通过 --port 指定端口。`,
    { code: 'ENDPOINT_UNREACHABLE' },
  );
}

// CLI 主入口
export async function main(argv, deps = {}) {
  const write = deps.write ?? ((text) => process.stdout.write(text));
  const writeError = deps.writeError ?? ((text) => process.stderr.write(text));
  const env = deps.env ?? process.env;

  try {
    const parsed = parseArgv(argv);

    if (parsed.command === 'help') {
      printHelp(write, parsed.positionals[0]);
      return ExitCode.OK;
    }
    if (parsed.command === 'version') {
      write(`${CLI_VERSION}\n`);
      return ExitCode.OK;
    }
    // 安装命令不依赖服务连接，提前执行避免 endpoint 限制
    if (parsed.command === 'install') {
      return runInstall({
        options: parsed.options,
        write,
        writeError,
        json: Boolean(parsed.options.json),
        env,
        platform: deps.platform,
        spawnSyncImpl: deps.spawnSyncImpl,
      });
    }

    // 解析 token：优先从 stdin 读取，避免进入命令行历史
    const cliOptions = { ...parsed.options };
    if (cliOptions.remote) {
      cliOptions.mdxp = true;
    }
    if (parsed.command === 'pair') {
      cliOptions.allowMissingConfig = true;
    }
    if (env.YUNA_DOWNLOAD_MDXP === '1') {
      cliOptions.mdxp = true;
    }
    if (cliOptions['token-stdin']) {
      const reader = deps.readTokenFromStdin ?? readTokenFromStdin;
      const token = String(await reader()).trim();
      if (!token) {
        throw usageError('stdin 未提供 token');
      }
      cliOptions.token = token;
      cliOptions.tokenFromStdin = true;
    }

    const endpoint = resolveEndpoint({
      cli: cliOptions,
      env,
      deps: deps.endpointDeps,
    });
    for (const warning of endpoint.warnings) {
      writeError(`warn: ${warning}\n`);
    }

    if (parsed.command === 'pair') {
      const pairClient =
        parsed.positionals.length > 0
          ? createClient({
              host: endpoint.host,
              port: endpoint.ports[0],
              protocol: endpoint.protocol,
              token: endpoint.token,
              timeout: cliOptions.timeout,
              fetchImpl: deps.fetchImpl,
            })
          : null;
      const pairResult = await runPair({
        client: pairClient,
        endpoint,
        options: cliOptions,
        positionals: parsed.positionals,
        write,
        writeError,
        json: Boolean(cliOptions.json),
        signal: deps.signal,
        fetchImpl: deps.fetchImpl,
      });
      // 设备码配对返回退出码，管理子命令返回结果对象
      return typeof pairResult === 'number' ? pairResult : ExitCode.OK;
    }

    const mdxpPort = endpoint.ports[0];
    const mdxpClient = cliOptions.mdxp
      ? createMdxpClient({
          host: endpoint.host,
          port: mdxpPort,
          protocol: endpoint.protocol,
          token: endpoint.token,
          timeout: cliOptions.timeout,
          fetchImpl: deps.fetchImpl,
        })
      : null;
    const client = mdxpClient
      ? null
      : await selectClient(endpoint, cliOptions, deps);
    let exitCode = ExitCode.OK;

    const context = {
      client,
      mdxpClient,
      endpoint,
      options: cliOptions,
      positionals: parsed.positionals,
      write,
      writeError,
      json: Boolean(cliOptions.json),
      signal: deps.signal,
      now: deps.now,
      env,
      platform: deps.platform,
      spawnSyncImpl: deps.spawnSyncImpl,
      setExitCode(code) {
        exitCode = code;
      },
    };

    await COMMAND_RUNNERS[parsed.command](context);
    return exitCode;
  } catch (error) {
    writeError(`${formatError(error)}\n`);
    if (
      env.YUNA_DOWNLOAD_DEBUG === '1' &&
      error instanceof Error &&
      error.stack
    ) {
      writeError(`${error.stack}\n`);
    }
    return error instanceof CliError ? error.exitCode : 1;
  }
}
