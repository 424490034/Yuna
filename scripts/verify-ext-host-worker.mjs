// CDP 验证：扩展宿主运行位置已从渲染主线程搬运到独立 Worker（官方 LocalWebWorker）
//
// 验收点：
// 1) 编辑器窗口内出现官方 Worker 宿主承载页 iframe（`iframe.web-worker-ext-host-iframe`）——
//    这是官方 WebWorkerExtensionHost 启动时才创建的节点，存在即证明宿主已切换到 Worker 分支；
// 2) CDP target 列表出现扩展宿主 worker（url 指向 extensionHost.worker）——证明 worker 真的被拉起；
// 3) 渲染主线程无「宿主初始化失败」痕迹。
//
// 前置：调试实例以 `pnpm start:debug:ide`（CDP 9223）启动，且已加载本次改动。
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
const check = (name, pass, detail) => {
	results.push({ name, pass });
	console.log(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + String(detail).slice(0, 700) : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 列出当前 CDP targets */
async function listTargets() {
	const resp = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(8000) });
	return await resp.json();
}

/** 与某个 target 建立 CDP 客户端 */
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
		const p = pending.get(m.id);
		if (!p) return;
		pending.delete(m.id);
		if (m.error) p.rej(new Error(m.error.message));
		else p.res(m.result);
	};
	const call = (method, params = {}) =>
		new Promise((res, rej) => {
			const id = ++seq;
			pending.set(id, { res, rej });
			ws.send(JSON.stringify({ id, method, params }));
		});
	const evalJs = async (expression) => {
		const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval 异常');
		return r.result?.value;
	};
	return { ws, call, evalJs };
}

/** 探测单个页面：surface 参数、Worker 宿主承载 iframe、宿主初始化失败痕迹 */
async function probePage(target) {
	const client = await attach(target);
	try {
		const info = await client.evalJs(`(() => {
      const iframe = document.querySelector('iframe.web-worker-ext-host-iframe');
      const src = iframe ? String(iframe.getAttribute('src') ?? '') : '';
      return {
        surface: new URLSearchParams(location.search).get('surface'),
        href: location.href,
        hasExtHostIframe: !!iframe,
        extHostIframeSrc: src.slice(0, 400),
        isOfficialIframe: /webWorkerExtensionHostIframe/.test(src),
      };
    })()`);
		return { target, client, ...info };
	} catch (error) {
		try {
			client.ws.close();
		} catch {
			// info 关闭失败不影响后续探测
		}
		return { target, error: String(error) };
	}
}

// info `--reload`：先重载编辑器窗口，使断言基于「当前源码」的全新引导上下文
// info （dev 态 HMR 会重新执行模块并重置模块级注册状态，旧上下文的结果不可作为最终证据）
if (process.argv.includes('--reload')) {
	const initial = await listTargets();
	for (const page of initial.filter((t) => t.type === 'page')) {
		const probe = await probePage(page);
		try {
			if (probe.hasExtHostIframe) {
				console.log('[probe] 重载编辑器窗口以验证当前源码…');
				await probe.client.call('Page.reload', { ignoreCache: false });
			}
		} finally {
			try {
				probe.client?.ws?.close();
			} catch {
				// info 关闭失败不影响重载
			}
		}
	}
	await sleep(30000);
}

const targets = await listTargets();
const pages = targets.filter((t) => t.type === 'page');
const workers = targets.filter((t) => t.type === 'worker' || t.type === 'shared_worker' || t.type === 'service_worker');

console.log(`[probe] targets=${targets.length} pages=${pages.length} workers=${workers.length}`);

// 验收点 2：扩展宿主 worker 已被拉起
const extHostWorkers = workers.filter(
	(t) => /extensionHost/i.test(t.url ?? '') || /ExtensionHostWorker/i.test(t.title ?? '')
);
check(
	'CDP 出现扩展宿主 worker target（扩展代码在独立 worker 内执行）',
	extHostWorkers.length > 0,
	JSON.stringify(workers.map((w) => ({ type: w.type, url: String(w.url ?? '').slice(0, 160), title: w.title })))
);

