import { useEffect, useRef, useState } from 'react'
import { api, setSettings, useStore } from '../store'
import { Icon } from '../icons'
import { lang, syncLang, t, tc, tn } from '../i18n'
import type { Routine, Rule, Settings as S } from '../types'
import Backup from './Backup'
import BotAvatar from './BotAvatar'
import { describe, STATUS, when } from './Routines'
import Channels from './Channels'
import ModelSettings from './ModelSettings'
import WebSettings from './WebSettings'
import { ComputerSettings } from './Computer'
import { ToastHost, useToast } from './settingsKit'
import { bubblePref, canSetTheme, setBubblePref, setThemePref, themePref, type BubblePref, type ThemePref } from '../theme'
import { ask } from './Dialog'
import { useBack } from '../swipe'

// 设置：左边按类分组的导航，右边是这一页
const GROUPS: { name: string; items: [string, string, string][] }[] = [
  { name: t('模型与费用'), items: [['models', t('模型'), 'sparkles'], ['web', t('搜索和读网页'), 'search'], ['limits', t('限制与预算'), 'gauge']] },
  { name: t('电脑'), items: [['computer', t('Bot 用的电脑'), 'monitor']] },
  { name: t('安全'), items: [['rules', t('确认规则'), 'shield'], ['vault', t('保险库'), 'key']] },
  { name: tc('nav', '连接'), items: [['channels', t('聊天软件'), 'message']] },
  { name: t('自动化'), items: [['triggers', t('定时任务'), 'clock'], ['events', t('事件'), 'zap']] },
  { name: t('数据'), items: [['backup', t('备份与迁移'), 'archive']] },
]
const TITLES = Object.fromEntries(GROUPS.flatMap(g => g.items.map(([k, v]) => [k, v])))
const DESC: Record<string, string> = {
  models: t('Bot 用哪些大模型。先添加模型服务，再给每项工作选一个模型。'),
  web: t('Bot 查资料、读网页、看大家在社交平台上怎么说时用。'),
  limits: t('防止任务跑太久、花太多。改完离开输入框就保存。'),
  computer: t('Bot 上网、跑命令、处理文件用的那台电脑。你的 Mac 不在这里：它们是派任务的去处，在 Bot 右栏的“电脑”里管。'),
  triggers: t('所有 Bot 的定时任务，在这里就能开关。'),
  events: t('所有 Bot 的事件：某件事发生时（收到 webhook、订阅源有新文章、网页变了……）Bot 处理一次。在这里就能开关。'),
}
const LIMIT_NAMES: Record<string, [string, string]> = {
  daily_token_budget: [t('每天最多用多少 token'), t('超过以后不再派新的任务，第二天恢复')],
  worker_max_steps: [t('每个任务最多走几步'), t('一步 = 一次模型调用。电脑操作一步一个动作，要多给一些')],
  task_timeout_s: [t('任务最长跑多久（秒）'), t('超时后 Watchdog 自动取消')],
  approval_timeout_s: [t('等确认最长多久（秒）'), t('0 = 一直等；超过时限按下面的「确认卡片超时动作」处理')],
}

