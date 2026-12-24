/**
 * 租用实例上的引擎脚本：安装 llama.cpp、启动 / 查询 / 停止 llama-server。
 * 所有插值都经过校验或单引号包裹，不拼接未净化的输入。
 */
import { assertFileName, assertInstanceId, assertSlug, shq, SshError } from './remoteSsh';
import type { ScriptRunner } from './remoteSsh';
import type { RunResult, StdinSource } from '../../../shared/localLlm/remoteSshTypes';
import type { RemoteOpKind, RemoteOpState } from '../../../shared/localLlm/remoteOps';

// 实例上的服务目录
export const SRV_DIR = '~/.llmsrv';

// 安装脚本 id / 目录名安全字符
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// 校验服务名
function assertName(value: string): string {
  if (!NAME_RE.test(value)) throw new SshError('transport', `Not a valid service name: ${value.slice(0, 64)}`);
  return value;
}

// 端口校验
function assertPort(value: unknown): number {
  const port = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new SshError('transport', 'The server port is not valid.');
  }
  return port;
}

// 模型路径校验：绝对路径且无引号
function assertModelPath(value: unknown): string {
  const p = typeof value === 'string' ? value.trim() : '';
  if (!p.startsWith('/') || p.includes("'") || p.includes('..') || p.length > 512) {
    throw new SshError('transport', 'The model path must be an absolute path on the instance.');
  }
  return p;
}

// 安装 llama.cpp（含依赖）到 /llama.cpp 并构建 CUDA 版
export function installScript(): string {
  return [
    'set -e',
    'export DEBIAN_FRONTEND=noninteractive',
    'command -v git >/dev/null && command -v cmake >/dev/null && command -v g++ >/dev/null \\',
    '  || { apt-get update -y && apt-get install -y git cmake g++ curl ca-certificates; }',
    'test -d /llama.cpp || git clone --depth 1 https://github.com/ggml-org/llama.cpp /llama.cpp',
    'cd /llama.cpp',
    'cmake -B build -DGGML_CUDA=ON -DCMAKE_BUILD_TYPE=Release',
    'cmake --build build --config Release -j "$(nproc)"',
    'echo INSTALL_DONE',
  ].join('\n');
}

// 模型仓库 id（org/name）
const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

// 在实例上下载一个 GGUF 仓库到 ~/models/<folder>（断点续传）
export function downloadScript(repo: string, folder: string, fileName?: string): string {
  if (!REPO_RE.test(repo)) throw new SshError('transport', `Not a model repo id: ${repo.slice(0, 96)}`);
  const dir = assertSlug(folder);
  const file = fileName ? assertFileName(fileName) : '';
  return [
    'set -e',
    'command -v hf >/dev/null 2>&1 || pip install -q -U "huggingface_hub[cli]"',
    `mkdir -p "$HOME/models/${dir}"`,
    file
      ? `hf download ${shq(repo)} ${shq(file)} --local-dir "$HOME/models/${dir}"`
      : `hf download ${shq(repo)} --include '*.gguf' --local-dir "$HOME/models/${dir}"`,
    'echo DOWNLOAD_DONE',
  ].join('\n');
}

// 列出实例上的模型文件
export function listModelsScript(): string {
  return [
    `mkdir -p "$HOME/models"`,
    `find "$HOME/models" -maxdepth 3 -name '*.gguf' -printf '%p\\t%s\\t%f\\n' 2>/dev/null | head -n 300`,
  ].join('\n');
}

// 解析 find 输出为 [路径, 字节, 文件名]
export function parseModelFiles(stdout: string): { path: string; size: number; name: string }[] {
  const out: { path: string; size: number; name: string }[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const parts = line.split('\t');
    if (parts.length !== 3) continue;
    const size = Number(parts[1]);
    if (!Number.isFinite(size)) continue;
    out.push({ path: parts[0], size, name: parts[2] });
  }
  return out;
}

// 启动脚本参数
export interface ServerStartOptions {
  // 实例上的模型文件
  modelPath: string;
  // 服务名（pid / 日志文件后缀）
  name: string;
  // 监听端口
  port: number;
  // 上下文长度（可选）
  ctxSize?: number;
  // 视觉投影 mmproj 文件在实例上的绝对路径（可选，多模态视觉模型用）
  mmprojPath?: string;
}

