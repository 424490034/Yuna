// 从 IDE 导入模型：读 IDE 已配好的提供商和模型，挑一个接到 Super Agent。
// 走 nodeServer /api/ide/settings/rpc（与 OSA 的 api() 同一个基址，注意 nodeServer 路由挂在 /api 前缀下）
// 读 IDE 的设置快照，选中后建 provider（密钥一起带过去，存进 OSA 的保险库）、设四个角色，回到引导选模型那一步。
import { useEffect, useState, type ReactNode } from 'react'
import { api, OSA_BASE, osaUrl, setSettings, useStore } from '../store'
import { t } from '../i18n'
import type { Settings as S } from '../types'
import { ProviderBadge } from './ModelSettings'
import { useToast } from './settingsKit'

// IDE 侧的数据形状（宽松）：providers[].apiKey 只在本地手动添加的提供商上有值
type IdeProvider = {
  id: string
  displayName: string
  paradigm: string
  apiKey?: string
  baseURL?: string
}
type IdeModelEntry = {
  id: string
  providerId: string
  displayName: string
  requestName: string
  supportsVision?: boolean
}
/** 展示用条目：OSA 侧的模型名用 requestName（真实 API 名），条目 id 只当 React key */
type IdeModel = { key: string; name: string; displayName: string; vision?: boolean }
const toModels = (list: IdeModelEntry[]): IdeModel[] =>
  list.map(m => ({ key: m.id, name: m.requestName || m.id, displayName: m.displayName || m.requestName || m.id, vision: m.supportsVision }))
type IdeSnapshot = {
  ok?: boolean
  settings?: { models?: { providers?: IdeProvider[]; entries?: IdeModelEntry[] } } | null
  error?: string
}

// 按 baseURL 猜 OSA 的服务商预设，认得出就不当“其他（custom）”加
const guessPreset = (url: string, s: S): string => {
  const host = url.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')
  const hit = s.presets.find(p => p.base_url && p.base_url.includes(host))
  return hit?.id || 'custom'
}

export default function IdeImport({ onBack, onDone }: { onBack: () => void; onDone: (providerName: string) => void }) {
  const s = useStore(x => x.settings) as S
  const toast = useToast()
  const [snap, setSnap] = useState<IdeSnapshot | null>(null)   // null 是还在读
  const [provId, setProvId] = useState('')
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const r = await fetch(OSA_BASE() + osaUrl('/api/ide/settings/rpc'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'get' }),
        })
        const data = await r.json().catch(() => null)
        if (live) setSnap(data)
      } catch (e: any) {
        if (live) setSnap({ ok: false, error: e.message })
      }
    })()
    return () => { live = false }
  }, [])

  const providers = (snap?.settings?.models?.providers || []).filter(p => p.id && p.displayName)
  const entries = snap?.settings?.models?.entries || []
  const models = toModels(entries.filter(m => m.providerId === provId))

  // 导入：宿主启动时已经把 IDE 的服务桥接进 config.yaml（同名同地址，密钥走环境变量），
  // 所以先按桥接规则找 OSA 里现成的：找到直接设角色（密钥已由宿主注入）；没有才新建（本地明文密钥一起带过去）
  const importIt = async () => {
    const p = providers.find(x => x.id === provId)
    if (!p || !model || busy) return
    setBusy(true)
    try {
      const norm = (u?: string) => (u || '').replace(/\/$/, '')
      const bridged = p.id.replace(/\W/g, '-')
      const found = s.providers.find(x => x.name === bridged)
        || s.providers.find(x => norm(x.base_url) && norm(x.base_url) === norm(p.baseURL))
      let name = found?.name
      if (!name) {
        const r = await api<{ name: string; settings: S }>('/osa/api/providers', {
          method: 'POST',
          body: {
            preset: guessPreset(p.baseURL || '', s),
            title: p.displayName,
            base_url: p.baseURL || '',
            api_key: p.apiKey || '',
          },
        })
        name = r.name
      }
      const v = { provider: name, model }
      setSettings(await api('/osa/api/settings', { method: 'PUT', body: { roles: { router: v, worker: v, reviewer: v, filter: v } } }))
      onDone(name)
    } catch (e: any) {
      toast(e.message, true)
      setBusy(false)
    }
  }

  if (!snap) return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <div className="check-box"><b>{t('正在读取 IDE 的模型配置…')}</b></div>
    <Foot onBack={onBack} />
  </>
  if (!snap.ok || !providers.length) return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <div className="check-box bad"><b>{snap.error || t('IDE 里还没有配置模型')}</b></div>
    <p className="muted small">{t('先在 IDE 的 设置 → 模型 里添加提供商和模型，再来这里一键导入。')}</p>
    <Foot onBack={onBack} />
  </>
  const prov = providers.find(x => x.id === provId)
  return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <p className="muted">{t('挑一个 IDE 里配好的服务，连密钥一起接到 Super Agent，不用再填一遍。')}</p>
    <div className="preset-cards">
      {providers.map(p => (
        <button key={p.id} className={'preset-card' + (p.id === provId ? ' on' : '')}
          onClick={() => { setProvId(p.id); setModel('') }}>
          <ProviderBadge url={p.baseURL} title={p.displayName} size={36} />
          <span><b>{p.displayName}</b><span>{entries.filter(m => m.providerId === p.id).length} {t('个模型')}</span></span>
        </button>))}
    </div>
    {prov && <>
      <h4>{t('选一个模型')}</h4>
      <div className="onb-examples">
        {models.map(m => (
          <button key={m.key} className={m.name === model ? 'on' : ''} onClick={() => setModel(m.name)}>
            <span><b>{m.displayName}</b>{m.name !== m.displayName && <code className="muted"> {m.name}</code>}</span>
            {m.vision && <span className="chip ok">{t('能看图')}</span>}
          </button>))}
      </div>
      {!models.length && <p className="muted small">{t('这个服务下面还没有模型，回 IDE 添加后再导入。')}</p>}
    </>}
    <Foot onBack={onBack}>
      {prov && <button className="btn primary" disabled={!model || busy} onClick={importIt}>
        {busy ? t('导入中…') : t('导入并使用')}
      </button>}
    </Foot>
  </>
}

function Foot({ children, onBack }: { children?: ReactNode; onBack: () => void }) {
  return <div className="onb-foot">
    <button className="btn" onClick={onBack}>{t('返回')}</button>
    <span className="grow" />
    {children}
  </div>
}