export default function Settings({ onClose, initial }: { onClose: () => void; initial?: string }) {
  const [tab, setTab] = useState(() => initial || window.localStorage.getItem('osa.settings') || 'models')
  const auth = useStore(s => s.auth)
  useEffect(() => window.localStorage.setItem('osa.settings', tab), [tab])
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [onClose])
  const root = useRef<HTMLDivElement>(null)
  useBack(onClose, root)
  const title = TITLES[tab] ? tab : 'models'
  return (
    <div className="modal-bg" ref={root} onMouseDown={onClose}>
      <div className="modal set-modal" onMouseDown={e => e.stopPropagation()}>
        <ToastHost>
          <nav className="set-nav">
            <div className="set-nav-title">{t('设置')}</div>
            {GROUPS.map(g => (
              <div key={g.name} className="set-group">
                <div className="set-group-name">{g.name}</div>
                {g.items.map(([k, v, icon]) => (
                  <button key={k} className={'set-item' + (title === k ? ' on' : '')} onClick={() => setTab(k)}><Icon name={icon} />{v}</button>))}
              </div>))}
            <span className="grow" />
            <button className="set-item" onClick={() => window.dispatchEvent(new CustomEvent('osa-onboarding'))}><Icon name="sparkles" />{t('新手引导')}</button>
            <ThemeSwitch />
            <BubbleSwitch />
            <LangSwitch />
            {auth && <form method="post" action="/logout"><button className="set-item" type="submit"><Icon name="logout" />{t('退出登录')}</button></form>}
          </nav>
          <div className="set-main">
            <div className="set-head">
              <div><h2>{TITLES[title]}</h2>{DESC[title] && <p>{DESC[title]}</p>}</div>
              <button className="icon-btn" title={t('关闭（Esc）')} onClick={onClose}><Icon name="x" size={18} /></button>
            </div>
            <div className="set-body">
              {title === 'models' && <ModelSettings />}
              {title === 'web' && <WebSettings />}
              {title === 'limits' && <Limits />}
              {title === 'computer' && <ComputerSettings />}
              {title === 'rules' && <Rules />}
              {title === 'vault' && <Vault />}
              {title === 'triggers' && <Triggers key="schedule" category="schedule" onClose={onClose} />}
              {title === 'events' && <Triggers key="event" category="event" onClose={onClose} />}
              {title === 'channels' && <Channels />}
              {title === 'backup' && <Backup />}
            </div>
          </div>
        </ToastHost>
      </div>
    </div>
  )
}

// 切换界面语言：按钮上写另一种语言的名字。服务端的报错、卡片、推送也跟着换
function LangSwitch() {
  const toast = useToast()
  const other = lang === 'zh' ? 'en' : 'zh'
  const change = () => api<{ language?: string }>('/osa/api/settings', { method: 'PUT', body: { language: other } })
    .then(r => syncLang(r.language)).catch(e => toast(e.message, true))
  return <button className="set-item" title={t('界面语言')} onClick={change}><Icon name="globe" />{other === 'en' ? 'English' : '中文'}</button>   // i18n-ignore：语言自己的名字
}

// 明亮 / 夜间 / 跟随系统：记在这台设备上，别的设备不受影响
const THEMES: [ThemePref, string, string][] = [['system', 'monitor', t('跟随系统')], ['light', 'sun', t('明亮')], ['dark', 'moon', t('夜间')]]

function ThemeSwitch() {
  const [pref, setPref] = useState(themePref)
  if (!canSetTheme) return null
  return (
    <div className="set-item set-theme">
      <Icon name="sun-moon" />{t('外观')}<span className="grow" />
      <div className="seg" role="radiogroup" aria-label={t('外观')}>
        {THEMES.map(([v, icon, label]) => (
          <button key={v} className={pref === v ? 'on' : ''} role="radio" aria-checked={pref === v} title={label} aria-label={label}
            onClick={() => { setThemePref(v); setPref(v) }}><Icon name={icon} size={14} /></button>))}
      </div>
    </div>
  )
}

// 对话的排法：平铺 / 气泡（你在右、Bot 在左），也只记在这台设备上
const BUBBLES: [BubblePref, string][] = [['flat', t('平铺')], ['bubbles', t('气泡')]]

function BubbleSwitch() {
  const [pref, setPref] = useState(bubblePref)
  return (
    <div className="set-item set-theme">
      <Icon name="message" />{t('对话样式')}<span className="grow" />
      <div className="seg" role="radiogroup" aria-label={t('对话样式')}>
        {BUBBLES.map(([v, label]) => (
          <button key={v} className={pref === v ? 'on' : ''} role="radio" aria-checked={pref === v}
            onClick={() => { setBubblePref(v); setPref(v) }}>{label}</button>))}
      </div>
    </div>
  )
}

