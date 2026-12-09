import { createElement, Fragment, type ReactNode } from 'react'
import en from './locales/en.json'

// 界面语言。中文原文就是翻译的键：t('保存') 在英文界面显示 locales/en.json 里“保存”对应的英文，没有翻译就显示中文。
// 语言存在服务端（服务端发的报错、卡片、推送也用它），这里在 localStorage 留一份，打开页面时不用等接口就知道用哪种。
// 改了界面文字记得同步改 en.json，`python3 server/scripts/check_i18n.py` 会列出缺的和多余的。
export type Lang = 'zh' | 'en'

const detect = (): Lang => (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
const saved = window.localStorage.getItem('osa.lang')
export const lang: Lang = saved === 'zh' || saved === 'en' ? saved : detect()
export const locale = lang === 'en' ? 'en-US' : 'zh-CN'   // 给 toLocaleString 和语音识别用
document.documentElement.lang = locale

const dict: Record<string, string | string[]> = lang === 'en' ? en : {}
type Vars = Record<string, string | number>

// 英文可以写成 ["{n} task", "{n} tasks"]：n 是 1 用第一个，否则用第二个
function pick(keys: string[], vars?: Record<string, unknown>): string | undefined {
  for (const k of keys) {
    const v = dict[k]
    if (v !== undefined) return Array.isArray(v) ? v[vars?.n === 1 ? 0 : 1] : v
  }
}

const fill = (s: string, vars?: Vars) => vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s

// info 中文界面把「Bot」统一显示成「小助手」（产品定名）：只动独立的英文单词 Bot/Bots，不碰用户起的名字（MyBot）和英文界面；
// 翻译查表键仍是含 Bot 的中文原文，en.json 不受影响。JS 的 \b 汉字不算词字符，带空格的「新 Bot」回溯时绕开可选组，
// 所以和 Rust 侧一样分四段：①中文前缀+尾中文 ②仅前缀 ③仅尾中文（顺带吃掉中英间空格）④独立词兜底。
const zhBotName = (s: string): string => {
  if (lang === 'en') return s
  let r = s.replace(/([\u4e00-\u9fff])[\s]*Bots?[\s]*([\u4e00-\u9fff])/g, '$1小助手$2')
  r = r.replace(/([\u4e00-\u9fff])[\s]*Bots?/g, '$1小助手')
  r = r.replace(/\bBots?[\s]*([\u4e00-\u9fff])/g, '小助手$1')
  return r.replace(/\bBots?\b/g, '小助手')
}

/** 翻译一句话。变量写成 {名字}：t('最多 {n} MB', { n: 5 }) */
export function t(zh: string, vars?: Vars): string {
  return zhBotName(fill(pick([zh], vars) ?? zh, vars))
}

/** 同一句中文在不同地方要翻成不同英文时，加个场景：en.json 里的键写成 “场景::中文” */
export function tc(ctx: string, zh: string, vars?: Vars): string {
  return zhBotName(fill(pick([ctx + '::' + zh, zh], vars) ?? zh, vars))
}

/** 句子里要嵌元素（链接、加粗）时用：tn('点 {b} 保存', { b: <b>…</b> }) */
export function tn(zh: string, vars: Record<string, ReactNode>): ReactNode {
  const s = zhBotName(pick([zh], vars) ?? zh)   // ReactNode 不能进 fill，占位符原文不含变量值，先换名再拆占位符
  const parts = s.split(/\{(\w+)\}/)
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 ? (p in vars ? vars[p] : `{${p}}`) : p)))
}

/** 服务端的语言和这里不一样（换了设备、在设置里改了）：记下来重新加载，所有文字一起换 */
export function syncLang(server: string | undefined) {
  if ((server === 'zh' || server === 'en') && server !== lang) {
    window.localStorage.setItem('osa.lang', server)
    location.reload()
    return true
  }
  return false
}
