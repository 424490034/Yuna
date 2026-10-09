// CDP 验证：扩展宿主搬运到独立 Node 进程（真正的 VS Code Node 扩展宿主）
//
// 验收点：
// 1) preload 暴露 extHostNode 通道与相关 API
// 2) 渲染层已注入 Node 进程宿主（window.__yunaExtHostNode.injected === true）
// 3) workbench 已调用宿主 start() 并取得协议（linked === true）
// 4) 主进程成功拉起宿主子进程并加载宿主 bundle（dev 日志）
// 5) dev 日志无宿主加载/初始化失败
//
// 前置：1) 已跑 node scripts/ext-host-node/build.mjs 产出宿主 bundle；
//       2) 调试实例以 pnpm start:debug:ide 启动（CDP 9223）；
//       3) 本脚本会以 ?extHostNode=1&surface=editor 重载 IDE 窗口（注入须在窗口加载时发生）。
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
const check = (name, pass, detail) => {
	results.push({ name, pass, detail: detail === undefined ? undefined : String(detail).slice(0, 900) });
	console.log(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + String(detail).slice(0, 900) : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** info 列出当前 CDP targets */
async function listTargets() {
	const resp = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(8000) });
	return await resp.json();
}

/** info 与某个 target 建立 CDP 客户端 */
async function attach(target) {
	const ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((res, rej) => {
		ws.onopen = res;
		ws.onerror = rej;
	});
	let seq = 0;
	const pending = new Map();
	ws.onmessage = (ev) => {
		const m = JSON.parse(ev.data);
		if (m.method) return;
		const p = pending.get(m.id);
		if (!p) return;
		pending.delete(m.id);
		if (m.error) p.rej(new Error(m.error.message));
		else p.res(m.result);
	};
	// info 每个 CDP 调用都带超时：页面重载/销毁期间 Runtime.evaluate 会永不返回，无超时会让脚本永久挂起
	const call = (method, params = {}, timeoutMs = 60000) =>
		new Promise((res, rej) => {
			const id = ++seq;
			const timer = setTimeout(() => {
				pending.delete(id);
				rej(new Error(`${method} 超时（${timeoutMs}ms）`));
			}, timeoutMs);
			pending.set(id, {
				res: (v) => {
					clearTimeout(timer);
					res(v);
				},
				rej: (e) => {
					clearTimeout(timer);
					rej(e);
				},
			});
			ws.send(JSON.stringify({ id, method, params }));
		});
	const evalJs = async (expression, timeoutMs = 60000) => {
		const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval 异常');
		return r.result?.value;
	};
	return { ws, call, evalJs };
}

/** info 找 IDE 页面 target */
async function findIdePage() {
	const targets = await listTargets();
	return targets.find((t) => t.type === 'page' && /ide\.html/.test(t.url ?? '')) ?? null;
}

const first = await findIdePage();
if (!first) {
	console.log('FAIL | 未找到 IDE 页面（请先启动 pnpm start:debug:ide）');
	process.exit(1);
}
console.log(`[probe] IDE 页面：${first.url}`);

// info 总是重载一次：宿主注入须发生在窗口加载时；且 dev 态依赖预打包可能已变化，
// info 旧页面会持有失效模块（实测表现为 App.tsx 动态导入失败），必须重新加载
const [base, hash] = first.url.split('#');
const nextUrl = `${base}${base.includes('?') ? '&' : '?'}extHostNode=1&surface=editor${hash ? `#${hash}` : ''}`;
console.log(`[probe] 重载（目标 ${nextUrl.slice(0, 120)}）`);
const boot = await attach(first);
if (/extHostNode=1/.test(first.url)) {
	// info 同 URL 赋值不会触发重载，改用显式 reload（忽略缓存，确保拿到最新预打包依赖）
	await boot.call('Page.reload', { ignoreCache: true }).catch(() => undefined);
} else {
	await boot.evalJs(`location.href = ${JSON.stringify(nextUrl)}; true`).catch(() => undefined);
}
try {
	boot.ws.close();
} catch {
	// info 关闭失败不影响后续
}
// info 给页面留出首屏加载时间，再进入注入就绪轮询
await sleep(20000);
// info 无论刚导航与否都轮询等待注入就绪：dev 态冷启动 monaco 模块图可能需数分钟，故给足上限
for (let i = 0; i < 40; i += 1) {
	const page = await findIdePage().catch(() => null);
	if (page) {
		let ready = false;
		try {
			const c = await attach(page);
			ready = Boolean(await c.evalJs(`window.__yunaExtHostNode && window.__yunaExtHostNode.injected`));
			c.ws.close();
		} catch {
			// info 探测失败按未就绪处理，继续轮询
		}
		if (ready) break;
	}
	await sleep(10000);
}