// 启动 llama-server（nohup 后台，pid 与日志落盘）
export function serverStartScript(opts: ServerStartOptions): string {
  const model = shq(assertModelPath(opts.modelPath));
  const name = assertName(opts.name);
  const port = assertPort(opts.port);
  const ctx =
    opts.ctxSize !== undefined && Number.isInteger(opts.ctxSize) && opts.ctxSize >= 256
      ? `--ctx-size ${opts.ctxSize}`
      : '';
  const mmproj = opts.mmprojPath && opts.mmprojPath.trim()
    ? `--mmproj ${shq(assertModelPath(opts.mmprojPath.trim()))}`
    : '';
  return [
    'set -e',
    `mkdir -p ${SRV_DIR}`,
    `if [ -f ${SRV_DIR}/pid_${name} ] && kill -0 "$(cat ${SRV_DIR}/pid_${name})" 2>/dev/null; then echo ALREADY_RUNNING; exit 0; fi`,
    `test -f ${model} || { echo NO_MODEL; exit 3; }`,
    `nohup /llama.cpp/build/bin/llama-server -m ${model} --alias ${shq(name)} --host 127.0.0.1 --port ${port}${
      ctx ? ` ${ctx}` : ''
    }${mmproj ? ` ${mmproj}` : ''} > ${SRV_DIR}/log_${name} 2>&1 &`,
    `echo $! > ${SRV_DIR}/pid_${name}`,
    'echo STARTED',
  ].join('\n');
}

// 查询脚本：进程 / 健康 / 日志尾部
export function serverStatusScript(name: string, port: unknown): string {
  const safe = assertName(name);
  const p = assertPort(port);
  return [
    `if [ -f ${SRV_DIR}/pid_${safe} ] && kill -0 "$(cat ${SRV_DIR}/pid_${safe})" 2>/dev/null; then echo "RUNNING $(cat ${SRV_DIR}/pid_${safe})"; else echo STOPPED; fi`,
    `curl -s -m 3 "http://127.0.0.1:${p}/health" >/dev/null 2>&1 && echo HEALTH_OK || echo HEALTH_NO`,
    `tail -n 40 ${SRV_DIR}/log_${safe} 2>/dev/null || true`,
  ].join('\n');
}

// 停止脚本
export function serverStopScript(name: string): string {
  const safe = assertName(name);
  return [
    `if [ -f ${SRV_DIR}/pid_${safe} ]; then kill "$(cat ${SRV_DIR}/pid_${safe})" 2>/dev/null || true; rm -f ${SRV_DIR}/pid_${safe}; fi`,
    'echo STOPPED',
  ].join('\n');
}

// 查询结果解析
export interface ServerStatus {
  running: boolean;
  pid: number | null;
  healthy: boolean;
  log: string;
}

// 解析查询输出
export function parseServerStatus(stdout: string): ServerStatus {
  const lines = stdout.split(/\r?\n/);
  let running = false;
  let pid: number | null = null;
  let healthy = false;
  const log: string[] = [];
  for (const line of lines) {
    if (line.startsWith('RUNNING ')) {
      running = true;
      const value = Number(line.slice('RUNNING '.length).trim());
      pid = Number.isFinite(value) ? value : null;
    } else if (line === 'STOPPED' && log.length === 0) {
      running = false;
    } else if (line === 'HEALTH_OK') {
      healthy = true;
    } else if (line === 'HEALTH_NO') {
      healthy = false;
    } else if (line.trim()) {
      log.push(line);
    }
  }
  return { running, pid, healthy, log: log.slice(-40).join('\n') };
}

// 操作状态最多保留的行
const MAX_OP_LINES = 200;

// 后台操作管理器
export class RemoteOps {
  // 当前状态
  private state: RemoteOpState = {
    running: false,
    kind: null,
    instanceId: null,
    lines: [],
    error: null,
    finishedAt: null,
  };

  constructor(private readonly deps: { runner: ScriptRunner; now?: () => number }) {}

  // 读取状态
  get(): RemoteOpState {
    return { ...this.state, lines: [...this.state.lines] };
  }

  // 启动一个操作；运行中拒绝
  start(
    kind: RemoteOpKind,
    instanceId: number,
    script: string,
    timeoutMs: number,
    stdin?: StdinSource,
  ): RemoteOpState {
    if (this.state.running) return this.get();
    const now = this.deps.now ?? Date.now;
    this.state = { running: true, kind, instanceId, lines: [], error: null, finishedAt: null };
    void (async () => {
      try {
        const result: RunResult = await this.deps.runner.run(instanceId, script, {
          timeoutMs,
          ...(stdin ? { stdin } : {}),
          onLine: (line) => {
            this.state.lines.push(line);
            if (this.state.lines.length > MAX_OP_LINES) {
              this.state.lines.splice(0, this.state.lines.length - MAX_OP_LINES);
            }
          },
        });
        if (result.code !== 0) this.state.error = `命令退出码 ${result.code}`;
      } catch (error) {
        this.state.error = error instanceof Error ? error.message : String(error);
      } finally {
        this.state.running = false;
        this.state.finishedAt = now();
      }
    })();
    return this.get();
  }
}

// 校验并暴露实例 id（复用断言，方便调用方）
export const checkInstanceId = assertInstanceId;
export const checkSlug = assertSlug;