function Limits() {
  const s = useStore(x => x.settings) as S
  const toast = useToast()
  // info 输入框清空时暂存空串，失焦校验后再提交数字，故状态允许 number | string
  const [lim, setLim] = useState<Record<string, number | string>>(s.limits)
  const [heavy, setHeavy] = useState(s.heavy_workers)
  const demo = !!s.security?.demo   // 演示服务器：用量上限不让改
  const save = async (body: object) => {
    try { setSettings(await api<S>('/osa/api/settings', { method: 'PUT', body })); toast(t('已保存，马上生效')) }
    catch (e) { toast((e as Error).message, true) }
  }
  return (
    <div className="set-rows">
      {demo && <p className="muted small">{t('演示服务器上不能改用量上限')}</p>}
      {Object.entries(LIMIT_NAMES).map(([k, [name, hint]]) => (
        <label key={k} className="set-row">
          <span><b>{name}</b><span>{hint}</span></span>
          <input type="number" min={0} disabled={demo} value={lim[k] ?? ''} onChange={e => setLim({ ...lim, [k]: e.target.value === '' ? '' : Number(e.target.value) })}
            onBlur={() => { if (lim[k] !== '' && lim[k] !== s.limits[k]) save({ limits: { [k]: lim[k] } }) }} />
        </label>))}
      <label className="set-row">
        <span><b>{t('Heavy 模式同时跑几个任务')}</b><span>{t('同一个问题交给几个后台任务分头做，再汇总。越多越全面，也越贵（1–8）')}</span></span>
        <input type="number" min={1} max={8} disabled={demo} value={heavy} onChange={e => setHeavy(Number(e.target.value))}
          onBlur={() => { if (heavy && heavy !== s.heavy_workers) save({ heavy_workers: heavy }) }} />
      </label>
      <label className="set-row">
        <span><b>{t('确认卡片超时动作')}</b><span>{t('等你确认超时后是拒绝还是自动同意。默认拒绝：什么都不做也不会误执行')}</span></span>
        <select disabled={demo} value={s.approval_timeout_action || 'reject'}
          onChange={e => save({ limits: { approval_timeout_action: e.target.value } })}>
          <option value="reject">{t('超时拒绝')}</option>
          <option value="approve">{t('超时自动同意')}</option>
        </select>
      </label>
      {s.approval_timeout_action === 'approve' && (
        <label className="set-row">
          <span><b>{t('超时同意的作用范围')}</b><span>{t('这一次 / 这个任务内 / 以后都允许同类操作。选「以后都允许」前请想清楚')}</span></span>
          <select disabled={demo} value={s.approval_timeout_scope || 'once'}
            onChange={e => save({ limits: { approval_timeout_scope: e.target.value } })}>
            <option value="once">{t('只这一次')}</option>
            <option value="task">{t('这个任务里不再问')}</option>
            <option value="always">{t('以后同类操作都允许')}</option>
          </select>
        </label>
      )}
    </div>
  )
}

