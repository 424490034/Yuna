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

/** 高度上报应用阈值（px）：差值小于该值不上屏，抑制流式/动效期间的微抖引发聊天滚动拉锯 */
export const WIDGET_HEIGHT_APPLY_THRESHOLD_PX = 4;

/** 高度上报合帧间隔（ms）：窗口内多次上报只应用最新值，避免逐条 setHeight 触发宿主滚动风暴 */
export const WIDGET_RESIZE_FLUSH_INTERVAL_MS = 120;

/** 高度上报静默收敛时间（ms）：停止上报后强制应用最后一次 1-3px 漂移，避免底部被裁 */
export const WIDGET_RESIZE_SETTLE_MS = 240;

/**
 * 内容高度测量态样式：临时解除 html/body 与 widget 根容器的视口高度约束。
 * widget 常用 min-height:100vh / height:100% 让人工布局占满 iframe，但 iframe 高度由内容决定，
 * 不解除就会把上报高度锁死在当前视口（初始 220px）导致正文被裁。
 * 仅用于同步测量，测完立即移除类名，不改变 widget 正常运行时的布局语义。
 */
const WIDGET_MEASURE_CSS = `html.__dui-measure,html.__dui-measure body{height:auto!important;min-height:0!important;max-height:none!important;}html.__dui-measure [data-dynamic-ui-widget],html.__dui-measure #widget-stream-root,html.__dui-measure body>*{height:auto!important;min-height:0!important;max-height:none!important;}`;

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

/** iframe → 宿主的追问消息形状（widget 内 sendPrompt 触发，宿主转发为直接发送） */
export type WidgetSendPromptMessage = {
	/** 消息来源标识 */
	source: 'dynamic-ui-widget';
	/** 挂载实例 nonce（防跨组件消息串扰） */
	nonce: string;
	/** 消息类型 */
	type: 'sendPrompt';
	/** 追问文本 */
	prompt: string;
};

/** 宿主 → iframe 的流式内容推送消息形状（仅流式渐进渲染沙箱消费） */
export type WidgetContentMessage = {
	/** 消息来源标识 */
	source: 'dynamic-ui-host';
	/** 挂载实例 nonce（防跨组件消息串扰） */
	nonce: string;
	/** 消息类型 */
	type: 'content';
	/** 累计围栏 body HTML（已剥离脚本） */
	html: string;
};

/** sendPrompt 追问文本上限（字符）：防御 widget 异常把超长文本灌进对话 */
export const WIDGET_PROMPT_MAX_CHARS = 2000;

/** 判定消息是否为合法 dynamic-ui 追问上报 */
export function isWidgetSendPromptMessage(data: unknown, nonce: string): data is WidgetSendPromptMessage {
	if (typeof data !== 'object' || data === null) {
		return false;
	}
	const msg = data as Partial<WidgetSendPromptMessage>;
	return (
		msg.source === 'dynamic-ui-widget' &&
		msg.nonce === nonce &&
		msg.type === 'sendPrompt' &&
		typeof msg.prompt === 'string' &&
		msg.prompt.trim().length > 0
	);
}

/** 判定消息是否为合法 dynamic-ui 流式内容推送 */
export function isWidgetContentMessage(data: unknown, nonce: string): data is WidgetContentMessage {
	if (typeof data !== 'object' || data === null) {
		return false;
	}
	const msg = data as Partial<WidgetContentMessage>;
	return (
		msg.source === 'dynamic-ui-host' &&
		msg.nonce === nonce &&
		msg.type === 'content' &&
		typeof msg.html === 'string'
	);
}

/**
 * 追问文本收敛：trim + 截断到上限（宿主侧防御，widget 侧 shim 不做限制）。
 * @param prompt widget 上报的追问原文
 * @returns 收敛后的追问文本
 */
export function clampWidgetPrompt(prompt: string): string {
	const trimmed = prompt.trim();
	return trimmed.length > WIDGET_PROMPT_MAX_CHARS ? trimmed.slice(0, WIDGET_PROMPT_MAX_CHARS) : trimmed;
}

/**
 * 剥离流式期间累计 body 中的脚本段：完整 <script>…</script> 移除，
 * 未闭合 <script> 起始截断到末尾（引导脚本统一注入，流式阶段不执行任何脚本）。
 * @param html 流式累计围栏 body
 * @returns 剥离脚本后的 HTML
 */
