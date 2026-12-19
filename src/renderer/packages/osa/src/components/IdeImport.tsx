// 从 IDE 导入模型：读 IDE 已配好的提供商和模型，挑一个接到 Super Agent。
// 数据源走 nodeServer /api/ide/osa-import/sources（上游同口径聚合）：账户 id/baseUrl 与
// 网关上游解析、直连运行时完全同口径，网关绑定 id 与模型地址必然可被上游解析；
// 明文 key 与运行时同口径读取（此前读 IDE 设置快照，其提供商 id 是 ocp-<平台账户id>
// 形态，与上游 openclaw 账户 id 不是一套体系，且不含明文 key，导致网关调用报
// Provider 未找到、直连导入的提供商缺 API Key）。
// 卡片化：第一张「本地模型网关」卡（走网关代理，SA 不落任何上游密钥），其后每个
// IDE 提供商各一张卡（直连——密钥一起带过去存进 OSA 保险库），不再用复选框切换。
import { useEffect, useState, type ReactNode } from 'react'
import type { LocalModelGatewayView } from '../../../../../shared/ide/localModelGateway'
import { api, OSA_BASE, setSettings, useStore } from '../store'
import { t } from '../i18n'
import type { Settings as S } from '../types'
import { ProviderBadge } from './ModelSettings'
import { useToast } from './settingsKit'

// /api/ide/osa-import/sources 返回的导入源形状（nodeServer osaImportSourcesRpc 聚合）
type ImportModel = { modelId: string; modelLabel: string; supportsVision: boolean }
type ImportProvider = {
  accountId: string
  label: string
  baseUrl: string
  apiProtocol: string
  apiKey: string
  isDefault: boolean
  models: ImportModel[]
}
type SourcesResp = { ok: boolean; providers?: ImportProvider[]; error?: string }

/** 卡片选择值：gateway = 本地模型网关卡；accountId:<id> = 某个 IDE 提供商卡（直连） */
type CardPick = 'gateway' | `accountId:${string}`

// 按 baseURL 猜 OSA 的服务商预设，认得出就不当“其他（custom）”加
const guessPreset = (url: string, s: S): string => {
  const host = url.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')
  const hit = s.presets.find(p => p.base_url && p.base_url.includes(host))
  return hit?.id || 'custom'
}

