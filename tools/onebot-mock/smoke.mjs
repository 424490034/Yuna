// info OneBot v11 mock 协议端冒烟脚本：连接反向 WS 后按场景注入事件帧并统计应用侧动作帧
// info 用法：node tools/onebot-mock/smoke.mjs --port 6700 [--token xxx] [--scenario text|mention|dedupe|action|oversize] [--timeout 15000]

import WebSocket from 'ws';

// info 解析命令行参数
function parseArgs() {
  const args = { port: 6700, token: '', scenario: 'text', timeoutMs: 15000 };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--port') args.port = Number(argv[i + 1]);
    if (argv[i] === '--token') args.token = argv[i + 1];
    if (argv[i] === '--scenario') args.scenario = argv[i + 1];
    if (argv[i] === '--timeout') args.timeoutMs = Number(argv[i + 1]);
  }
  return args;
}

// info 构造标准事件帧（默认私聊文本）
function makeFrame(overrides) {
  return {
    post_type: 'message',
    message_type: 'private',
    message_id: Date.now(),
    user_id: 10001,
    message: [{ type: 'text', data: { text: '冒烟测试' } }],
    time: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

// info 主流程：连接 → 注入 → 收集动作帧 → 输出结果并收敛退出码
async function main() {
  const args = parseArgs();
  const headers = args.token ? { Authorization: `Bearer ${args.token}` } : {};
  const ws = new WebSocket(`ws://127.0.0.1:${args.port}`, { headers });
  const receivedActions = [];
  ws.on('message', (raw) => {
    const frame = JSON.parse(String(raw));
    if (frame.action) {
      receivedActions.push(frame);
      // info 按 echo 回成功回包（模拟协议端执行动作）
      ws.send(JSON.stringify({ status: 'ok', retcode: 0, data: { message_id: 1 }, echo: frame.echo }));
    }
  });
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  // info 按场景注入事件帧
  if (args.scenario === 'text') {
    ws.send(JSON.stringify(makeFrame({ message_id: 9001 })));
  } else if (args.scenario === 'mention') {
    ws.send(JSON.stringify(makeFrame({ message_type: 'group', group_id: 1, message_id: 9002, message: [{ type: 'text', data: { text: '未触发' } }] })));
    ws.send(JSON.stringify(makeFrame({ message_type: 'group', group_id: 1, message_id: 9003, message: [{ type: 'at', data: { qq: 'all' } }, { type: 'text', data: { text: '触发' } }] })));
  } else if (args.scenario === 'dedupe') {
    const frame = makeFrame({ message_id: 9004 });
    ws.send(JSON.stringify(frame));
    ws.send(JSON.stringify(frame));
  } else if (args.scenario === 'oversize') {
    ws.send(JSON.stringify(makeFrame({ message_id: 9005, message: [{ type: 'text', data: { text: '长'.repeat(2000) } }] })));
  }

  // info 等待动作帧直至超时
  const deadline = Date.now() + args.timeoutMs;
  while (Date.now() < deadline) {
    if (receivedActions.length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  ws.close();
  console.log(`[smoke] 场景=${args.scenario} 收到动作帧=${receivedActions.length}`);
  for (const action of receivedActions) {
    console.log(`[smoke] action=${action.action} echo=${action.echo}`);
  }
  process.exitCode = receivedActions.length > 0 ? 0 : 1;
}

main().catch((error) => {
  console.error('[smoke] 失败:', error);
  process.exitCode = 1;
});
