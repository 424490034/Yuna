// info IDE 常驻 Bun worker 入口：经 stdin/stdout JSONL RPC 驱动 IDE 上游工具与能力工具
// info 由 scripts/bundle-ide-tool.mjs 打包到 build/ide/dist/ide-tool-worker.js（bun build --target=bun）
// info 仅支持捆绑 Bun 执行（EditTool 读 Bun.env、bun:sqlite、import with type:text 均 Bun 专属）
// info 协议见 ../protocol.ts（与主进程共用类型与编解码）
// info 帧处理逻辑见 ideToolWorkerRuntime.ts（无进程副作用，便于单测）

import { VERSION } from '@oh-my-pi/pi-coding-agent';

import {
  encodeOmpFrame,
  isMainToWorkerFrame,
  IdeToolJsonlParser,
  type IdeToolMainToWorkerFrame,
  type IdeToolWorkerToMainFrame,
} from '../protocol';

import { createWorkerRuntime } from './ideToolWorkerRuntime';

/** 向主进程写一帧（stdout 仅承载 JSONL，其余诊断一律走 stderr） */
function send(frame: IdeToolWorkerToMainFrame): void {
  process.stdout.write(encodeOmpFrame(frame));
}

/** worker 运行时（帧分发与会话管理） */
const runtime = createWorkerRuntime(send);

/** 主循环：stdin 字节流 → 流式解码 → 逐帧分发 */
async function main(): Promise<void> {
  const decoder = new TextDecoder('utf-8');
  const parser = new IdeToolJsonlParser<IdeToolMainToWorkerFrame>((reason) => {
    process.stderr.write(`[ide-tool-worker][corrupt-frame] ${reason}\n`);
  });
  for await (const chunk of Bun.stdin.stream()) {
    const text = decoder.decode(chunk, { stream: true });
    for (const frame of parser.push(text)) {
      if (isMainToWorkerFrame(frame)) runtime.dispatch(frame);
      else process.stderr.write(`[ide-tool-worker][bad-frame] ${JSON.stringify(frame).slice(0, 200)}\n`);
    }
  }
}

// info 启动即发握手帧（版本 + 工具清单），主进程以此为就绪标记
send({ type: 'ready', ideToolVersion: VERSION, tools: runtime.readyTools() });
void main().catch((error: unknown) => {
  process.stderr.write(`[ide-tool-worker][fatal] ${String(error)}\n`);
  process.exit(1);
});