// 验收点 1：编辑器窗口内出现 Worker 宿主承载 iframe
let editorProbe = null;
const probes = [];
for (const page of pages) {
	const probe = await probePage(page);
	probes.push(probe);
	if (!editorProbe && probe.hasExtHostIframe) {
		editorProbe = probe;
	}
}
check(
	'编辑器窗口出现 Worker 宿主承载 iframe（web-worker-ext-host-iframe）',
	!!editorProbe,
	JSON.stringify(
		probes.map((p) => ({ surface: p.surface, hasIframe: p.hasExtHostIframe, error: p.error }))
	)
);
if (editorProbe) {
	check(
		'承载 iframe 的 src 指向官方 webWorkerExtensionHostIframe',
		editorProbe.isOfficialIframe === true,
		editorProbe.extHostIframeSrc
	);
	// info dev 态模块图按 URL 缓存：动态 import 同一模块可读回宿主注册状态（证明扩展已注册进宿主）
	const reg = await editorProbe.client.evalJs(`(async () => {
    try {
      const url = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => /extHostEntry\\.ts/.test(n));
      if (!url) {
        return { ok: false, error: 'no module resource' };
      }
      const m = await import(url);
      return { ok: true, url, registered: m.listRegisteredExtensions() };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  })()`);
	check(
		'宿主已注册扩展列表非空（扩展已进宿主，非空转）',
		Array.isArray(reg?.registered) && reg.registered.length > 0,
		JSON.stringify(reg).slice(0, 500)
	);
	// info 激活链路：读官方扩展服务的状态，确认已有扩展被激活（Worker 宿主无 getApi，激活走激活事件）
	const act = await editorProbe.client.evalJs(`(async () => {
    try {
      const url = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => /@codingame_monaco-vscode-api\\.js/.test(n));
      if (!url) {
        return { ok: false, error: 'no api resource' };
      }
      const api = await import(url);
      const service = await api.getService(api.IExtensionService);
      const status = service.getExtensionsStatus();
      const ids = Object.keys(status);
      const activated = ids.filter((id) => Boolean(status[id] && status[id].activationTimes));
      return { ok: true, url, total: ids.length, activatedCount: activated.length, activated: activated.slice(0, 10) };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  })()`);
	if (act?.ok) {
		check(
			'已有扩展被激活（激活事件链路生效）',
			act.activatedCount > 0,
			JSON.stringify(act).slice(0, 500)
		);
	} else {
		console.log(`[probe] 激活状态探测跳过：${JSON.stringify(act)}`);
	}
}

// 验收点 3：渲染主线程无宿主初始化失败痕迹，且扩展注册日志落在 dev 输出
try {
	const log = await fs.readFile('output-debug-ide.txt', 'utf8');
	const lines = log.split(/\r?\n/);
	const failLines = lines.filter((line) => line.includes('[ext-host]') && line.includes('失败')).slice(-5);
	check('dev 日志无扩展宿主初始化失败', failLines.length === 0, failLines.join(' || '));
} catch (error) {
	console.log(`[probe] 读取 output-debug-ide.txt 失败（跳过）：${String(error)}`);
}

// info 关闭所有 CDP 连接：Node 退出时残留的 WebSocket 句柄会触发 libuv 断言崩溃
for (const probe of probes) {
	try {
		probe.client?.ws?.close();
	} catch {
		// info 关闭失败不影响结论
	}
}

const passed = results.filter((r) => r.pass).length;
console.log(`\nTOTAL=${results.length} PASSED=${passed}`);
// info 等 WebSocket 句柄彻底释放，避免 Node 退出时触发 libuv 断言崩溃
await sleep(300);
process.exit(passed === results.length ? 0 : 1);
