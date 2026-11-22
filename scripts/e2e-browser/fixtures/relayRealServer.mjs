// info Browser Relay 真实服务 E2E 启动器：在 bun 运行时中启动上游 relay 并输出动态端口
import { pathToFileURL } from 'node:url';

/** relay 模块路径 */
const modulePath = process.env.YUNA_E2E_RELAY_MODULE;

if (!modulePath) {
  process.stderr.write('缺少 YUNA_E2E_RELAY_MODULE\n');
  process.exit(2);
}

const module = await import(pathToFileURL(modulePath).href);
const server = module.startRelayServer({ port: 0, group: false });

process.stdout.write(`${JSON.stringify({ port: server.port })}\n`);

/** 停止服务并退出 */
function shutdown() {
  server.stop();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.stdin.resume();