export function stripStreamingWidgetScripts(html: string): string {
	return html
		.replace(/<script[\s\S]*?<\/script\s*>/gi, '')
		.replace(/<script[\s\S]*$/gi, '');
}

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

/** 宿主 → iframe 的超限滚动恢复消息（内容高被上限夹取时放开 body 内部滚动） */
export type WidgetOverflowMessage = {
	/** 消息来源标识 */
	source: 'dynamic-ui-host';
	/** 挂载实例 nonce（防跨组件消息串扰） */
	nonce: string;
	/** 消息类型 */
	type: 'overflow';
};

/** 宿主 → iframe 的动效重播消息（iframe 首次进入视口时下发，getAnimations 从头重播） */
export type WidgetReplayMessage = {
	/** 消息来源标识 */
	source: 'dynamic-ui-host';
	/** 挂载实例 nonce（防跨组件消息串扰） */
	nonce: string;
	/** 消息类型 */
	type: 'replay';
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
// info 追问通道：widget 内调用 window.sendPrompt(text) 由宿主直接发送新用户消息
window.sendPrompt=function(prompt){
  try{
    window.parent.postMessage({source:'dynamic-ui-widget',nonce:NONCE,type:'sendPrompt',prompt:String(prompt)},'*');
  }catch(e){}
};
function postHeight(){
  var b=document.body;
  if(!b){return;}
  // info 只取 body 自身渲染高（rect+scrollHeight）：docEl.scrollHeight 在 overflow:hidden 下返回 max(内容,视口)，
  // iframe 被撑大后视口随之变大 → 高度只涨不缩（棘轮效应）→ 底部永久空白
	// info 内容高度测量：先按正常布局量；若 body 高度正好等于 iframe 视口，说明 widget 用了
	// 100vh/100% 的视口锁定布局，此时必须改用解除约束后的自然内容高度，否则高度永远等于初始视口。
	function measureContentHeight(){
	  var root=document.documentElement;
	  var natural=Math.max(b.getBoundingClientRect().height,b.scrollHeight);
	  var viewportBound=Math.abs(natural-window.innerHeight)<=2;
	  var measured=natural;
	  try{
	    root.classList.add('__dui-measure');
	    var bodyRect=b.getBoundingClientRect();
	    var loose=Math.max(bodyRect.height,b.scrollHeight);
	    // info 兜底：后代被内部 overflow:hidden 裁掉的绝对定位内容，用可见盒最大底边纳回高度
	    var nodes=b.querySelectorAll('*');
	    for(var i=0;i<nodes.length;i++){
	      var r=nodes[i].getBoundingClientRect();
	      if(r.width<=0&&r.height<=0){continue;}
	      var bottom=r.bottom-bodyRect.top;
	      if(bottom>loose){loose=bottom;}
	    }
	    measured=viewportBound?loose:Math.max(natural,loose);
	  }catch(e){
	    measured=natural;
	  }
	  try{root.classList.remove('__dui-measure');}catch(e){}
	  return measured;
	}
	var h=Math.ceil(measureContentHeight())+2;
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
// info 晚到内容：字体/本地异步渲染/异步脚本完成后再量一次；MutationObserver 150ms 合帧
try{
  if(document.fonts&&document.fonts.ready){document.fonts.ready.then(postHeight,function(){});}
}catch(e){}
window.addEventListener('pageshow',postHeight);
try{
  var measureQueued=false;
  var scheduleMeasure=function(){
    if(measureQueued){return;}
    measureQueued=true;
    setTimeout(function(){measureQueued=false;postHeight();},150);
  };
  var mo=new MutationObserver(scheduleMeasure);
  mo.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true});
}catch(e){}
window.addEventListener('message',function(ev){
  var d=ev&&ev.data;
  if(!d||d.source!=='dynamic-ui-host'||d.nonce!==NONCE){return;}
  if(d.type==='theme'){applyTheme(d.theme,d.palette||null);return;}
  // info 超限滚动恢复：宿主高度达上限夹取时通知 iframe 放开内部滚动（body 可滚，html 仍 hidden 防双滚动条）
  if(d.type==='overflow'){try{document.body.style.overflow='auto';}catch(e){}}
  // info 可见性重播：iframe 挂载瞬间常处于视口外，动画时钟冻结/突进致用户必然错过；
  // 宿主 IntersectionObserver 检测首次进入视口后下发 replay，getAnimations 强制从头重播
  if(d.type==='replay'){
    try{
      if(document.getAnimations){
        document.getAnimations().forEach(function(a){a.cancel();a.play();});
      }
    }catch(e){}
  }
});
})();</script>`;
}

/** 动效兜底基线 CSS：root 子元素错峰入场（dui-enter）+ 条形图填充生长（dui-grow）+ SVG 连接线描线（dui-draw）+ 节点弹入（dui-pop）+ SVG 形状淡入（dui-fade），系统偏好减弱动效时不启用 */
const WIDGET_MOTION_BASELINE_CSS = `/* motion-baseline-injected */
@media (prefers-reduced-motion: no-preference) {
  [data-dynamic-ui-widget] > * {
    animation: dui-enter 240ms ease both;
  }
  [data-dynamic-ui-widget] > *:nth-child(2) { animation-delay: 60ms; }
  [data-dynamic-ui-widget] > *:nth-child(3) { animation-delay: 120ms; }
  [data-dynamic-ui-widget] > *:nth-child(4) { animation-delay: 180ms; }
  [data-dynamic-ui-widget] > *:nth-child(n+5) { animation-delay: 240ms; }
  [data-dynamic-ui-widget] svg line,
  [data-dynamic-ui-widget] svg path[stroke],
  [data-dynamic-ui-widget] svg path[class*="edge"],
  [data-dynamic-ui-widget] svg path[class*="link"],
  [data-dynamic-ui-widget] svg path[class*="line"] {
    stroke-dasharray: 9 17;
    animation: dui-fade 320ms ease both, dui-flow 2.6s linear infinite;
  }
  [data-dynamic-ui-widget] svg g > * {
    animation: dui-pop 400ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
    animation-delay: 300ms;
  }
  [data-dynamic-ui-widget] svg g:nth-of-type(2) > * { animation-delay: 420ms; }
  [data-dynamic-ui-widget] svg g:nth-of-type(3) > * { animation-delay: 540ms; }
  [data-dynamic-ui-widget] svg g:nth-of-type(4) > * { animation-delay: 660ms; }
  [data-dynamic-ui-widget] svg g:nth-of-type(n+5) > * { animation-delay: 780ms; }
  [data-dynamic-ui-widget] svg rect,
  [data-dynamic-ui-widget] svg circle,
  [data-dynamic-ui-widget] svg ellipse,
  [data-dynamic-ui-widget] svg polygon {
    animation: dui-fade 320ms ease both;
  }
  [data-dynamic-ui-widget] [class*="fill"],
  [data-dynamic-ui-widget] [class*="bar"],
  [data-dynamic-ui-widget] [class*="track"] > *,
  [data-dynamic-ui-widget] progress {
    transform-origin: left center;
    animation: dui-grow 360ms cubic-bezier(0.22, 1, 0.36, 1) both;
    animation-delay: 180ms;
  }
  [data-dynamic-ui-widget] [class*="group"] > *,
  [data-dynamic-ui-widget] [class*="row"],
  [data-dynamic-ui-widget] [class*="item"],
  [data-dynamic-ui-widget] li {
    animation: dui-enter 240ms ease both;
  }
  [data-dynamic-ui-widget] [class*="row"]:nth-child(2),
  [data-dynamic-ui-widget] li:nth-child(2),
  [data-dynamic-ui-widget] [class*="item"]:nth-child(2) { animation-delay: 60ms; }
  [data-dynamic-ui-widget] [class*="row"]:nth-child(3),
  [data-dynamic-ui-widget] li:nth-child(3),
  [data-dynamic-ui-widget] [class*="item"]:nth-child(3) { animation-delay: 120ms; }
  [data-dynamic-ui-widget] [class*="row"]:nth-child(n+4),
  [data-dynamic-ui-widget] li:nth-child(n+4),
  [data-dynamic-ui-widget] [class*="item"]:nth-child(n+4) { animation-delay: 180ms; }
}
@keyframes dui-enter {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}
@keyframes dui-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes dui-grow {
  from { transform: scaleX(0); opacity: 0; }
  to { transform: scaleX(1); opacity: 1; }
}
@keyframes dui-draw {
  to { stroke-dashoffset: 0; }
}
@keyframes dui-flow {
  from { stroke-dashoffset: 104; }
  to { stroke-dashoffset: 0; }
}
@keyframes dui-pop {
  from { opacity: 0; transform: scale(0.85); }
  to { opacity: 1; transform: scale(1); }
}`;

/**
 * 动效基线兜底注入：模型 fallback 自写 widget HTML 绕过模板动效基线时，
 * 由宿主在渲染出口补齐 SKILL.md MANDATORY 动效契约（root 子元素错峰入场 + SVG 淡入）。
 * 已含基线标记的 HTML 原样返回，保证幂等。
 * @param html 围栏 body（模型输出的 widget HTML）
 * @returns 注入基线 CSS 后的 HTML
 */
export function ensureWidgetMotionBaseline(html: string): string {
	// info 已带基线标记：模板或模型自带动效基线，原样返回保证幂等
	if (html.includes('motion-baseline-injected')) {
		return html;
	}
	// info 已有 style 标签：基线插入到最后一个 </style> 前（级联后置生效），大小写不敏感定位
	const lowered = html.toLowerCase();
	const styleCloseIndex = lowered.lastIndexOf('</style>');
	if (styleCloseIndex !== -1) {
		return html.slice(0, styleCloseIndex) + WIDGET_MOTION_BASELINE_CSS + html.slice(styleCloseIndex);
	}
	// info 无 style 但有 head：基线以独立 style 块嵌入 </head> 前
	const headCloseIndex = lowered.lastIndexOf('</head>');
	if (headCloseIndex !== -1) {
		return `${html.slice(0, headCloseIndex)}<style>${WIDGET_MOTION_BASELINE_CSS}</style>${html.slice(headCloseIndex)}`;
	}
	// info 纯片段（无 style 无 head）：基线以独立 style 块前置到片段开头
	return `<style>${WIDGET_MOTION_BASELINE_CSS}</style>${html}`;
}

/**
 * 组装沙箱 iframe 的 srcDoc：
 * CSP 优先声明（拦非白名单外部脚本）→ 宿主样式隔离基线 → widget HTML（含动效基线兜底）→ 引导脚本。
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
	const { theme, nonce, palette } = args;
	// info 动效基线兜底：模型 fallback 自写 widget 绕过模板基线时由宿主补齐（已带标记时幂等透传）
	const html = ensureWidgetMotionBaseline(args.html);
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
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body{margin:0;padding:0;overflow:hidden;background:var(--surface,transparent);}body{display:flow-root;font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;}${WIDGET_MEASURE_CSS}</style></head><body>${html}${bootstrap}</body></html>`;
}

