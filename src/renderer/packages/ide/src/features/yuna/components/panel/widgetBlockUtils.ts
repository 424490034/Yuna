/**
 * dynamic-ui 围栏渲染工具：围栏语言判定与沙箱 iframe srcDoc 组装。
 * 围栏契约见内置技能 dynamic-ui（SKILL.md）：```dynamic-ui 围栏 body 为完整 widget HTML，
 * 由宿主注入主题（data-widget-theme）、IDE 主题色板（--void-* 映射 inline 覆盖模型 token）、
 * CSP 与高度上报引导脚本后在沙箱内执行。
 */

/** dynamic-ui 围栏语言标识 */
export const DYNAMIC_UI_FENCE_LANGUAGE = 'dynamic-ui';

/** iframe 高度下限（px）：防止空内容塌陷 */
export const WIDGET_HEIGHT_MIN = 120;

/** iframe 高度上限（px）：防御异常脚本把高度撑爆聊天窗口 */
export const WIDGET_HEIGHT_MAX = 2400;

/** iframe 初始高度（px）：加载完成前占位 */
export const WIDGET_HEIGHT_INITIAL = 220;

/** 外部脚本 CDN 白名单：与 SKILL.md 输出契约一致，其余外部脚本源被 CSP 拦截 */
const WIDGET_SCRIPT_CDN_ALLOWLIST = [
	'https://cdnjs.cloudflare.com',
	'https://esm.sh',
	'https://cdn.jsdelivr.net',
	'https://unpkg.com',
];

/**
 * 判定 code 元素 className 是否为 dynamic-ui 围栏（```dynamic-ui）。
 * @param className code 元素的 className（可能为 undefined 或多语言组合）
 * @returns 命中 dynamic-ui 语言标识时为 true
 */
export function isDynamicUiFenceLanguage(className: unknown): boolean {
	return (
		typeof className === 'string' &&
		className.split(/\s+/).includes(`language-${DYNAMIC_UI_FENCE_LANGUAGE}`)
	);
}

/** iframe → 宿主的高度上报消息形状 */
export type WidgetResizeMessage = {
	/** 消息来源标识 */
	source: 'dynamic-ui-widget';
	/** 挂载实例 nonce（防跨组件消息串扰） */
	nonce: string;
	/** 消息类型 */
	type: 'resize';
	/** 上报高度（px） */
	height: number;
};

/** 宿主 → iframe 的主题下发消息形状 */
export type WidgetThemeMessage = {
	/** 消息来源标识 */
	source: 'dynamic-ui-host';
	/** 挂载实例 nonce（防跨组件消息串扰） */
	nonce: string;
	/** 消息类型 */
	type: 'theme';
	/** 目标主题 */
	theme: 'light' | 'dark';
	/** IDE 主题色板（可选；下发时 inline 覆盖模型 token 使 widget 契合 IDE 外观） */
	palette?: WidgetHostPalette;
};

/**
 * IDE 主题色板：从 documentElement 的 --void-* 设计令牌读取，
 * 键为模型侧 token 名（去 -- 前缀），值为解析后的颜色字符串。
 */
export type WidgetHostPalette = Record<string, string>;

/** IDE --void-* 令牌 → 模型侧 token 名映射（surface/text/border/brand 阶随主题表自动切换） */
const HOST_PALETTE_SOURCES: Array<{ host: string; token: string }> = [
	{ host: '--void-bg-1', token: 'surface' },
	{ host: '--void-bg-2', token: 'surface-muted' },
	{ host: '--void-fg-0', token: 'text' },
	{ host: '--void-fg-2', token: 'text-muted' },
	{ host: '--void-border', token: 'border' },
	{ host: '--void-accent', token: 'brand' },
	{ host: '--void-accent-soft', token: 'brand-soft' },
	{ host: '--void-accent', token: 'brand-text' },
	{ host: '--void-accent-contrast', token: 'brand-on' },
	{ host: '--void-accent', token: 'accent' },
	{ host: '--void-accent-soft', token: 'accent-soft' },
	{ host: '--void-accent', token: 'accent-text' },
];

/**
 * 读取 IDE 当前主题色板（--void-* 设计令牌 → 模型 token 键值对）。
 * @returns 色板；宿主变量缺失时对应键不出现，引导脚本按需跳过
 */
export function readHostPalette(): WidgetHostPalette {
	const palette: WidgetHostPalette = {};
	const styles = getComputedStyle(document.documentElement);
	for (const { host, token } of HOST_PALETTE_SOURCES) {
		const value = styles.getPropertyValue(host).trim();
		if (value) {
			palette[token] = value;
		}
	}
	return palette;
}

/** 判定消息是否为合法 dynamic-ui 高度上报 */
export function isWidgetResizeMessage(data: unknown, nonce: string): data is WidgetResizeMessage {
	if (typeof data !== 'object' || data === null) {
		return false;
	}
	const msg = data as Partial<WidgetResizeMessage>;
	return (
		msg.source === 'dynamic-ui-widget' &&
		msg.nonce === nonce &&
		msg.type === 'resize' &&
		typeof msg.height === 'number' &&
		Number.isFinite(msg.height)
	);
}

