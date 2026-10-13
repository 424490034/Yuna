/**
 * 常驻命令识别（启发式）：dev server / watch / serve 类命令不会自行结束，
 * 转后台后永远处于 running，会永久占住「等后台任务」标记与队列出队齐活判定。
 * 纯函数模块，无 Node/Electron 依赖，可直接单测。
 */

/** 常驻命令特征：命中任一即视为长驻服务（dev server / 静态服务 / 文件监听器） */
const PERSISTENT_PATTERNS: RegExp[] = [
  // 开发/静态服务器与监听器（排除 `vite build` 这类一次性构建）
  /\b(vite|webpack-dev-server|http-server|json-server|nodemon|live-server|serve|sirv)\b(?!\s+build\b)/i,
  // 框架的开发/启动子命令
  /\b(next|nuxt|astro|remix|ng|nest|expo|uvicorn|gunicorn)\s+(dev|start|serve)\b/i,
  // 包管理器脚本：dev / serve / watch / start（含 start:debug 等带冒号变体）
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|serve|watch|start)(:[a-z0-9_:.-]+)?\b/i,
  // 显式监听开关
  /(^|\s)--watch(\s|=|$)/i,
];

/** 一次性构建特征：命中即不算常驻（优先于常驻特征判定） */
const ONE_SHOT_PATTERNS: RegExp[] = [
  /\b(vite|next|nuxt|astro|webpack|rollup|esbuild|tsc)\s+(build|bundle)\b/i,
];

/**
 * 判断命令是否为常驻服务（启发式，存在误判可能）：
 * 命中一次性构建特征时返回 false；否则命中任一常驻特征即返回 true。
 */
export function isLikelyPersistentCommand(command: string): boolean {
	const text = command.trim();
	if (!text) {
		return false;
	}
	if (ONE_SHOT_PATTERNS.some((re) => re.test(text))) {
		return false;
	}
	return PERSISTENT_PATTERNS.some((re) => re.test(text));
}
