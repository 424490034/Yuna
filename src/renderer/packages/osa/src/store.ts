import { useSyncExternalStore } from 'react'
import { syncLang, t } from './i18n'
import type { App, Approval, Attachment, Bot, CatalogItem, Chat, ComputerState, IdeDelegation, Message, MessageMeta, OpenThread, Settings, Skill, Stream, Task, TaskInfo, TaskStep, Teach, TeachDraft, ThreadInfo, ThreadSummary, MacState, TeamPatrolState, TeamPatrolTaskLine } from './types'
import { notice } from './components/Dialog'
import { desktop } from './desktop'

type MessageTarget = { chat: number; messageId?: number; ready?: boolean }

// WebSocket 推来的事件：字段随 type 不同，收口成宽类型并全部可选，替代 any
type WsEvent = {
  type: string
  chat_id?: number
  id?: number
  need_id?: number | null
  message?: unknown
  thread?: ThreadInfo
  unread?: number
  meta?: MessageMeta
  task?: Task
  task_id?: number
  sid?: string
  delta?: string
  thinking?: string
  bot_id?: number
  status?: string
  computer?: ComputerState
  macs?: MacState[]
  teach?: Teach | null
  draft?: TeachDraft['draft']
  steps?: string[]
  error?: string
  page_id?: number
  data?: unknown
  step?: TaskStep
  append?: string
  at?: number
  ide_task?: IdeDelegation
  alerts?: unknown
  checkedAt?: number
  counts?: unknown
  tasks?: unknown
}

// 任务过程事件（task_step）：过程队列里先排着，加载回来后按顺序补上
type StepEvent = { task_id?: number; id?: number; step?: TaskStep; append?: string; at?: number }

// bootstrap / refreshLists 返回的首屏快照
type Bootstrap = {
  bots: Bot[]
  chats: Chat[]
  settings: Settings | null
  shapes: string[]
  colors: string[]
  threads?: ThreadInfo[]
  tasks: Task[]
  approvals: Approval[]
  apps?: App[]
  catalog?: CatalogItem[]
  categories?: [string, string][]
  oauth_callback?: string
  teach?: Teach | null
  auth?: boolean
  onboarding?: boolean
  build?: string
}

// /api/apps 返回的应用市场快照
type AppsPayload = {
  apps: App[]
  catalog: CatalogItem[]
  categories?: [string, string][]
  oauth_callback?: string
}

type State = {
  ready: boolean
  connected: boolean
  bots: Bot[]
  chats: Chat[]
  settings: Settings | null
  shapes: string[]
  colors: string[]
  active: number | null              // 当前打开的对话
  thread: OpenThread | null          // 右边打开着的讨论串（在当前对话里）
  threads: Record<number, ThreadInfo> // 知道的讨论串（id → 摘要）：unread 大于 0 的是有新回复、要提醒你去看的
  visible: boolean                   // 页面正被看着（没切到后台、窗口没藏起来）：这时打开着的讨论串才算看过
  messageTarget: MessageTarget | null  // 这次跳转要找的原消息，切换对话或讨论串就取消
  messages: Record<number, Message[]>
  hasMore: Record<number, boolean>
  streams: Record<number, Stream | undefined>
  tasks: Record<number, Task>
  ideTasks: Record<string, IdeDelegation>   // 活跃的 IDE 委派（线程号 → 委派）：服务端登记，完成/失败/超时都会推送终态
  teamPatrol: Record<number, TeamPatrolState>   // 各群调度员巡检的最新状态（群号 → 告警列表）：胶囊显示，不进对话流
  taskSteps: Record<number, TaskStep[]>   // 打开着的任务详情的过程，边做边更新
  openTask: number | null            // 右栏“任务”里打开的是哪个任务
  taskFocus: number | null           // 打开时要把光标放进输入框的任务（结果卡片上的“接着说”），放好就清掉
  approvals: Record<number, Approval>
  unread: Record<number, number>
  errors: Record<number, string | undefined>
  computers: Record<number, ComputerState>
  macs: MacState[] | null   // 你的 Mac（派任务的去处）；null 是还没取
  apps: App[]
  catalog: CatalogItem[]             // 应用市场
  categories: [string, string][]     // 应用市场的分类：[键, 名字]，按显示顺序
  oauthCallback: string              // 登录授权的回调地址：自己建 OAuth 客户端时要填到对方那里
  skills: Record<number, Skill[]>    // 每个 Bot 能用的技能（含共用的）
  view: 'chat' | 'library' | 'apps' | 'observe' | 'board'  // 主区显示对话、资料库、应用市场、观测页还是需求看板
  needOpen: number | null            // 打开着的卡片页（看板、对话、任务详情里点了卡都打开它，盖在当前页面上）
  backTo: { task: number; need: number; view: State['view'] } | null   // 从卡片页点进了这个任务（view：当时在哪个页面）：任务详情里给一个“回到卡片”
  libraryPage: number | string | null   // 资料库里打开的：数字是网页，字符串是文档
  teach: Teach | null                // 正在“演示一遍”的录制
  teachDraft: TeachDraft | null      // 录完生成的技能草稿，等你在技能面板里审核
  auth: boolean                      // 能退出登录：服务端开了登录（设置了 OSA_PASSWORD），且不是桌面 App 自带的服务
  onboarding: boolean                // 第一次打开：显示引导
  newBuild: boolean                  // 服务器上的网页界面换了新版，这个页面开着的还是旧的：提示刷新
  appUpdate: string | null           // 桌面 App 的新版本已经下载装好、等重启：版本号
}