/**
 * 组装供系统浏览器外部查看的独立文档：
 * 内联初始主题与 IDE 色板、沿用同一 CSP、放开滚动以适配全屏浏览。
 * @param args.html 围栏 body（模型输出的 widget HTML）
 * @param args.theme 初始主题
 * @param args.palette IDE 主题色板（可选）
 * @returns 可写入 .html 文件的完整文档字符串
 */
export function buildWidgetExternalHtml(args: {
	html: string;
	theme: 'light' | 'dark';
	palette?: WidgetHostPalette;
}): string {
	const { theme, palette } = args;
	// info 动效基线兜底与沙箱内一致，保证外部查看动画表现相同
	const html = ensureWidgetMotionBaseline(args.html);
	// info 与沙箱同口径 CSP：仅允许内联脚本与白名单 CDN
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
	// info 色板以 :root 自定义属性内联，widget 的 var(--surface) 等 token 直接命中当前主题
	const paletteCss = palette
		? Object.entries(palette)
				.map(([key, value]) => `--${key}:${value};`)
				.join('')
		: '';
	return `<!DOCTYPE html><html lang="zh-CN" data-widget-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>Dynamic UI</title><style>:root{${paletteCss}}html,body{margin:0;padding:0;min-height:100%;background:var(--surface,transparent);font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;}body{display:flow-root;}</style></head><body>${html}</body></html>`;
}