/** 高度夹取：限制在 [min, max] 区间 */
export function clampWidgetHeight(height: number): number {
	return Math.min(WIDGET_HEIGHT_MAX, Math.max(WIDGET_HEIGHT_MIN, Math.round(height)));
}

/**
 * iframe 内引导脚本：主题初始化 + IDE 色板 inline 覆盖 + 高度上报 + 主题切换监听。
 * 以字符串形式拼接进 srcDoc（沙箱内无外部依赖）。
 * @param nonce 挂载实例 nonce
 * @returns 引导脚本源码
 */
function buildBootstrapScript(nonce: string): string {
	return `<script>(function(){
'use strict';
var NONCE=${JSON.stringify(nonce)};
var root=document.documentElement;
function postHeight(){
  var b=document.body;
  if(!b){return;}
  var h=Math.ceil(b.getBoundingClientRect().height);
  if(!Number.isFinite(h)||h<=0){return;}
  try{
    window.parent.postMessage({source:'dynamic-ui-widget',nonce:NONCE,type:'resize',height:h},'*');
  }catch(e){}
}
function applyPalette(p){
  if(!p){return;}
  try{
    for(var k in p){
      if(Object.prototype.hasOwnProperty.call(p,k)&&typeof p[k]==='string'&&p[k]){
        root.style.setProperty('--'+k,p[k]);
      }
    }
  }catch(e){}
}
function applyTheme(theme,palette){root.setAttribute('data-widget-theme',theme==='dark'?'dark':'light');
if(palette){applyPalette(palette);}
try{root.dispatchEvent(new CustomEvent('dynamic-ui-theme-change',{detail:{theme:theme==='dark'?'dark':'light'}}));}catch(e){}
postHeight();}
applyTheme(window.__DYNAMIC_UI_THEME__||'light',window.__DYNAMIC_UI_PALETTE__||null);
try{
  var ro=new ResizeObserver(postHeight);
  ro.observe(document.body);
  var w=document.querySelector('[data-dynamic-ui-widget]');
  if(w){ro.observe(w);}
}catch(e){window.addEventListener('resize',postHeight);}
window.addEventListener('load',postHeight);
window.addEventListener('message',function(ev){
  var d=ev&&ev.data;
  if(!d||d.source!=='dynamic-ui-host'||d.nonce!==NONCE||d.type!=='theme'){return;}
  applyTheme(d.theme,d.palette||null);
});
})();</script>`;
}

/**
 * 组装沙箱 iframe 的 srcDoc：
 * CSP 优先声明（拦非白名单外部脚本）→ 宿主样式隔离基线 → widget HTML → 引导脚本。
 * @param args.html 围栏 body（模型输出的 widget HTML）
 * @param args.theme 初始主题
 * @param args.nonce 挂载实例 nonce
 * @param args.palette IDE 主题色板（可选；inline 覆盖模型 token 使 widget 契合 IDE 外观）
 * @returns 完整 srcDoc 文档字符串
 */
export function buildWidgetSrcDoc(args: {
	html: string;
	theme: 'light' | 'dark';
	nonce: string;
	palette?: WidgetHostPalette;
}): string {
	const { html, theme, nonce, palette } = args;
	// info CSP：脚本仅允许内联与白名单 CDN；base/form 封死防跳转
	const csp = [
		`script-src 'unsafe-inline' ${WIDGET_SCRIPT_CDN_ALLOWLIST.join(' ')}`,
		"style-src 'unsafe-inline'",
		'img-src data: blob: https:',
		'font-src data: https:',
		'connect-src https: data: blob:',
		'media-src data: blob: https:',
		'worker-src blob:',
		"base-uri 'none'",
		"form-action 'none'",
	].join('; ');
	// info 引导脚本经全局变量接收初始主题与 IDE 色板（先于 widget 脚本执行，防首帧闪错主题）
	const bootstrap = buildBootstrapScript(nonce).replace(
		'<script>',
		`<script>window.__DYNAMIC_UI_THEME__=${JSON.stringify(theme)};window.__DYNAMIC_UI_PALETTE__=${JSON.stringify(palette ?? null)};`
	);
	return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body{margin:0;padding:0;}body{font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;}</style></head><body>${html}${bootstrap}</body></html>`;
}

/**
 * 思考/分析通道防护：剥离 dynamic-ui 围栏（模型误将 widget 草稿写入思考流时，
 * 折叠区只渲染占位提示，避免大段 HTML 文本全量 markdown 重渲染导致卡顿）。
 * @param text 思考/分析原文
 * @returns 剥离围栏后的文本（已闭合与未闭合围栏均处理）
 */
export function stripDynamicUiFences(text: string): string {
	const PLACEHOLDER = '\n\n> [dynamic-ui] 可视化组件已在正文输出（思考草稿已省略）\n\n';
	let out = text.replace(/```dynamic-ui\r?\n[\s\S]*?```/g, PLACEHOLDER);
	// info 未闭合围栏（流式期间）：从起始标记截断到末尾
	out = out.replace(/```dynamic-ui\r?\n[\s\S]*$/g, PLACEHOLDER);
	return out;
}