let state: State = {
  ready: false, connected: false, bots: [], chats: [], settings: null, shapes: [], colors: [],
  active: null, thread: null, threads: {}, messageTarget: null, visible: document.visibilityState === 'visible', messages: {}, hasMore: {}, streams: {}, tasks: {}, ideTasks: {}, teamPatrol: {}, taskSteps: {}, openTask: null, taskFocus: null, approvals: {}, unread: {}, errors: {}, computers: {}, macs: null, apps: [], catalog: [], categories: [], oauthCallback: '', skills: {},
  view: 'chat', needOpen: null, backTo: null, libraryPage: null, teach: null, teachDraft: null, auth: false, onboarding: false, newBuild: false, appUpdate: null,
}
const subs = new Set<() => void>()
// info 订阅派发合流到微任务：ws 事件（尤其流式输出，每个增量一次 set）会在同一拍里连续改状态，
//      逐个同步通知订阅者时，React 会在「正在提交的那一轮」里再排一轮提交（嵌套更新），
//      连续嵌套到 50 层直接抛 Maximum update depth exceeded（SA 页实测：ws → set → useSyncExternalStore 链路）。
//      合流后一拍最多派发一次，且派发落在提交结束之后的任务里，不会再形成嵌套更新。
let notifyScheduled = false
const notify = () => {
  if (notifyScheduled) return
  notifyScheduled = true
  queueMicrotask(() => {
    notifyScheduled = false
    subs.forEach(f => f())
    if (desktop) syncBadge()
  })
}
const set = (patch: Partial<State> | ((s: State) => Partial<State>)) => {
  const p = typeof patch === 'function' ? patch(state) : patch
  // 一片都没变（空 patch / 同一个值）：不派发，省掉整棵树白跑一遍（handle 的 stream 分支会返回 {}）
  let changed = false
  for (const k of Object.keys(p) as (keyof State)[]) if (!Object.is(state[k], p[k])) { changed = true; break }
  if (!changed) return
  state = { ...state, ...p }
  notify()
}

// 桌面 App：菜单栏上显示有几个操作等你确认
let badge = -1
function syncBadge() {
  const n = Object.values(state.approvals).filter(a => a.status === 'pending').length
  if (n !== badge) { badge = n; desktop!.setBadge(n) }
}
export const getState = () => state
export const setSettings = (settings: Settings) => set({ settings })
// 所有 Bot 共用一台电脑：任何一个 Bot 的电脑状态变了，其他 Bot 的面板也跟着变
export const setComputer = (c: ComputerState) => set(s => ({
  computers: Object.fromEntries([...new Set([...Object.keys(s.computers).map(Number), c.bot_id])].map(k => [k, { ...c, bot_id: k }])),
}))

export const setMacs = (macs: MacState[]) => set({ macs })

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(cb => (subs.add(cb), () => subs.delete(cb)), () => sel(state))
}

// ---------- REST ----------
// 登录过期：回登录页，登录后回到现在的位置
export function toLogin() {
  location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search)
}

/** osa-server 请求基址：直连 nodeServer（127.0.0.1:<servePort>），/osa 前缀由其反代到 osa-server 动态端口。
 *  path 由调用方自带 /osa 前缀（全仓 56 处 api('/osa/...')），此处只补协议+主机+端口。
 *  页面在 Electron 里跑（dev 是 vite origin、生产是 file://），相对路径两者都到不了 nodeServer，
 *  故与 features/harness/apis/harnessHttp.ts 同口径：优先读 electron-store 的 LocalServePort，按环境兜底。 */
const osaServePort = (): number => {
  const stored = (window as unknown as { electron?: { store?: { get: (k: string) => unknown } } }).electron?.store?.get('LOCAL_SERVE_PORT')
  const n = typeof stored === 'number' ? stored : NaN
  if (!Number.isNaN(n) && n > 0) return n
  return (process.env.NODE_ENV ?? 'production').toLowerCase() === 'development' ? 13114 : 14520
}

/** osa-server 的页面地址：img/href/iframe 这些不走 api() 的直接 URL 也得带上 /osa 前缀（裸 /api/... 会打到 nodeServer 自己的 404 上）。
 *  从上游 web 版移植时页面和接口同域，路径写的是 /api/...；搬进 Electron 后必须经 nodeServer 的 /osa 反代，这里统一归一化。
 *  返回绝对地址：页面 origin（vite :3000 / file://）与 nodeServer 端口不一致，相对 /osa/... 会被
 *  vite 兜底成 HTML（下载/iframe 全坏），必须像 assetUrl 一样带上 OSA_BASE。 */
export const osaUrl = (path: string): string => {
  const p = path.startsWith('/osa/') ? path : '/osa' + path
  return OSA_BASE() + p
}
const OSA_BASE = () => `http://127.0.0.1:${osaServePort()}`
export { OSA_BASE }

/** 头像等 osa-server 静态资源地址：<img src> 用。服务端返回的是 /avatars/… 相对路径，
 *  页面自己跑在 vite/file origin 上，相对路径会解析到 vite/file 去（404 裂图）；
 *  必须经 nodeServer 的 /osa 反代访问（与 api() 同一规则），补 OSA_BASE + /osa 前缀。
 *  data URL 和完整 http(s) URL 原样返回。 */
