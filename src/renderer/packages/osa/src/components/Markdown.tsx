import { memo, useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { t } from '../i18n'
import { AUDIO, VIDEO, canPreview, openImage } from './Media'
import { LinkEmbed, MAX_EMBEDS, isMedia, parseEmbed } from './Embeds'
import { PageEmbed } from './Applet'
import { OSA_BASE } from '../store'
import { linkTaskRefs } from '../utils/taskRef'
import { rememberTeamTaskFocus } from '../utils/teamTaskFocus'

// react-markdown 传进来的富文本 AST 节点：只声明这里用到的字段
type AstNode = {
  type: string
  value?: string
  url?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: AstNode[]
}

function CodeBlock({ node: _node, children, ...rest }: React.HTMLAttributes<HTMLPreElement> & { node?: AstNode }) {
  const copy = (e: React.MouseEvent) => {
    const pre = (e.currentTarget as HTMLElement).parentElement?.querySelector('code')
    navigator.clipboard?.writeText(pre?.textContent || '')
    ;(e.currentTarget as HTMLElement).textContent = t('已复制')
    setTimeout(() => ((e.target as HTMLElement).textContent = t('复制')), 1200)
  }
  return <div className="code-wrap"><button className="code-copy" onClick={copy}>{t('复制')}</button><pre {...rest}>{children}</pre></div>
}

// 模型常在表格单元格里写 <br> 换行。网页里的 HTML 一律不当真（防注入），只把单独的 <br> 换成真的换行
function brTags() {
  const walk = (node: AstNode) => {
    if (!node.children) return
    node.children = node.children.map(c => (c.type === 'html' && !!c.value && /^<br\s*\/?>$/i.test(c.value.trim()) ? { type: 'break' } : c))
    node.children.forEach(walk)
  }
  return (tree: AstNode) => walk(tree)
}

// 站内的资料库链接（/library/pages/12）在应用里打开；电脑里文件的链接，浏览器看不了的直接下载
// （App 里开新窗口去下载只会弹出空白窗口，见 Media.tsx）；其余链接开新标签页
const FILE_LINK = /^\/(api\/)?files\/download$/
// 任务编号的内部链接（#task-N）：界面里渲染成可点徽标，点击后打开团队任务板并定位
const TASK_REF_HREF = /^#(task-[1-9]\d{0,3})$/
function Link({ node: _node, href, ...p }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { node?: AstNode }) {
  const h = href || ''
  const taskRef = TASK_REF_HREF.exec(h)
  if (taskRef) {
    // 任务编号：先记下待定位编号，再通知打开任务板（任务板可能还没挂载）
    const taskId = taskRef[1]
    return (
      <button
        type="button"
        className="msg-task-ref"
        title={t('在团队任务板中查看 {task}', { task: taskId })}
        onClick={() => {
          rememberTeamTaskFocus(taskId)
          window.dispatchEvent(new CustomEvent('osa-open-team-board', { detail: { taskId } }))
        }}
      >
        {p.children}
      </button>
    )
  }
  const page = h.match(/^\/library\/pages\/(\d+)$/)
  const doc = h.match(/^(?:https?:\/\/[^/]+)?\/(?:osa\/)?p\/([\w-]+)$/)   // 文档（Open Agent Docs 的页面地址；可能带 /osa 反代前缀）
  // 站内文档：相对地址，或指向 nodeServer（OSA_BASE）的绝对地址；页面自身跑在 vite/file origin 上，不能用 location.origin 判断
  const inAppDoc = !!doc && (!/^https?:/.test(h) || (() => { try { return new URL(h).origin === new URL(OSA_BASE()).origin } catch { return false } })())
  if (page || inAppDoc) return <a {...p} href={href} onClick={e => {
    if (e.metaKey || e.ctrlKey) return
    e.preventDefault(); window.dispatchEvent(new CustomEvent('osa-open-page', { detail: page ? Number(page[1]) : doc![1] }))
  }} />
  const u = typeof href === 'string' ? (() => { try { return new URL(href, location.href) } catch { return null } })() : null
  if (u && u.origin === location.origin && FILE_LINK.test(u.pathname)) {
    const name = (u.searchParams.get('path') || '').split('/').pop() || ''
    if (!canPreview(name)) return <a {...p} href={href} download={name || true} />
  }
  return <a {...p} href={href} target="_blank" rel="noreferrer" />
}

const isPage = (href: string) => /^\/library\/pages\/\d+$/.test(href)   // 站内的页面：小应用原地显示，普通页面显示成卡片（Applet.tsx）
// 链接指向的文件路径：电脑里文件的链接看 ?path=（/api/files/download?path=a.mp4 也是视频）
const pathOf = (href: string) => {
  try { const u = new URL(href, location.href); return FILE_LINK.test(u.pathname) ? u.searchParams.get('path') || '' : u.pathname } catch { return href || '' }
}
// 电脑里文件的音视频点了播放才去取（翻到这条消息不会去开电脑）；别的网址先取个开头，显示时长和第一帧
const preload = (href: string) => { try { return FILE_LINK.test(new URL(href, location.href).pathname) ? 'none' : 'metadata' } catch { return 'metadata' } }

// 图片限宽限高，点开看大图；![](x.mp4) 这样写的视频直接播放
function Img({ node: _node, src, alt, ...p }: React.ImgHTMLAttributes<HTMLImageElement> & { node?: AstNode }) {
  if (typeof src === 'string' && VIDEO.test(pathOf(src))) return <video className="md-video" controls playsInline preload={preload(src)} src={src} />
  return <img {...p} src={src} alt={alt || ''} loading="lazy" onClick={() => src && openImage({ src, name: alt || undefined })} />
}

// 段落里只有一个链接（一个裸网址，或者一个 [文字](网址)）时返回它，句子里的链接不算
export function soleLink(node: AstNode | undefined): { href: string } | null {
  const kids = (node?.children || []).filter(c => !(c.type === 'text' && !(c.value ?? '').trim()))
  const a = kids.length === 1 && kids[0].type === 'element' && kids[0].tagName === 'a' ? kids[0] : null
  const href = a?.properties?.href
  return typeof href === 'string' ? { href } : null
}

// 要展开的链接（按顺序，前 MAX_EMBEDS 个，同一个只展开一次）标上 dataEmbed，显示成卡片或播放器：
// - 单独一段的链接：原地换掉
// - 句子里、列表里的视频和推文链接：在它所在的那一块（段落、列表、引用）后面加一段
// 代码块、表格里的不管
const SKIP = ['pre', 'table', 'code']
function markEmbeds() {
  return (tree: AstNode) => {
    const seen = new Set<string>()
    const take = (href: string) => (seen.size < MAX_EMBEDS && !seen.has(href) ? (seen.add(href), true) : false)
    const sole = (node: AstNode) => {
      for (const c of node.children || []) {
        if (c.type !== 'element' || SKIP.includes(c.tagName ?? '')) continue
        if (c.tagName !== 'p') { sole(c); continue }
        const one = soleLink(c)
        const path = one ? pathOf(one.href) : ''
        if (one && (isPage(one.href) || (!AUDIO.test(path) && !VIDEO.test(path) && parseEmbed(one.href))) && take(one.href))
          c.properties = { ...c.properties, dataEmbed: one.href }
      }
    }
    const inline = (node: AstNode, out: string[]) => {
      for (const c of node.children || []) {
        if (c.type !== 'element' || SKIP.includes(c.tagName ?? '') || c.properties?.dataEmbed) continue
        const href = c.tagName === 'a' ? c.properties?.href : null
        if (typeof href === 'string' && (isMedia(href) || isPage(href))) out.push(href)   // 站内页面写在句子里也展开（小应用要能直接用）
        else inline(c, out)
      }
      return out
    }
    const kids: AstNode[] = []
    for (const top of tree.children || []) {
      kids.push(top)
      if (top.type !== 'element' || SKIP.includes(top.tagName ?? '')) continue
      sole({ type: 'root', children: [top] })
      for (const href of inline({ type: 'root', children: [top] }, []))
        if (take(href)) kids.push({ type: 'element', tagName: 'p', properties: { dataEmbed: href }, children: [] })
    }
    tree.children = kids
  }
}

// 单独一段的音频、视频链接换成播放器，链接留在下面；标了 dataEmbed 的换成卡片或嵌入
function Para({ node, children, ...p }: React.HTMLAttributes<HTMLParagraphElement> & { node?: AstNode }) {
  if (node?.properties?.dataEmbed) {
    const href = node.properties.dataEmbed as string
    if (isPage(href)) return <PageEmbed href={href} fallback={<p {...p}>{children}</p>} />
    return <LinkEmbed href={href} fallback={<p {...p}>{children}</p>} />
  }
  const one = soleLink(node)
  const path = one ? pathOf(one.href) : ''
  if (one && AUDIO.test(path)) return <div className="md-media"><audio controls preload={preload(one.href)} src={one.href} /><div className="md-media-cap">{children}</div></div>
  if (one && VIDEO.test(path)) return <div className="md-media"><video className="md-video" controls playsInline preload={preload(one.href)} src={one.href} /><div className="md-media-cap">{children}</div></div>
  return <p {...p}>{children}</p>
}

// 把纯文本里的任务编号（task-N）转成内部链接；代码与已有链接里的编号不处理
function taskRefs() {
  return (tree: AstNode) => {
    linkTaskRefs(tree)
  }
}

// 表格比正文宽时横向滑动。还有没露出来的列，就把那一侧渐隐（styles.css 的 .md-table），不然看不出能滑
function Table({ node: _node, ...p }: React.TableHTMLAttributes<HTMLTableElement> & { node?: AstNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState('')
  const check = () => {
    const el = box.current
    if (!el) return
    const left = el.scrollLeft > 1, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setMore((left ? ' more-l' : '') + (right ? ' more-r' : ''))
  }
  useEffect(check)   // 流式输出时表格一行行变长，每次重画都看一眼
  useEffect(() => {  // 右栏、讨论串开关时正文变宽变窄
    if (!box.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(check)
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  return <div className={'md-table' + more} ref={box} onScroll={check}><table {...p} /></div>
}

// embeds：链接展开成卡片、播放器（对话里说完的消息才开；流式输出、资料库、任务过程里不开）
const Markdown = memo(function Markdown({ text, embeds }: { text: string; embeds?: boolean }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }], brTags, ...(embeds ? [taskRefs] : [])]} rehypePlugins={[[rehypeHighlight, { ignoreMissing: true }], ...(embeds ? [markEmbeds] : [])]}
        components={{ pre: CodeBlock, a: Link, img: Img, p: Para, table: Table }}>
        {text}
      </ReactMarkdown>
    </div>
  )
})
export default Markdown