// 所有 Bot 的定时任务（或事件），按 Bot 分组，每个都能直接开关；点“管理”去那个 Bot 的右栏“定时”“事件”里改
function Triggers({ onClose, category }: { onClose: () => void; category: 'schedule' | 'event' }) {
  const [list, setList] = useState<Routine[] | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const bots = useStore(x => x.bots)
  const toast = useToast()
  const ev = category === 'event'
  const load = () => api<Routine[]>('/osa/api/routines').then(rs => setList(rs.filter(r => r.category === category))).catch((e: Error) => toast(e.message, true))
  useEffect(() => {
    load()
    window.addEventListener('osa-routines', load)
    return () => window.removeEventListener('osa-routines', load)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const toggle = async (r: Routine, on: boolean) => {
    setBusy(r.id)
    try {
      const n = await api<Routine>(`/osa/api/routines/${r.id}/${on ? 'resume' : 'pause'}`, { method: 'POST' })
      setList(l => l && l.map(x => x.id === n.id ? n : x))
      toast(on ? t('已开启「{name}」', { name: r.name }) : t('已暂停「{name}」', { name: r.name }))
    } catch (e) { toast((e as Error).message, true) }
    setBusy(null)
  }
  const manage = (botId: number) => { onClose(); window.dispatchEvent(new CustomEvent('osa-open-bot', { detail: { botId, tab: ev ? 'events' : 'routines' } })) }
  if (!list) return <div className="muted">{t('加载中…')}</div>
  const on = list.filter(r => r.enabled).length
  const groups = bots.map(b => ({ bot: b, items: list.filter(r => r.bot_id === b.id) })).filter(g => g.items.length)
  return (
    <div>
      <p className="muted small">{!list.length ? '' : ev ? t('{n} 个事件，{on} 个开着。关掉的事件来了也不处理。', { n: list.length, on })
        : t('{n} 个定时任务，{on} 个开着。关掉的不会再按时运行，打开后从下一个时间点继续。', { n: list.length, on })}</p>
      {groups.length ? groups.map(({ bot, items }) => (
        <div key={bot.id} className="rt-group">
          <div className="rt-group-head">
            <BotAvatar avatar={bot.avatar} size={22} /><b>{bot.name}</b>
            <span className="grow" />
            <button className="link-btn" onClick={() => manage(bot.id)}>{t('管理')}</button>
          </div>
          <div className="set-rows">
            {items.map(r => (
              <div key={r.id} className={'set-row rt-row' + (r.enabled ? '' : ' off')}>
                <span>
                  <b>{r.name}</b>
                  <span>{describe(r.trigger, r.describe)}
                    {!ev && r.enabled && r.next_run ? ' · ' + t('下次 {when}', { when: when(r.next_run) }) : ''}
                    {r.event?.error ? <> · <span className="run-failed">{t('出错：{error}', { error: r.event.error.slice(0, 60) })}</span></> : ''}
                    {r.running && ' · ' + t('运行中')}
                    {r.last_run && <> · <span className={'run-' + r.last_run.status}>{t('上次 {when} {status}', { when: when(r.last_run.ts), status: STATUS[r.last_run.status] || r.last_run.status })}</span></>}
                  </span>
                </span>
                <label className="switch" title={r.enabled ? t('暂停') : t('开启')}>
                  <input type="checkbox" checked={r.enabled} disabled={busy === r.id} onChange={e => toggle(r, e.target.checked)} /><span />
                </label>
              </div>
            ))}
          </div>
        </div>
      )) : <div className="muted small">{t('暂无')}</div>}
      <p className="muted small">{ev ? t('事件属于各个 Bot：在对话里说“这个网页有变化就告诉我”，或者在右栏 Bot 详情的“事件”里新建和管理。')
        : t('定时任务属于各个 Bot：在对话里说“每天 9 点帮我……”，或者在右栏 Bot 详情的“定时”里新建和管理。')}</p>
    </div>
  )
}

function Rules() {
  const [rules, setRules] = useState<Rule[]>([])
  const apps = useStore(x => x.apps)
  const [pattern, setPattern] = useState('')
  const [action, setAction] = useState<'allow' | 'ask'>('allow')
  const [err, setErr] = useState('')
  const load = () => api<Rule[]>('/osa/api/rules').then(setRules)
  useEffect(() => { load() }, [])
  const add = async () => {
    setErr('')
    try { await api('/osa/api/rules', { method: 'POST', body: { pattern, action } }); setPattern(''); load() } catch (e) { setErr((e as Error).message) }
  }
  const del = async (id: number) => { await api(`/osa/api/rules/${id}`, { method: 'DELETE' }); load() }
  const tools = apps.flatMap(a => a.tools.map(tool => `${a.name}__${tool}`))
  const group = (act: 'allow' | 'ask', title: string, hint: string) => (
    <div>
      <h4>{title}</h4>
      <p className="muted small">{hint}</p>
      {rules.filter(r => r.action === act).map(r => (
        <div className="kv" key={r.id}><span><code>{r.pattern}</code> <span className="muted small">{r.note}</span></span>
          <button className="ghost-btn" onClick={() => del(r.id)}>{t('删除')}</button></div>))}
      {!rules.some(r => r.action === act) && <div className="muted small">{t('无')}</div>}
    </div>
  )
  return (
    <div>
      <p className="muted">{tn('大多数操作直接执行；写操作默认先问你。规则按工具全名匹配，可以用 {star} 通配，例如 {example}。两类规则都命中时，“先问我”优先。', { star: <code>*</code>, example: <code>filesystem__*</code> })}</p>
      <p className="muted small">{tn('也可以按参数匹配：{form}，冒号后面和工具的第一个参数比（终端是命令），例如 {shell}、{path}。本机终端只认这种带命令前缀的规则，命令里带 ; | $( 重定向这类符号的照样每次问。', { form: <code>{t('工具:参数')}</code>, shell: <code>computer_shell:git *</code>, path: <code>filesystem__write_file:/data/workspace/*</code> })}</p>
      {group('ask', t('先问我'), t('命中的操作一定弹确认卡片'))}
      {group('allow', t('自动允许'), t('命中的操作直接执行。确认卡片上点“总是允许”会加到这里'))}
      <h4>{t('添加规则')}</h4>
      <datalist id="tool-names">{tools.map(name => <option key={name} value={name} />)}{apps.map(a => <option key={a.name} value={`${a.name}__*`} />)}</datalist>
      <div className="env-row">
        <input list="tool-names" value={pattern} onChange={e => setPattern(e.target.value)} placeholder="filesystem__write_file" />
        <select value={action} onChange={e => setAction(e.target.value as 'allow' | 'ask')}><option value="allow">{t('自动允许')}</option><option value="ask">{t('先问我')}</option></select>
        <button className="btn primary" disabled={!pattern.trim()} onClick={add}>{t('添加')}</button>
      </div>
      {err && <div className="error-line">{err}</div>}
    </div>
  )
}

function Vault() {
  const [items, setItems] = useState<{ name: string; created: number; ok: boolean }[]>([])
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [err, setErr] = useState('')
  const load = () => api<{ name: string; created: number; ok: boolean }[]>('/osa/api/vault').then(setItems)
  useEffect(() => { load() }, [])
  const add = async () => {
    setErr('')
    try { await api(`/osa/api/vault/${name}`, { method: 'PUT', body: { value } }); setName(''); setValue(''); load() } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div>
      <p className="muted">{tn('密钥加密保存在本地数据库，模型和聊天记录里只出现名字。应用的环境变量写 {ref} 来引用。主密钥取环境变量 {env}，没设置时自动生成在 {file}。', {
        ref: <code>{t('vault:名字')}</code>, env: <code>OSA_VAULT_KEY</code>, file: <code>data/vault.key</code> })}</p>
      {items.map(v => (
        <div className="kv" key={v.name}><span><code>{v.name}</code> {!v.ok && <span className="pill bad">{t('主密钥变了，解不开')}</span>}</span>
          <button className="ghost-btn" onClick={async () => { if (await ask(t('删除密钥 {name}？', { name: v.name }), { ok: t('删除'), danger: true })) { await api(`/osa/api/vault/${v.name}`, { method: 'DELETE' }); load() } }}>{t('删除')}</button></div>))}
      {!items.length && <div className="muted small">{t('还没有密钥')}</div>}
      <h4>{t('添加 / 覆盖')}</h4>
      <div className="env-row">
        <input value={name} onChange={e => setName(e.target.value)} placeholder={t('名字，例如 GITHUB_TOKEN')} />
        <input type="password" autoComplete="off" value={value} onChange={e => setValue(e.target.value)} placeholder={t('值')} />
        <button className="btn primary" disabled={!name || !value} onClick={add}>{t('保存')}</button>
      </div>
      {err && <div className="error-line">{err}</div>}
    </div>
  )
}