export const assetUrl = (url: string): string => {
  if (!url || url.startsWith('data:') || /^[a-z]+:\/\//i.test(url)) return url
  return osaUrl(url)
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(path.startsWith('http://') || path.startsWith('https://') ? path : osaUrl(path), {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  if (r.status === 401 && !path.startsWith('/osa/api/shared/')) toLogin()
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || t('请求失败（{status}）', { status: r.status }))
  return data
}

export async function bootstrap() {
  const b = await api<Bootstrap>('/osa/api/bootstrap')
  if (syncLang(b.settings?.language)) return new Promise<void>(() => {})   // 语言和服务端的不一样：重新加载中
  const tasks: Record<number, Task> = {}
  b.tasks.forEach((t: Task) => (tasks[t.id] = t))
  const approvals: Record<number, Approval> = {}
  b.approvals.forEach((a: Approval) => (approvals[a.id] = { ...a, status: 'pending' }))
  const ideTasks = await loadIdeDelegations()
  // 从推送通知点进来时地址是 /?chat=12
  const params = new URLSearchParams(location.search)
  const fromUrl = Number(params.get('chat')), threadRoot = Number(params.get('thread'))   // 讨论串里的消息推送：?chat=12&thread=34
  if (fromUrl) history.replaceState(null, '', location.pathname)
  const saved = fromUrl || Number(window.localStorage.getItem('osa.active'))
  const active = b.chats.some((c: Chat) => c.id === saved) ? saved : b.bots[0]?.chat_id ?? null
  set({ bots: b.bots, chats: b.chats, unread: unreadOf(b.chats), settings: b.settings, shapes: b.shapes, colors: b.colors, threads: byId(b.threads),
        tasks, ideTasks, approvals, apps: b.apps || [], catalog: b.catalog || [], categories: b.categories || [], oauthCallback: b.oauth_callback || '', teach: b.teach || null, auth: !!b.auth, onboarding: !!b.onboarding, ready: true })
  sawBuild(b.build)
  watchAppUpdate()
  if (active) {
    const opened = openChat(active)
    if (active === fromUrl && threadRoot) opened.then(() => openThread(active, threadRoot))
  }
}

// 打开站内地址指向的对话：通知里的地址是 /?chat=12，讨论串里的消息是 /?chat=12&thread=34
export async function openFromUrl(url: string) {
  const q = new URL(url, location.origin).searchParams
  const chat = Number(q.get('chat')), root = Number(q.get('thread'))
  if (!chat || !state.chats.some(c => c.id === chat)) return
  await openChat(chat)
  if (root) openThread(chat, root)
}

// 有新回复的讨论串（bootstrap 里的 threads）按 id 放好
const byId = (list: ThreadInfo[] = []) => Object.fromEntries(list.map(x => [x.id, x]))
// 每个对话的未读数：服务端按“看到哪了”算好的（bootstrap 里的 chats），刷新、断线重连、手机 App 重新打开都还在
const unreadOf = (chats: Chat[]) => Object.fromEntries(chats.map(c => [c.id, c.unread || 0]))

export const setTeachDraft = (d: TeachDraft | null) => set({ teachDraft: d })

// ---------- 新版本 ----------
// 这个页面是哪一版界面：构建时写进 index.html 的 <meta name="osa-build">（见 vite.config.ts）。开发服务器里没有，不检查
const BUILD = document.querySelector<HTMLMetaElement>('meta[name="osa-build"]')?.content || ''
let buildCheckedAt = 0

// 服务端说现在是哪一版（bootstrap 和 /api/build 里的 build）。和这个页面的不一样：服务器升级过了，提示刷新
function sawBuild(build?: string) {
  buildCheckedAt = Date.now()
  if (BUILD && build && build !== BUILD && !state.newBuild) set({ newBuild: true })
}

// 后端重启过的部署，连接会断开重连，重连后的 bootstrap 就带着新的 build；只改网页的部署不重启、连接不断，
// 所以页面回到前台时（离上次看超过 5 分钟）和开着时每半小时再问一次
async function checkBuild() {
  if (!BUILD || state.newBuild || Date.now() - buildCheckedAt < 5 * 60_000) return
  buildCheckedAt = Date.now()
  try {
    const r = await fetch(osaUrl('/api/build'))
    if (r.ok) sawBuild((await r.json()).build)
  } catch { /* 连不上：重连后会再看 */ }
}
setInterval(() => { if (document.visibilityState === 'visible') checkBuild() }, 30 * 60_000)

// 刷新页面，换上服务器上的新版界面
export const reloadForUpdate = () => location.reload()

// 桌面 App 在后台下载装好了新版本：页面打开前就装好的问一下外壳，之后装好的外壳发 osa-app-update 事件（detail 是版本号）
let watchingApp = false
function watchAppUpdate() {
  const u = desktop?.update
  if (!u || watchingApp) return
  watchingApp = true
  u.pending().then(v => { if (v) set({ appUpdate: v }) }).catch(() => {})
  window.addEventListener('osa-app-update', e => set({ appUpdate: String((e as CustomEvent).detail || '') || null }))
}

// 拉一次活跃的 IDE 委派（osa-server 登记的；服务重启后为空，与 IDE 线程注册表同生命周期）
async function loadIdeDelegations(): Promise<Record<string, IdeDelegation>> {
  try {
    const r = await api<{ items: IdeDelegation[] }>('/osa/api/delegations')
    return Object.fromEntries((r.items || []).map(x => [x.thread, x]))
  } catch { return {} }
}

export async function refreshLists() {
  const b = await api<Bootstrap>('/osa/api/bootstrap')
  // info 本地刚 seeActive 过的对话，bootstrap 的快照可能还带着旧 unread（seen 还在路上），
  //      直接整表覆盖会让角标复活；本地已清零的以本地为准，其余用服务端的（断线补的未读不能丢）
  const unread = { ...unreadOf(b.chats), ...Object.fromEntries(Object.entries(state.unread).filter(([, n]) => n === 0)) }
  set({ bots: b.bots, chats: b.chats, unread, settings: b.settings, apps: b.apps || [] })
}

export async function refreshApps() {
  const r = await api<AppsPayload>('/osa/api/apps')
  set({ apps: r.apps, catalog: r.catalog, categories: r.categories || [], oauthCallback: r.oauth_callback || '' })
  return r
}

export async function loadSkills(botId: number) {
  const list = await api<Skill[]>(`/osa/api/bots/${botId}/skills`)
  set(s => ({ skills: { ...s.skills, [botId]: list } }))
  return list
}

// 置顶：放进侧栏上面那排；下面的列表照旧按最新消息排
export async function pinChat(chatId: number, pinned: boolean) {
  set(s => ({ chats: s.chats.map(c => c.id === chatId ? { ...c, pinned: pinned ? Date.now() / 1000 : 0 } : c) }))
  try { await api(`/osa/api/chats/${chatId}/pin`, { method: 'POST', body: { pinned } }) }
  catch (e) { notice((e as Error).message); refreshLists() }
}

export async function openChat(chatId: number, target: MessageTarget | null = null) {
  window.localStorage.setItem('osa.active', String(chatId))
  set(s => ({ active: chatId, view: 'chat', messageTarget: target,
    thread: s.active === chatId ? s.thread : null }))
  await loadChat(chatId, target)
  if (state.active === chatId) seeActive()
}

// 当前对话里的新消息看过了：先在本页去掉数字，再告诉服务端（其他页面、手机收到 chat_seen 也去掉）。
// 页面没被看着、主区不是对话时不算看过；只报到本页已经加载的最后一条，没显示出来的不算
function seeActive() {
  const id = state.active
  if (!id || !state.visible || state.view !== 'chat' || !state.unread[id]) return
  const list = state.messages[id]
  set(s => ({ unread: { ...s.unread, [id]: 0 } }))
  api(`/osa/api/chats/${id}/seen`, { method: 'POST', body: list?.length ? { id: list[list.length - 1].id } : {} }).catch(() => {})
}

// ---------- 讨论串 ----------
// 在右边打开某条消息下的讨论串。还没人回复过时先不建，第一次回复时再建（sendInThread）
export async function openThread(chatId: number, rootId: number, target: MessageTarget | null = null) {
  const root = state.messages[chatId]?.find(m => m.id === rootId) || null
  set({ messageTarget: target, thread: { chat: chatId, rootId, root, id: root?.thread?.id ?? null } })
  let r: { root: Message; id: number | null }
  try { r = await api<{ root: Message; id: number | null }>(`/osa/api/chats/${chatId}/threads/${rootId}`) } catch (e) {
    if (same(chatId, rootId)) { closeThread(); notice((e as Error).message) }
    return
  }
  if (!same(chatId, rootId)) return
  set(s => ({ thread: { ...s.thread!, root: r.root, id: r.id } }))
  if (r.id) await loadChat(r.id, target)
}

export const closeThread = () => set({ thread: null, messageTarget: null })

// 讨论串里的新回复看过了：先在本页去掉提醒，再告诉服务端（其他页面、手机收到 thread_seen 也去掉）。
// 只报到本页已经加载的最后一条，没显示出来的不算看过
export function markThreadSeen(id: number) {
  if (!state.threads[id]?.unread) return
  const list = state.messages[id]
  set(s => ({ threads: { ...s.threads, [id]: { ...s.threads[id], unread: 0 } } }))
  api(`/osa/api/threads/${id}/seen`, { method: 'POST', body: list?.length ? { id: list[list.length - 1].id } : {} }).catch(() => {})
}
const same = (chatId: number, rootId: number) => state.thread?.chat === chatId && state.thread.rootId === rootId

export async function sendInThread(text: string, attachments: Attachment[] = []) {
  const th = state.thread
  if (!th) return
  let id = th.id
  if (!id) {
    const r = await api<{ root: Message; id: number }>(`/osa/api/chats/${th.chat}/threads`, { method: 'POST', body: { root: th.rootId } })
    id = r.id
    set(s => ({ messages: { ...s.messages, [r.id]: s.messages[r.id] || [] },
                thread: same(th.chat, th.rootId) ? { ...s.thread!, id: r.id, root: r.root } : s.thread }))
  }
  send(id, text, attachments)
}

// 对话还没加载过就拉最近 60 条（不切换主区显示什么）
async function loadChat(chatId: number, target: MessageTarget | null = null) {
  if (!state.messages[chatId]) {
    const list = await api<Message[]>(`/osa/api/chats/${chatId}/messages?limit=60`)
    if (!state.messages[chatId]) {   // 另一个请求可能已经取回并翻过页
      set(s => ({ messages: { ...s.messages, [chatId]: list }, hasMore: { ...s.hasMore, [chatId]: list.length === 60 } }))
    }
  }
  if (target?.chat !== chatId || !target.messageId) return
  const id = target.messageId
  // 编号按写入顺序递增；翻过目标编号就可以停，即使原消息已经删了
  while (state.messageTarget === target && state.hasMore[chatId] && state.messages[chatId]?.[0]?.id > id) {
    await loadOlder(chatId, target)
  }
  if (state.messageTarget === target) {
    set({ messageTarget: state.messages[chatId]?.some(m => m.id === id) ? { ...target, ready: true } : null })
  }
}

export function clearMessageTarget(target: MessageTarget) {
  if (state.messageTarget === target) set({ messageTarget: null })
}

// ---------- 任务过程 ----------
// 加载过程的请求还没回来时，收到的过程事件先排着，回来以后按顺序补上，不丢也不重复
const stepQueue = new Map<number, StepEvent[]>()

function applyStep(list: TaskStep[], d: StepEvent): TaskStep[] {
  if (d.step) {
    const step = d.step
    const i = list.findIndex(x => x.id === step.id)
    if (i >= 0) return list.map((x, j) => (j === i ? step : x))
    return [...list, step].sort((a, b) => a.id - b.id)
  }
  if (d.append) {
    const append = d.append
    const at = d.at ?? 0
    return list.map(x => {
      // at：这段从第几个字开始。已经有的部分跳过；中间缺了一段就先不接，这一步写完时会整段补上
      if (x.id !== d.id || at > x.body.length) return x
      return { ...x, body: x.body + append.slice(x.body.length - at) }
    })
  }
  return list
}

// 拉任务详情和全部过程；之后过程靠事件更新。同一个任务同时只拉一次
export async function loadTask(id: number): Promise<TaskInfo | undefined> {
  if (stepQueue.has(id)) return
  stepQueue.set(id, [])
  try {
    const r = await api<{ steps: TaskStep[]; task?: TaskInfo }>(`/osa/api/tasks/${id}`)
    const queued = stepQueue.get(id) || []
    set(s => ({ taskSteps: { ...s.taskSteps, [id]: queued.reduce(applyStep, r.steps) } }))
    return r.task
  } finally { stepQueue.delete(id) }
}

// 只要任务详情（状态、结果、花费），过程不动
export const fetchTask = async (id: number): Promise<TaskInfo> => (await api<{ task: TaskInfo }>(`/osa/api/tasks/${id}`)).task

export function dropTask(id: number) {
  set(s => { const t = { ...s.taskSteps }; delete t[id]; return { taskSteps: t } })
}

// 在右栏打开某个任务的过程（任务卡片、结果、定时任务的运行记录里点“过程”）。
// focus：把光标放进任务详情底下的输入框（结果卡片上的“接着说”）
export function showTask(id: number | null, focus = false) {
  set({ openTask: id, taskFocus: focus ? id : null })
  if (id) window.dispatchEvent(new CustomEvent('osa-open-task'))
}
export const taskFocused = () => { if (state.taskFocus !== null) set({ taskFocus: null }) }

// 任务的状态怎么说。在等你的时候按等的是什么：确认、接手电脑、回答问题（旧版服务没有 waiting_kind，按确认算）
type Waits = { status: string; waiting_approval?: number | null; waiting_kind?: string | null }
export const taskWaiting = (tk?: Waits) => !!tk && tk.status === 'running' && !!(tk.waiting_kind || tk.waiting_approval)
export function waitLabel(tk?: Waits) {
  if (!taskWaiting(tk)) return ''
  return tk!.waiting_kind === 'question' ? t('等你回答') : tk!.waiting_kind === 'help' ? t('请你接手') : t('等你确认')
}
export function taskLabel(tk: Waits) {
  const status: Record<string, string> = { running: t('进行中'), done: t('已完成'), failed: t('失败'), cancelled: t('已取消'), interrupted: t('已中断') }
  return waitLabel(tk) || status[tk.status] || tk.status
}
// 已经结束的任务（做完、失败、取消、中断）；后三种能重试
export const taskEnded = (status: string) => ['done', 'failed', 'cancelled', 'interrupted'].includes(status)
export const canRetry = (status: string) => ['failed', 'cancelled', 'interrupted'].includes(status)

// 给任务发一句话：正在做的在下一步之前交给它，在等你回答的就是回答，做完的带着这句话接着做。
// 返回任务的最新状态，先盖到 store 里（之后靠 task 事件更新）
export async function tellTask(id: number, text: string): Promise<TaskInfo> {
  const r = await api<{ ok: boolean; task: TaskInfo }>(`/osa/api/tasks/${id}/message`, { method: 'POST', body: { text } })
  liveTask(r.task)
  return r.task
}

// 失败、取消、中断的任务从停下的地方接着做（没存过程的从头做）
export async function retryTask(id: number): Promise<TaskInfo> {
  const r = await api<{ ok: boolean; task: TaskInfo }>(`/osa/api/tasks/${id}/retry`, { method: 'POST' })
  liveTask(r.task)
  return r.task
}

// 接口返回的任务又跑起来了：放进实时状态，任务卡片和列表马上变成“进行中”，不用等事件
function liveTask(tk?: TaskInfo) {
  if (!tk?.id) return
  set(s => ({ tasks: { ...s.tasks, [tk.id]: { ...s.tasks[tk.id], ...tk } as Task } }))
}

export function openLibrary(pageId: number | string | null = null) {
  set({ view: 'library', libraryPage: pageId, messageTarget: null })
}

export function openObserve() {
  set({ view: 'observe', messageTarget: null })
}

export function openBoard() {
  set({ view: 'board', messageTarget: null })
}

// 打开一张卡的卡片页（不换页面，盖在上面）；null 是关掉
export function openNeed(id: number | null) {
  set({ needOpen: id })
}

// 从卡片页去看它的一个任务：记下从哪张卡来的，任务详情里能回去
export function setBackTo(b: State['backTo']) {
  set({ backTo: b })
}

export function openApps() {
  set({ view: 'apps', messageTarget: null })
  refreshApps()
}

export async function loadOlder(chatId: number, target?: MessageTarget) {
  const cur = state.messages[chatId] || []
  if (!cur.length || !state.hasMore[chatId]) return
  const list = await api<Message[]>(`/osa/api/chats/${chatId}/messages?before=${cur[0].id}&limit=60`)
  // 切走后再切回来，也不要把上一次定位取的页插进正在看的列表
  if (target && state.messageTarget !== target) return
  // 手动上翻和定位私信可能同时取同一页，只接在当时的第一页前面一次
  if (state.messages[chatId]?.[0]?.id !== cur[0].id) return
  set(s => ({ messages: { ...s.messages, [chatId]: [...list, ...s.messages[chatId]] },
              hasMore: { ...s.hasMore, [chatId]: list.length === 60 } }))
}

// ---------- WebSocket ----------
let ws: WebSocket | null = null
// 告诉服务端这个页面是不是正被看着：没有页面被看着时，服务端才发站外通知
const reportVisibility = () => {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'visibility', visible: document.visibilityState === 'visible' }))
}
document.addEventListener('visibilitychange', () => {
  set({ visible: document.visibilityState === 'visible' })
  reportVisibility()
  seeActive()   // 切回来了：藏着的那段时间当前对话里来的消息，现在算看过
  if (document.visibilityState === 'visible') checkBuild()
})