/**
 * iframe 内流式引导脚本：主题/色板初始化 + content 消息驱动渐进渲染 + 高度上报。
 * 流式阶段不注入任何 widget 脚本（宿主侧已剥离），闭合后由完整 WidgetBlock 沙箱接管。
 * @param nonce 挂载实例 nonce
 * @returns 引导脚本源码
 */
function buildStreamingBootstrapScript(nonce: string): string {
	return `<script>(function(){
'use strict';
var NONCE=${JSON.stringify(nonce)};
var root=document.documentElement;
var container=document.getElementById('widget-stream-root');
function postHeight(){
  var b=document.body;
  if(!b){return;}
  // info 只取 body 自身渲染高（rect+scrollHeight）：docEl.scrollHeight 在 overflow:hidden 下返回 max(内容,视口)，
  // iframe 被撑大后视口随之变大 → 高度只涨不缩（棘轮效应）→ 底部永久空白
	// info 与完整沙箱同口径：解除视口高度约束后再量内容高，避免 100vh 布局锁死在初始视口
	function measureContentHeight(){
	  var root=document.documentElement;
	  var natural=Math.max(b.getBoundingClientRect().height,b.scrollHeight);
	  var viewportBound=Math.abs(natural-window.innerHeight)<=2;
	  var measured=natural;
	  try{
	    root.classList.add('__dui-measure');
	    var bodyRect=b.getBoundingClientRect();
	    var loose=Math.max(bodyRect.height,b.scrollHeight);
	    var nodes=b.querySelectorAll('*');
	    for(var i=0;i<nodes.length;i++){
	      var r=nodes[i].getBoundingClientRect();
	      if(r.width<=0&&r.height<=0){continue;}
	      var bottom=r.bottom-bodyRect.top;
	      if(bottom>loose){loose=bottom;}
	    }
	    measured=viewportBound?loose:Math.max(natural,loose);
	  }catch(e){
	    measured=natural;
	  }
	  try{root.classList.remove('__dui-measure');}catch(e){}
	  return measured;
	}
	var h=Math.ceil(measureContentHeight())+2;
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
applyThemeImmediate(window.__DYNAMIC_UI_THEME__||'light',window.__DYNAMIC_UI_PALETTE__||null);
function applyThemeImmediate(theme,palette){
  root.setAttribute('data-widget-theme',theme==='dark'?'dark':'light');
  if(palette){applyPalette(palette);}
}
try{
  var ro=new ResizeObserver(postHeight);
  ro.observe(document.body);
  if(container){ro.observe(container);}
}catch(e){window.addEventListener('resize',postHeight);}
window.addEventListener('load',postHeight);
// info content 推送：整容器替换（幂等），高度随 ResizeObserver 自动上报
window.addEventListener('message',function(ev){
  var d=ev&&ev.data;
  if(!d||d.source!=='dynamic-ui-host'||d.nonce!==NONCE||d.type!=='content'){return;}
  if(!container){container=document.getElementById('widget-stream-root');}
  if(!container){return;}
  container.innerHTML=String(d.html);
  postHeight();
});
})();</script>`;
}