const page = await findIdePage();
if (!page) {
	console.log('FAIL | 重载后未找到 IDE 页面');
	process.exit(1);
}
let client = null;
try {
	client = await attach(page);
	const probe = await client.evalJs(`(() => {
    const s = window.__yunaExtHostNode;
    const bridge = window.electron && window.electron.extHostNode;
    return {
      href: location.href,
      hasBridge: Boolean(bridge && bridge.connect && bridge.post && bridge.onMessage && bridge.onReady),
      injected: Boolean(s && s.injected),
      linked: Boolean(s && s.linked),
      handshaked: Boolean(s && s.handshaked),
    };
  })()`);
	check('preload 已暴露 extHostNode 通道（connect/post/onMessage/onReady）', probe?.hasBridge === true, JSON.stringify(probe));
	check('渲染层已注入 Node 进程宿主', probe?.injected === true, JSON.stringify(probe));
	check('workbench 已调用宿主 start() 并取得协议', probe?.linked === true, JSON.stringify(probe));
	// info `linked` 在握手前即置位，只能证明协议已建；握手是否成功须看 handshaked
	check('宿主与子进程已完成握手（Ready → initData → Initialized）', probe?.handshaked === true, JSON.stringify(probe));

	// info 扩展状态：注册是逐条异步推进的（每条都要读清单 + 增量登记），
	// info 页面就绪后立刻读会只看到内置扩展，故先轮询到「扩展总数连续多次不再增长」再断言
	// info 该调用内含收敛轮询，超时给到 180s
	const act = await client.evalJs(`(async () => {
    try {
      const url = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => /@codingame_monaco-vscode-api\\.js/.test(n));
      if (!url) return { ok: false, error: 'no api module resource' };
      const api = await import(url);
      const service = await api.getService(api.IExtensionService);
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      // info 等注册收敛：连续 4 次采样总数不变即认为注册结束（上限约 150s）
      let last = -1;
      let stable = 0;
      let samples = 0;
      for (let i = 0; i < 30; i += 1) {
        const n = Object.keys(service.getExtensionsStatus()).length;
        samples += 1;
        if (n === last) stable += 1;
        else {
          stable = 0;
          last = n;
        }
        if (samples >= 2 && stable >= 3) break;
        await sleep(5000);
      }
      const status = service.getExtensionsStatus();
      const ids = Object.keys(status);
      const activated = ids.filter((id) => Boolean(status[id] && status[id].activationTimes));
      const errored = ids.filter((id) => Boolean(status[id] && status[id].activationError));
      const started = ids.filter((id) => Boolean(status[id] && status[id].activationStarted));
      return { ok: true, total: ids.length, samples, startedCount: started.length, activatedCount: activated.length, erroredCount: errored.length, ids: ids.slice(0, 40), activated: activated.slice(0, 12), errored: errored.slice(0, 6) };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  })()`, 180000);
	if (act?.ok) {
		// info 注册是否突破卡点：宿主未完成握手时 workbench 的增量注册会持锁阻塞，
		// info 注册表只会剩内置扩展；握手成功后应出现全部已安装扩展
		check('扩展已注册进宿主（突破注册卡点）', act.total >= 10, JSON.stringify(act).slice(0, 700));
		check('已有扩展被激活', act.activatedCount > 0, JSON.stringify(act).slice(0, 700));
		check('已激活扩展无激活错误', act.erroredCount === 0, JSON.stringify(act.errored).slice(0, 400));
	} else {
		check('扩展激活状态探测', false, JSON.stringify(act));
	}
} catch (error) {
	check('渲染层状态探测', false, String(error));
} finally {
	try {
		client?.ws?.close();
	} catch {
		// info 关闭失败不影响结论
	}
}

// info 读 dev 日志确认主进程/子进程侧
try {
	const log = await fs.readFile('output-debug-ide.txt', 'utf8');
	const lines = log.split(/\r?\n/).filter((l) => l.includes('[ext-host-node]'));
	const spawnLine = lines.filter((l) => l.includes('子进程已拉起')).slice(-2);
	const loadLine = lines.filter((l) => l.includes('宿主 bundle 已加载')).slice(-2);
	const failLine = lines.filter((l) => l.includes('失败')).slice(-3);
	check('主进程已拉起宿主子进程', spawnLine.length > 0, spawnLine.join(' || '));
	check('宿主 bundle 已在子进程加载完成', loadLine.length > 0, loadLine.join(' || '));
	check('dev 日志无宿主加载/初始化失败', failLine.length === 0, failLine.join(' || '));
} catch (error) {
	console.log(`[probe] 读取 output-debug-ide.txt 失败（跳过）：${String(error)}`);
}

const passed = results.filter((r) => r.pass).length;
console.log(`\nTOTAL=${results.length} PASSED=${passed}`);
// info 结果落盘：控制台输出在长任务里可能被截断，落盘便于完整取回失败项
try {
	await fs.writeFile(
		'node_modules/.cache/ext-host-node-verify.json',
		JSON.stringify({ total: results.length, passed, results }, null, 2)
	);
} catch {
	// info 落盘失败不影响退出码
}
// info 等 WebSocket 句柄释放，避免 Node 退出时触发 libuv 断言
await sleep(300);
process.exit(passed === results.length ? 0 : 1);