export function connect() {
  // info WS 直连 nodeServer（/osa/ws 经其 upgrade 透传到 osa-server）；与 api() 同基址
  ws = new WebSocket(`ws://127.0.0.1:${osaServePort()}/osa/ws`)
  ws.onopen = () => { set({ connected: true }); reportVisibility(); if (state.ready) resync() }
  ws.onclose = () => {
    set({ connected: false })
    // WebSocket 被拒时拿不到状态码：问一下接口，没登录的话 api() 会跳去登录页
    if (state.auth) api('/osa/api/me').catch(() => {})
    setTimeout(connect, 1500)
  }
  ws.onmessage = e => handle(JSON.parse(e.data))
}

async function resync() {
  // 断线重连后：刷新列表，丢掉已缓存的消息，重新加载当前对话
  await refreshLists()
  const b = await api<Bootstrap>('/osa/api/bootstrap')
  if (syncLang(b.settings?.language)) return new Promise<void>(() => {})   // 语言和服务端的不一样：重新加载中
  sawBuild(b.build)   // 服务器重启过（比如升级）：看看界面换没换
  const tasks: Record<number, Task> = {}
  b.tasks.forEach((t: Task) => (tasks[t.id] = t))
  const ideTasks = await loadIdeDelegations()
  // 重连会清掉刚翻到的历史页。还在看原卡片时，用新的定位请求随面板一起重载；尚未查到上级的讨论串则继续原来的跳转。
  const prev = state.messageTarget
  const target = prev?.messageId && (prev.chat === state.active || prev.chat === state.thread?.id) ? { ...prev, ready: false } : prev
  set({ messages: {}, messageTarget: target, streams: {}, tasks, ideTasks, teach: b.teach || null, threads: byId(b.threads) })
  if (state.active) loadChat(state.active, target).then(seeActive)
  if (state.thread) openThread(state.thread.chat, state.thread.rootId, target)
  Object.keys(state.taskSteps).forEach(id => loadTask(Number(id)))   // 断线期间漏掉的过程
}