/**
 * 组装流式渐进渲染沙箱 iframe 的 srcDoc：
 * CSP 与完整沙箱一致；body 仅一个根容器，内容经宿主 content 消息渐进注入。
 * @param args.theme 初始主题
 * @param args.nonce 挂载实例 nonce
 * @param args.palette IDE 主题色板（可选）
 * @returns 完整 srcDoc 文档字符串
 */
export function buildStreamingSrcDoc(args: {
	theme: 'light' | 'dark';
	nonce: string;
	palette?: WidgetHostPalette;
}): string {
	const { theme, nonce, palette } = args;
	// info CSP 与完整沙箱共用同一白名单口径（style-src inline 即可，无需 script 白名单外的能力）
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
	// info 引导脚本经全局变量接收初始主题与 IDE 色板
	const bootstrap = buildStreamingBootstrapScript(nonce).replace(
		'<script>',
		`<script>window.__DYNAMIC_UI_THEME__=${JSON.stringify(theme)};window.__DYNAMIC_UI_PALETTE__=${JSON.stringify(palette ?? null)};`
	);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body{margin:0;padding:0;overflow:hidden;background:var(--surface,transparent);}body{display:flow-root;font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;}${WIDGET_MEASURE_CSS}</style></head><body><div id="widget-stream-root"></div>${bootstrap}</body></html>`;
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