export default function IdeImport({ onBack, onDone }: { onBack: () => void; onDone: (providerName: string) => void }) {
  const s = useStore(x => x.settings) as S
  const toast = useToast()
  const [snap, setSnap] = useState<SourcesResp | null>(null)   // null 是还在读
  const [pick, setPick] = useState<CardPick | ''>('')
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        // 直连 nodeServer（裸 /api）：/osa 前缀会被反代给 osa-server，那边没有这个路由
        const r = await fetch(OSA_BASE() + '/api/ide/osa-import/sources', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        })
        const data = await r.json().catch(() => null)
        if (live) setSnap(data)
      } catch (e) {
        if (live) setSnap({ ok: false, error: (e as Error).message })
      }
    })()
    return () => { live = false }
  }, [])

  // 没有 baseURL 的账户（OAuth 型内置端点）OSA 直连填不了地址；网关路由同样需要账户
  // 可寻址（直连运行时按 baseUrl 调上游），一并过滤，避免导入后调用报「未配置 API 地址」
  const providers = (snap?.providers || []).filter(p => p.baseUrl)
  const isGateway = pick === 'gateway'
  const prov = providers.find(x => `accountId:${x.accountId}` === pick)
  const models = prov?.models || []

  // nodeServer 管理接口直连调用（/api 前缀裸 payload；信封 {success, data}）
  const nodePost = async <T,>(path: string, body: unknown): Promise<T> => {
    const r = await fetch(OSA_BASE() + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const j = await r.json().catch(() => null)
    if (!r.ok || !j || j.success !== true) {
      throw new Error((j && j.error) || `HTTP ${r.status}`)
    }
    return j.data as T
  }

  // 网关导入：复用/快捷生成绑定该账户的本地模型网关，SA provider 指向 127.0.0.1:<端口>/v1，
  // api_key 用网关自己的 key（不出本机）。模型名原样传给网关，网关按模型名路由到底层供应商。
  // 绑定的 providerId 用上游真实账户 id（与本 RPC 同口径），网关按地址路由时必然解析得到。
  // 账户选定：网关绑定了多个账户时用导入时选的模型名反查所属账户，选不了取第一个。
  const importViaGateway = async (): Promise<string> => {
    const list = await nodePost<{ gateways?: LocalModelGatewayView[] }>('/api/ai/local-model-gateway/list', {})
    const accounts = providers.map(p => p.accountId)
    // 复用规则：已启用且绑定含任一可导入账户的最早网关（未运行就顺手拉起，start 幂等）
    let target = (list.gateways || [])
      .filter(g => g.enabled && (g.providers || []).some(pr => accounts.includes(pr.providerId)))
      .sort((a, b) => a.createdAt - b.createdAt)[0]
    let bound: ImportProvider | undefined
    if (target) {
      // 复用已有网关：导入的模型必须在该网关绑定的模型集合里，否则按模型反查账户另建
      const allIds = (g: LocalModelGatewayView) => new Set((g.providers || []).flatMap(pr => pr.models.map(m => m.modelId)))
      const owner = (id: string) => providers.find(p => p.models.some(m => m.modelId === id))
      bound = model ? owner(model) : undefined
      if (bound && !allIds(target).has(model)) target = undefined as unknown as LocalModelGatewayView
    }
    if (!target) {
      bound = bound || providers.find(p => p.isDefault) || providers[0]
      target = await nodePost<LocalModelGatewayView>('/api/ai/local-model-gateway/create', {
        name: 'SA·' + (bound.label || bound.accountId),
        mode: 'single',
        providers: [{
          providerId: bound.accountId,
          providerLabel: bound.label || bound.accountId,
          priority: 1,
          models: bound.models.map(m => ({
            modelId: m.modelId,
            modelLabel: m.modelLabel,
          })),
        }],
        failover: { errorThreshold: 3, cooldownMs: 60000, disableProviderOnFailover: true },
        protocol: 'openai-chat',
        lanEnabled: false,
        visibleHosts: [],
      })
    }
    if (!target.status?.running) {
      const after = await nodePost<{ gateways?: LocalModelGatewayView[] }>('/api/ai/local-model-gateway/start', { id: target.id })
      target = (after.gateways || []).find(g => g.id === target!.id) || target
      if (!target.status?.running) throw new Error(t('本地模型网关启动失败'))
    }
    // SA 客户端直接 base_url + 'chat/completions'，base_url 必须带 /v1
    const baseUrl = `http://127.0.0.1:${target.port}/v1`
    const norm = (u?: string) => (u || '').replace(/\/$/, '')
    const found = s.providers.find(x => norm(x.base_url) === norm(baseUrl))
    let name = found?.name
    if (!name) {
      const r = await api<{ name: string; settings: S }>('/osa/api/providers', {
        method: 'POST',
        body: { preset: 'custom', title: t('本地模型网关'), base_url: baseUrl, api_key: target.apiKey },
      })
      name = r.name
    } else if (found!.key_source === 'vault') {
      // 复用已指向同一网关端口的 provider 时同步刷新 key：网关被删重建后端口可能复用，
      // 旧 key 校验不过（403），这里以最新网关 key 为准（仅 vault 来源可覆盖，env 来源不动）
      await api(`/osa/api/providers/${name}`, {
        method: 'PUT',
        body: { preset: 'custom', title: t('本地模型网关'), base_url: baseUrl, api_key: target.apiKey },
      })
    }
    // 写标记：宿主桥接据此在 osa-server 重启时继续投影网关（不读全局密钥）
    await fetch(OSA_BASE() + '/api/ide/settings/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'set',
        settings: { superAgentGateway: { gatewayId: target.id, gatewayName: target.name, providerName: name, model } },
      }),
    })
    return name
  }

  // 直连导入：账户的地址和密钥都来自上游同口径聚合（密钥与运行时同口径），直接建/复用 OSA provider
  const importDirect = async (p: ImportProvider): Promise<string> => {
    const norm = (u?: string) => (u || '').replace(/\/$/, '')
    const found = s.providers.find(x => x.name === p.accountId.replace(/\W/g, '-'))
      || s.providers.find(x => norm(x.base_url) && norm(x.base_url) === norm(p.baseUrl))
    let name = found?.name
    if (!name) {
      const r = await api<{ name: string; settings: S }>('/osa/api/providers', {
        method: 'POST',
        body: {
          preset: guessPreset(p.baseUrl || '', s),
          title: p.label,
          base_url: p.baseUrl || '',
          api_key: p.apiKey || '',
        },
      })
      name = r.name
    } else if (found!.key_source !== 'env' && p.apiKey && !found!.key_hint) {
      // 复用了地址相同的现有 provider 但它没有密钥：把聚合到的密钥补进保险库
      // （env 来源不动——环境变量优先级由 OSA 侧保证）
      await api(`/osa/api/providers/${name}`, {
        method: 'PUT',
        body: { preset: found!.preset, title: found!.title, base_url: found!.base_url, api_key: p.apiKey },
      })
    }
    return name
  }

  // 导入：按选中的卡片走网关或直连，最后统一设四个角色
  const importIt = async () => {
    if ((!isGateway && !prov) || !model || busy) return
    setBusy(true)
    try {
      const name = isGateway ? await importViaGateway() : await importDirect(prov!)
      const v = { provider: name, model }
      setSettings(await api<S>('/osa/api/settings', { method: 'PUT', body: { roles: { router: v, worker: v, reviewer: v, filter: v } } }))
      onDone(name)
    } catch (e) {
      toast((e as Error).message, true)
      setBusy(false)
    }
  }

  if (!snap) return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <div className="check-box"><b>{t('正在读取 IDE 的模型配置…')}</b></div>
    <Foot onBack={onBack} />
  </>
  if (!snap.ok) return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <div className="check-box bad"><b>{snap.error}</b></div>
    <Foot onBack={onBack} />
  </>
  // 没有任何提供商时可单独走网关卡吗？不行——网关也要绑定账户才有模型。整体空列表才报引导
  if (!providers.length) return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <div className="check-box bad"><b>{t('IDE 里还没有可导入的模型服务')}</b></div>
    <p className="muted small">{t('先在 IDE 的 设置 → 模型 里添加提供商和模型，再来这里一键导入。')}</p>
    <Foot onBack={onBack} />
  </>
  return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <p className="muted">{t('挑一张卡片：走本地模型网关不保存任何上游密钥，直连则把 IDE 里配好的服务连密钥一起接过来。')}</p>
    <div className="preset-cards">
      <button className={'preset-card' + (isGateway ? ' on' : '')}
        onClick={() => { setPick('gateway'); setModel('') }}>
        <ProviderBadge preset="custom" title={t('本地模型网关')} size={36} />
        <span><b>{t('本地模型网关')}</b><span>{t('推荐 · 不落上游密钥，调用经 IDE 网关代理')}</span></span>
      </button>
      {providers.map(p => (
        <button key={p.accountId} className={'preset-card' + (`accountId:${p.accountId}` === pick ? ' on' : '')}
          onClick={() => { setPick(`accountId:${p.accountId}`); setModel('') }}>
          <ProviderBadge url={p.baseUrl} title={p.label} size={36} />
          <span><b>{p.label}</b><span>{p.models.length} {t('个模型')} · {p.apiKey ? t('直连带密钥') : t('无密钥，仅网关')}</span></span>
        </button>))}
    </div>
    {pick && <>
      <h4>{t('选一个模型')}</h4>
      <div className="onb-examples">
        {(isGateway
          ? providers.flatMap(p => p.models).filter((m, i, all) => all.findIndex(x => x.modelId === m.modelId) === i)
          : models).map(m => (
          <button key={m.modelId} className={m.modelId === model ? 'on' : ''} onClick={() => setModel(m.modelId)}>
            <span><b>{m.modelLabel}</b>{m.modelId !== m.modelLabel && <code className="muted"> {m.modelId}</code>}</span>
            {m.supportsVision && <span className="chip ok">{t('能看图')}</span>}
          </button>))}
      </div>
    </>}
    <Foot onBack={onBack}>
      {pick && model && <button className="btn primary" disabled={busy} onClick={importIt}>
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