// attachments：附件（图片的 media id、电脑里的路径），服务端在正文后面接上“[附件] 路径”
export function send(chatId: number, text: string, attachments: Attachment[] = []) {
  set(s => ({ errors: { ...s.errors, [chatId]: undefined } }))
  ws?.send(JSON.stringify({ type: 'send', chat_id: chatId, text, ...(attachments.length ? { attachments } : {}) }))
}

// edits：在卡片上改过的参数（只认卡片的 editable 里的）
// scope：同意时管多久（once / task / always，见 approvals.resolve）；prefix：终端命令“总是允许这个前缀”的前缀
export function approve(id: number, ok: boolean, note = '', always = false, edits?: Record<string, string>, scope?: string, prefix?: string) {
  // 任务问你的问题、说不准做没做成的那一步：记下你选了什么，卡片有了结果以后显示（服务端的事件里没有）
  if (state.approvals[id]?.kind === 'question' || state.approvals[id]?.doubt) set(s => ({ approvals: { ...s.approvals, [id]: { ...s.approvals[id], answer: ok || s.approvals[id].doubt ? note : '' } } }))
  ws?.send(JSON.stringify({ type: 'approve', id, ok, note, always, ...(edits ? { edits } : {}), ...(scope ? { scope } : {}), ...(prefix ? { prefix } : {}) }))
}

