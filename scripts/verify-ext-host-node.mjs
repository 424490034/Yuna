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
// info 无论刚导航与否都轮询等待注入就绪：dev 态冷启动 monaco 模块图可能需数分钟，故给足上限。
// info 就绪条件必须含「宿主握手完成」与「monaco 预打包模块已加载」——只等 injected 会过早跳出，
// info 随后读到 linked/handshaked 仍为 false、扩展状态探测报 no api module resource（实测假失败）
const readyExpr = `(() => {
  const s = window.__yunaExtHostNode;
  const hasApiModule = performance
    .getEntriesByType('resource')
    .some((e) => /@codingame_monaco-vscode-api\\.js/.test(e.name));
  return {
    injected: Boolean(s && s.injected),
    linked: Boolean(s && s.linked),
    handshaked: Boolean(s && s.handshaked),
    hasApiModule,
  };
})()`;
for (let i = 0; i < 40; i += 1) {
	const page = await findIdePage().catch(() => null);
	if (page) {
		let ready = false;
		try {
			const c = await attach(page);
			const state = await c.evalJs(readyExpr);
			ready = state?.handshaked === true && state?.hasApiModule === true;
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
/**
 * info 页面在探测期间可能被主进程重置而更换 target（实测报 `Inspected target navigated or closed`）：
 * info 此时重新定位页面并重连后重试，避免把「页面换了」误判成功能失败。
 */
async function evalResilient(expression, timeoutMs = 60000, attempts = 4) {
	for (let i = 0; i < attempts; i += 1) {
		try {
			return await client.evalJs(expression, timeoutMs);
		} catch (error) {
			const message = String(error && error.message ? error.message : error);
			// info 只在连接层面失效时重试；表达式内部异常属被测对象问题，直接抛出
			if (i === attempts - 1 || !/navigated or closed|超时|WebSocket|not found/i.test(message)) {
				throw error;
			}
			await sleep(5000);
			const next = await findIdePage().catch(() => null);
			if (!next) continue;
			try {
				client.ws.close();
			} catch {
				// info 关闭失败不影响重连
			}
			client = await attach(next);
		}
	}
}
try {
	client = await attach(page);
	const probe = await evalResilient(`(() => {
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
	const act = await evalResilient(`(async () => {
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
      // info 「本方登记的扩展」与「宿主实际持有」的比对：宿主类型判定返回 null 时扩展会被静默丢弃
      // info （注册既不抛错、也不进注册表），只看总数发现不了，必须用这个差集当门禁
      let intended = [];
      try {
        const entryUrl = performance
          .getEntriesByType('resource')
          .map((e) => e.name)
          .find((n) => /extHostEntry\\.ts/.test(n));
        if (entryUrl) {
          const entry = await import(entryUrl);
          intended = entry.listRegisteredExtensions();
        }
      } catch {
        // info 取不到意图注册集合时跳过该项比对（不影响其余断言）
      }
      const held = new Set(ids);
      const missing = intended.filter((id) => !held.has(id));
      // info 宿主分派语义（桌面版）：main 入口（workspace / ui 类型）→ 本地进程宿主（kind=1）；
      // info browser 入口（web 类型）→ Worker 宿主（kind=2）——其代码是浏览器 bundle，Node 宿主无法执行
      const descriptions =
        service._registry && typeof service._registry.getAllExtensionDescriptions === 'function'
          ? service._registry.getAllExtensionDescriptions()
          : [];
      const kindOf = (extensionId) => {
        const extStatus = status[extensionId];
        return extStatus && extStatus.runningLocation ? extStatus.runningLocation.kind : null;
      };
      const mainOnly = descriptions.filter((d) => d.main && !d.browser).map((d) => d.identifier.value);
      const browserOnly = descriptions.filter((d) => d.browser && !d.main).map((d) => d.identifier.value);
      const wrongMainOnly = mainOnly.filter((extensionId) => kindOf(extensionId) !== 1);
      const wrongBrowserOnly = browserOnly.filter((extensionId) => kindOf(extensionId) !== 2);
      const eslintDescription = descriptions.find((d) => d.identifier.value === 'dbaeumer.vscode-eslint');
      // info 选择器判定与实际运行位置的比对：两者必须同源（装配时序 + 选择器全签名门控）
      const tracker = service._runningLocations;
      const picker = service._extensionHostKindPicker;
      const pickedOf = (description) => {
        try {
          const kinds =
            tracker && typeof tracker.readExtensionKinds === 'function' ? tracker.readExtensionKinds(description) : [];
          return picker ? picker.pickExtensionHostKind(description.identifier, kinds ?? [], true, false, 0) : null;
        } catch {
          return null;
        }
      };
      const mismatch = descriptions
        .map((d) => ({ id: d.identifier.value, picked: pickedOf(d), actual: kindOf(d.identifier.value) }))
        .filter((row) => typeof row.picked === 'number' && row.picked !== row.actual);
      // info 浏览器（Worker）扩展宿主是否真的被创建：官方宿主会在容器里插入隐藏 iframe 承载 worker
      const workerIframePresent = Boolean(document.querySelector('iframe.web-worker-ext-host-iframe'));
      // info 宿主选择器语义的落点模式（引导流程写入）：prototype = 服务构造前已改写，首次分配即桌面语义；
      // info instance = 退化为构造后替换实例字段（此前已缓存的运行位置不回算）；none = 未生效
      const pickerMode = globalThis.__yunaExtHostKindPickerMode ?? null;
      return {
        ok: true,
        total: ids.length,
        workerIframePresent,
        pickerMode,
        mismatchCount: mismatch.length,
        mismatch: mismatch.slice(0, 10),
        samples,
        startedCount: started.length,
        activatedCount: activated.length,
        erroredCount: errored.length,
        intendedCount: intended.length,
        missingCount: missing.length,
        missing: missing.slice(0, 30),
        ids: ids.slice(0, 40),
        activated: activated.slice(0, 12),
        errored: errored.slice(0, 6),
        mainOnlyCount: mainOnly.length,
        browserOnlyCount: browserOnly.length,
        wrongMainOnlyCount: wrongMainOnly.length,
        wrongMainOnly: wrongMainOnly.slice(0, 6),
        wrongBrowserOnlyCount: wrongBrowserOnly.length,
        wrongBrowserOnly: wrongBrowserOnly.slice(0, 6),
        // info Worker 宿主分派核算：分派给 kind=2 的扩展数与 tslf 的实际运行位置
        kind2Count: browserOnly.filter((extensionId) => kindOf(extensionId) === 2).length,
        tslfKind: kindOf('vscode.typescript-language-features'),
        eslintBrowser: eslintDescription ? (eslintDescription.browser ?? null) : null,
        eslintKind: kindOf('dbaeumer.vscode-eslint'),
      };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  })()`, 180000);
	if (act?.ok) {
		// info 注册是否突破卡点：宿主未完成握手时 workbench 的增量注册会持锁阻塞，
		// info 注册表只会剩内置扩展；握手成功后应出现全部已安装扩展
		check('扩展已注册进宿主（突破注册卡点）', act.total >= 10, JSON.stringify(act).slice(0, 700));
		// info 关键门禁：只声明 `main` 的扩展若未补齐 `browser`，宿主类型判定返回 null，
		// info 会被扩展服务静默丢弃（注册不报错也不登记），总数仍 >= 10 从而骗过上面那条断言。
		// info 故必须校验「本方登记集合」全部被宿主实际持有，差集非空即判失败
		if (act.intendedCount > 0) {
			check(
				'注册无静默丢弃（宿主持有包含本方全部登记）',
				act.missingCount === 0,
				`intended=${act.intendedCount} held=${act.total} missing=${act.missingCount} ${JSON.stringify(act.missing).slice(0, 500)}`
			);
		} else {
			check('注册无静默丢弃（宿主持有包含本方全部登记）', false, '未取到本方登记集合，无法比对');
		}
		// info P0 闭合门禁：桌面语义必须在扩展服务**构造之前**定型。官方 override 的选择器由服务构造时
		// info new 出来，而首次运行位置分配紧随生命周期就绪（服务初始化期间即可能到达）；若只依赖
		// info 「构造后替换实例字段」，首批扩展（内置扩展）的运行位置早已被追踪器缓存、判定不回算
		// info —— 其中只声明 main 的内置扩展会静默拿不到运行位置。此处断言引导流程写入的落点模式
		check(
			'宿主选择器语义在服务构造前定型（原型改写）',
			act.pickerMode === 'prototype',
			`pickerMode=${act.pickerMode}`
		);
		// info 宿主分派门禁①：清单推导类型与实际运行位置必须逐条一致。
		// info 选择器若装得晚于首次运行位置分配（内置系统扩展先被分配），会出现「选择器判 A、实际跑 B」的错分；
		// info 该项即防复发断言（实测错分 5 条时 mismatch=5）
		check(
			'宿主分派与实际运行位置一致（选择器无错分）',
			act.mismatchCount === 0,
			`mismatch=${act.mismatchCount} ${JSON.stringify(act.mismatch).slice(0, 400)}`
		);
		// info 宿主分派门禁②：只声明 main 的扩展（workspace / ui 类型）必须落本地进程宿主
		check(
			'只声明 main 的扩展进入本地进程宿主',
			act.mainOnlyCount > 0 && act.wrongMainOnlyCount === 0,
			`mainOnly=${act.mainOnlyCount} wrong=${act.wrongMainOnlyCount} eslintKind=${act.eslintKind} eslintBrowser=${act.eslintBrowser} ${JSON.stringify(act.wrongMainOnly).slice(0, 300)}`
		);
		// info 宿主分派门禁③：浏览器（Worker）宿主按官方 `extensions.webWorker: 'auto'` 口径按需存在——
		// info 有 browser 入口扩展时创建并承载它们（每个都落 kind=2）；没有时该宿主整个不存在
		// info （kind=2 归零且无 iframe），不再为「无入口点的声明式内置扩展」白建一个宿主及其 worker
		const browserHostOk =
			act.browserOnlyCount > 0
				? act.wrongBrowserOnlyCount === 0 && act.kind2Count > 0 && act.workerIframePresent === true
				: act.wrongBrowserOnlyCount === 0 && act.kind2Count === 0 && act.workerIframePresent === false;
		check(
			'浏览器扩展宿主按需存在（有 web 扩展则承载、无则不存在）',
			browserHostOk,
			`browserOnly=${act.browserOnlyCount} kind2=${act.kind2Count} wrong=${act.wrongBrowserOnlyCount} workerIframe=${act.workerIframePresent} ${JSON.stringify(act.wrongBrowserOnly).slice(0, 300)}`
		);
		// info 宿主分派门禁④：Node 进程宿主下清单不得再被伪造 browser 入口点（扩展类型判定不失真）
		check(
			'清单未被伪造 browser 入口点',
			act.eslintBrowser === null,
			`eslintBrowser=${act.eslintBrowser} eslintKind=${act.eslintKind}`
		);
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
