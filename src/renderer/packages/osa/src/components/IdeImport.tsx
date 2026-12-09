// 从 IDE 导入模型：读 IDE 已配好的提供商和模型，挑一个接到 Super Agent。
// 读 IDE 设置快照走 nodeServer /api/ide/settings/rpc 直连（带 /osa 前缀会被反代到 osa-server 吃 501）。
// 两种接入方式：① 直连——密钥一起带过去存进 OSA 保险库；② 本地模型网关——快捷生成/复用 IDE 的
// 本地模型网关，SA 的 provider 指向 127.0.0.1:<网关端口>，模型调用全经网关代理，不复制任何全局密钥。
import { useEffect, useState, type ReactNode } from 'react'
import type { LocalModelGatewayView } from '../../../../../shared/ide/localModelGateway'
import { api, OSA_BASE, setSettings, useStore } from '../store'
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

/** 平台条目 id → 网关底层账户 id（ocp-<accountId> / oc-<key> 剥前缀；与宿主桥接 accountKeyOf 同规则） */
const gatewayAccountIdOf = (providerId: string): string => providerId.replace(/^oc[p]?-/, '')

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
  // 网关模式默认开启：模型调用走 IDE 的本地模型网关代理，SA 不落任何上游密钥
  const [useGateway, setUseGateway] = useState(true)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        // 直连 nodeServer（裸 /api）：/osa 前缀会被反代给 osa-server，那边没有这个路由
        const r = await fetch(OSA_BASE() + '/api/ide/settings/rpc', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'get' }),
        })
        const data = await r.json().catch(() => null)
        if (live) setSnap(data)
      } catch (e) {
        if (live) setSnap({ ok: false, error: (e as Error).message })
      }
    })()
    return () => { live = false }
  }, [])

  // 网关只能路由 openclaw 平台账户（account id）；IDE 本地手填的服务商不在平台账户里，
  // 网关模式下过滤掉，避免选了之后调用时报「Provider 未找到」
  const isGatewayCapable = (id: string): boolean => /^oc[p]?-/.test(id)
  const providers = (snap?.settings?.models?.providers || [])
    .filter(p => p.id && p.displayName)
    .filter(p => !useGateway || isGatewayCapable(p.id))
  const entries = snap?.settings?.models?.entries || []
  const models = toModels(entries.filter(m => m.providerId === provId))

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

  // 直连导入（原路径）：宿主启动时已把 IDE 的服务桥接进 config.yaml（同名同地址，密钥走环境变量），
  // 先按桥接规则找 OSA 里现成的；没有才新建（本地明文密钥一起带过去）
  const importDirect = async (p: IdeProvider): Promise<string> => {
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
    return name
  }

  // 网关导入：复用/快捷生成绑定该服务商的本地模型网关，SA provider 指向 127.0.0.1:<端口>/v1，
  // api_key 用网关自己的 key（不出本机）。模型名原样传给网关，网关按模型名路由到底层供应商。
  // 注意：网关按 openclaw 账户 id 解析 provider，平台条目 id 带 ocp- 前缀，必须剥掉。
  const importViaGateway = async (p: IdeProvider): Promise<string> => {
    const accountId = gatewayAccountIdOf(p.id)
    const list = await nodePost<{ gateways?: LocalModelGatewayView[] }>('/api/ai/local-model-gateway/list', {})
    // 复用规则：已启用且绑定含该服务商的最早网关（未运行就顺手拉起，start 幂等）
    let target = (list.gateways || [])
      .filter(g => g.enabled && (g.providers || []).some(pr => gatewayAccountIdOf(pr.providerId) === accountId))
      .sort((a, b) => a.createdAt - b.createdAt)[0]
    if (!target) {
      target = await nodePost<LocalModelGatewayView>('/api/ai/local-model-gateway/create', {
        name: 'SA·' + (p.displayName || p.id),
        mode: 'single',
        providers: [{
          providerId: accountId,
          providerLabel: p.displayName || p.id,
          priority: 1,
          models: entries.filter(m => m.providerId === p.id).map(m => ({
            modelId: m.requestName || m.id,
            modelLabel: m.displayName || m.requestName || m.id,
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

  // 导入：按开关走网关或直连，最后统一设四个角色
  const importIt = async () => {
    const p = providers.find(x => x.id === provId)
    if (!p || !model || busy) return
    setBusy(true)
    try {
      const name = useGateway ? await importViaGateway(p) : await importDirect(p)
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
  if (!snap.ok || !providers.length) return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <div className="check-box bad"><b>{snap.error || (useGateway && !snap.error ? t('IDE 里还没有可用于网关接入的模型') : t('IDE 里还没有配置模型'))}</b></div>
    <p className="muted small">{t('先在 IDE 的 设置 → 模型 里添加提供商和模型，再来这里一键导入。')}</p>
    <Foot onBack={onBack} />
  </>
  const prov = providers.find(x => x.id === provId)
  return <>
    <h2>{t('从 IDE 导入模型')}</h2>
    <p className="muted">{useGateway
      ? t('走 IDE 的本地模型网关代理调用，Super Agent 不保存任何上游密钥。')
      : t('挑一个 IDE 里配好的服务，连密钥一起接到 Super Agent，不用再填一遍。')}</p>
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
    <label className="check">
      <input type="checkbox" checked={useGateway} onChange={e => setUseGateway(e.target.checked)} />
      <span>{t('通过本地模型网关接入（不在本地保存 API Key）')}</span>
    </label>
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