// 乐观更新一张审批卡（巡检胶囊待审批列表的允许 / 拒绝用）：先改本地让它立即从聚合消失，权威结果仍以服务端 approval 帧为准
export const optimisticApproval = (id: number, patch: Partial<Approval>) =>
  set(s => (s.approvals[id] ? { approvals: { ...s.approvals, [id]: { ...s.approvals[id], ...patch } } } : {}))

// 别的模块（需求看板）直接看收到的 WebSocket 事件；返回取消订阅的函数
const eventSubs = new Set<(d: WsEvent) => void>()
export function onEvent(f: (d: WsEvent) => void) { eventSubs.add(f); return () => { eventSubs.delete(f) } }

function handle(d: WsEvent) {
  eventSubs.forEach(f => f(d))
  const cid = d.chat_id as number
  switch (d.type) {
    case 'message': {
      const m = d.message as Message
      // 讨论串里的消息：更新原对话里那条消息下面的“N 条回复”；未读和通知都算在原对话上
      const th: (ThreadSummary & { parent: number; root: number }) | undefined = d.thread
      const home = th ? th.parent : cid
      const learned = !!th && same(th.parent, th.root) && !state.thread!.id   // 别的页面先回复了这个讨论串
      set(s => {
        const list = s.messages[cid]
        let messages = list ? { ...s.messages, [cid]: [...list, m] } : s.messages
        const up = th && messages[th.parent]
        if (th && up) messages = { ...messages, [th.parent]: up.map(x => x.id === th.root
          ? { ...x, thread: { id: th.id, count: th.count, last: th.last, bots: th.bots } } : x) }
        // 讨论串里的消息：上级对话的“有讨论串”和讨论串的新回复数（服务端算好的）；侧栏的数字也算在上级对话上
        const chats = th ? s.chats.map(c => c.id === th.parent && !c.threads ? { ...c, threads: 1 } : c)
          : s.chats.map(c => c.id === cid ? { ...c, updated: m.ts, preview: m.content.slice(0, 80) } : c)
            .sort((a, b) => b.updated - a.updated)   // 置顶的也按最新消息排，另外在上面那排
        const said = m.role !== 'user' && !!m.content
        const threads = th ? { ...s.threads, [th.id]: { ...s.threads[th.id], ...th, unread: th.unread ?? 0,
          ...(said ? { preview: m.content.slice(0, 200), preview_bot: m.bot_id } : {}) } } : s.threads
        // 私聊、群聊的未读数用服务端算好的，不在页面里自己加：页面关着、断线时来的消息也不会漏
        const unread = !th && typeof d.unread === 'number' ? { ...s.unread, [cid]: d.unread } : s.unread
        const streams = m.role === 'assistant' ? { ...s.streams, [cid]: undefined } : s.streams
        return { chats, threads, unread, streams, messages, ...(learned ? { thread: { ...s.thread!, id: cid } } : {}) }
      })
      if (learned) loadChat(cid)
      if (th && state.thread?.id === cid && state.visible) markThreadSeen(cid)   // 正开着这个讨论串
      if (!th && cid === state.active) seeActive()                               // 正开着这个对话
      // 桌面 App 里窗口藏起来时，当前对话的回复也要通知
      // 你发给任务的话（role 是 task，meta.kind 是 followup）是你自己说的，不通知
      if (m.role !== 'user' && m.meta?.kind !== 'followup' && (home !== state.active || (th && state.thread?.id !== cid) || desktop)) notifyOS(home, m, undefined, th && { id: cid, root: th.root })
      break
    }
    case 'message_meta':   // 一条消息的状态变了（正在生成的视频：好了、失败了）
      set(s => {
        const list = s.messages[cid]
        return list ? { messages: { ...s.messages, [cid]: list.map(x => x.id === d.id ? { ...x, meta: d.meta ?? {} } : x) } } : {}
      })
      break
    case 'thread_seen': {   // 别的页面或手机上看过了这个讨论串
      const th = d.thread as ThreadInfo
      set(s => ({ threads: { ...s.threads, [th.id]: { ...s.threads[th.id], ...th, parent: th.parent, root: th.root } } }))
      break
    }
    case 'chat_seen':   // 别的页面或手机上看过了这个对话
      set(s => ({ unread: { ...s.unread, [cid]: d.unread as number } }))
      break
    case 'stream_start':
      set(s => ({ streams: { ...s.streams, [cid]: { sid: d.sid as string, text: '', thinking: '', started: Date.now(), bot_id: d.bot_id as number } } }))
      break
    case 'stream':
      set(s => {
        const st = s.streams[cid]
        if (!st || st.sid !== d.sid) return {}
        return { streams: { ...s.streams, [cid]: { ...st, text: st.text + (d.delta || ''), thinking: st.thinking + (d.thinking || '') } } }
      })
      break
    case 'task': {
      const tk = d.task as Task
      set(s => ({ tasks: { ...s.tasks, [tk.id]: tk } }))
      break
    }
    case 'ide_task': {
      // info 活跃 IDE 委派：running 登记，终态推送一次后移除（看板只显示进行中的）
      const it = d.ide_task as IdeDelegation
      if (it.status === 'running') set(s => ({ ideTasks: { ...s.ideTasks, [it.thread]: it } }))
      else set(s => { const rest = { ...s.ideTasks }; delete rest[it.thread]; return { ideTasks: rest } })
      break
    }
    case 'team_patrol': {
      // info 调度员巡检结果帧：更新群聊巡检胶囊的告警列表与任务状态计数（不产生对话流消息）
      const alerts = Array.isArray(d.alerts) ? d.alerts.filter((x): x is string => typeof x === 'string') : []
      const rawCounts = (d as { counts?: unknown }).counts as { pending?: unknown; inProgress?: unknown; completed?: unknown } | undefined
      const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
      const counts = rawCounts ? { pending: num(rawCounts.pending), inProgress: num(rawCounts.inProgress), completed: num(rawCounts.completed) } : undefined
      const rawTasks = (d as { tasks?: unknown }).tasks
      const tasks = Array.isArray(rawTasks)
        ? rawTasks.filter((x): x is { id: string; status: string; owner?: string; title: string } =>
            Boolean(x) && typeof (x as { id?: unknown }).id === 'string' && typeof (x as { status?: unknown }).status === 'string' && typeof (x as { title?: unknown }).title === 'string')
            .map((x) => ({ id: x.id, status: x.status as TeamPatrolTaskLine['status'], owner: typeof x.owner === 'string' ? x.owner : undefined, title: x.title }))
        : undefined
      set(s => ({ teamPatrol: { ...s.teamPatrol, [cid]: { alerts, checkedAt: d.checkedAt ?? Date.now(), ...(counts ? { counts } : {}), ...(tasks ? { tasks } : {}) } } }))
      break
    }
    case 'task_step': {
      const tid = d.task_id as number
      const q = stepQueue.get(tid)
      if (q) q.push(d)
      else if (state.taskSteps[tid]) set(s => ({ taskSteps: { ...s.taskSteps, [tid]: applyStep(s.taskSteps[tid], d) } }))
      break
    }
    case 'approval': {
      const aid = d.id as number
      set(s => ({ approvals: { ...s.approvals, [aid]: { ...(s.approvals[aid] || {}), ...d } } }))
      if (d.status === 'pending' && (document.hidden || desktop)) notifyOS(cid, null, t('有一个操作需要你确认'))
      break
    }
    case 'error':
      set(s => ({ errors: { ...s.errors, [cid]: d.message as string }, streams: { ...s.streams, [cid]: undefined } }))
      break
    case 'computer':
      setComputer(d.computer as ComputerState)
      break
    case 'macs':
      setMacs(d.macs as MacState[])
      break
    case 'apps_changed':
      refreshApps()
      break
    case 'bots_changed':
      refreshLists()
      break
    case 'chats_changed':
      // 团队开关 / 共享工作区 / 审批策略等群聊字段变更：重新拉取，多窗口保持同步
      refreshLists()
      break
    case 'skills_changed':
      Object.keys(state.skills).forEach(id => loadSkills(Number(id)))
      break
    case 'routines_changed':
      window.dispatchEvent(new CustomEvent('osa-routines', { detail: d.bot_id }))
      break
    case 'memories_changed':
      window.dispatchEvent(new CustomEvent('osa-memories'))
      break
    case 'pages_changed':
      window.dispatchEvent(new CustomEvent('osa-pages'))
      break
    case 'page_data':   // 小应用的数据被 Bot 或别的窗口改了：转给打开着的小应用（applet.ts）
      window.dispatchEvent(new CustomEvent('osa-page-data', { detail: { page_id: d.page_id, data: d.data } }))
      break
    case 'channels_changed':
      window.dispatchEvent(new CustomEvent('osa-channels'))
      break
    case 'teach':   // 录制开始 / 结束；到时自动结束时会带上草稿
      set({ teach: d.teach || null, ...(d.draft ? { teachDraft: { bot_id: d.bot_id as number, draft: d.draft, steps: d.steps || [] } } : {}) })
      if (d.error) notice(d.error)
      break
  }
}

// th：消息在讨论串里（id 是讨论串，root 是被回复的那条消息），点通知时打开那个讨论串
function notifyOS(chatId: number, m: Message | null, text?: string, th?: { id: number; root: number }) {
  if (desktop) return notifyDesktop(chatId, m, text, th?.id)
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return
  const chat = state.chats.find(c => c.id === chatId)
  const n = new Notification(chat?.title || 'Super Agent', { body: text || m?.content.slice(0, 120) })
  n.onclick = async () => { window.focus(); await openChat(chatId); if (th) openThread(chatId, th.root) }
}

// 桌面 App 用系统通知：Bot 的回复、任务结果、等你确认的操作。
// 窗口在不在前台由外壳判断：正看着这个对话时不打扰（讨论串的新回复对话里有提醒条）。
// 讨论串里的回复用讨论串的 id 发：点通知时外壳把这个 id 发回来，页面打开那个讨论串
function notifyDesktop(chatId: number, m: Message | null, text?: string, threadId?: number) {
  if (m && m.role !== 'assistant' && m.meta?.kind !== 'result' && m.meta?.kind !== 'image') return
  const chat = state.chats.find(c => c.id === chatId)
  const title = (chat?.title || 'Super Agent') + (threadId ? ' · ' + t('讨论串') : '')
  desktop!.notify(title, text || (m?.content || '').replace(/[#*`>_~[\]]/g, '').slice(0, 120), threadId ?? chatId, chatId === state.active)
}

// 打开一个对话或讨论串：是对话就打开对话，是讨论串就打开它所在的对话和这个讨论串。
// 系统通知（桌面 App 发回的 id）和消息里的“去看”都用它，因为指向的可能是讨论串，讨论串不在侧栏的对话列表里
export async function openChatOrThread(id: number, messageId?: number) {
  const target: MessageTarget = { chat: id, messageId }
  try {
    if (state.chats.some(c => c.id === id)) {
      if (messageId && state.thread) closeThread()
      await openChat(id, target)
    } else {
      set({ messageTarget: target })
      const th = state.threads[id] || await api<ThreadInfo>(`/osa/api/threads/${id}`).catch(() => null)
      if (state.messageTarget !== target || !th || !state.chats.some(c => c.id === th.parent)) return
      await Promise.all([openChat(th.parent, target), openThread(th.parent, th.root, target)])
    }
  } catch (e) {
    if (state.messageTarget === target) notice((e as Error).message)
  } finally { clearMessageTarget(target) }
}

export const botById = (id: number | null | undefined) => state.bots.find(b => b.id === id)
export const botForChat = (s: State, chatId: number | null) => {
  const c = s.chats.find(x => x.id === chatId)
  return c && c.kind === 'direct' ? s.bots.find(b => b.id === c.bot_ids[0]) : undefined
}
export const chatById = (s: State, chatId: number | null) => s.chats.find(x => x.id === chatId)
export const membersOf = (s: State, chatId: number | null) => {
  const c = chatById(s, chatId)
  return c ? c.bot_ids.map(i => s.bots.find(b => b.id === i)).filter((b): b is Bot => !!b) : []
}
