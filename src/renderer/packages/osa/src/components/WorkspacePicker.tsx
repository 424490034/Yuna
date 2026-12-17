import { useCallback, useEffect, useState } from 'react'
import type { BotWorkspace } from '../types'
import { OSA_BASE } from '../store'
import { t } from '../i18n'
import { Icon } from '../icons'

// nodeServer 直连调用（裸 /api，POST 直连，不使用统一请求封装）：
// /osa 前缀会被反代给 osa-server，工作区 RPC 只在 nodeServer 上
const nodePost = async <T,>(path: string, body: unknown): Promise<T> => {
  const r = await fetch(OSA_BASE() + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok || !j || j.success !== true) throw new Error((j && j.error) || `HTTP ${r.status}`)
  return j.data as T
}

const base_name = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p

// 工作区选择器：候选 = IDE 最近工作区 + 其他 Bot 已绑定的既有工作区；通过原生文件夹选择器添加绝对路径，
// 每选择一次追加一个工作区，可连续多次选择。值是绑定列表（Bot 的 workspaces），增删都在本地做，保存时随表单一起提交
export default function WorkspacePicker({ value, onChange, extraCandidates = [] }: { value: BotWorkspace[]; onChange: (v: BotWorkspace[]) => void; extraCandidates?: { path: string; name: string }[] }) {
  const [cands, setCands] = useState<string[]>([])   // 候选路径（最近的文件夹）
  const [err, setErr] = useState('')
  const [picking, setPicking] = useState(false)   // 文件夹选择中（防重复触发）

  useEffect(() => {
    let live = true
    nodePost<{ paths?: string[]; recents?: { path: string; kind: string }[] }>('/api/ide/workspace/rpc', {
      action: 'workspace:listRecents', args: [],
    })
      .then(d => {
        if (!live) return
        const ps = (d.paths || []).concat((d.recents || []).filter(r => r.kind === 'folder').map(r => r.path))
        setCands([...new Set(ps)].slice(0, 30))
      })
      .catch(() => { if (live) setCands([]) })   // IDE 没连上：候选为空，文件夹选择器仍然可用
    return () => { live = false }
  }, [])

  const has = useCallback((p: string) => value.some(w => w.path.replace(/\\/g, '/').toLowerCase() === p.replace(/\\/g, '/').toLowerCase()), [value])
  // 候选去重键：IDE 最近工作区与既有工作区可能重叠，统一按归一化路径合并，既有工作区优先（带 Bot 维护过的名字）
  const samePath = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
  const extra = extraCandidates.filter((e, i) => extraCandidates.findIndex(x => samePath(x.path, e.path)) === i)
  const ideLeftover = cands.filter(p => !extra.some(e => samePath(e.path, p)))

  // 打开系统原生文件夹选择器，选中后追加到绑定列表（可连续多次选择）
  const pick = useCallback(async () => {
    if (picking) return
    setPicking(true)
    setErr('')
    try {
      const picked = await nodePost<{ ok?: boolean; canceled?: boolean; path?: string }>('/api/ide/workspace/rpc', {
        action: 'workspace:pickDirectory', args: [],
      })
      if (!picked.ok || !picked.path) return   // 用户取消选择
      if (has(picked.path)) { setErr(t('这个工作区已经在列表里了')); return }
      onChange([...value, { path: picked.path, name: base_name(picked.path) }])
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setPicking(false)
    }
  }, [has, onChange, picking, value])

  return (
    <div className="ws-picker">
      <div className="ws-picked">
        {value.length === 0 && <span className="muted small">{t('还没绑定工作区')}</span>}
        {value.map(w => (
          <span key={w.path} className="tag">
            {w.name || w.path}
            <button className="tag-x" title={t('移除')} onClick={() => onChange(value.filter(x => x.path !== w.path))}><Icon name="x" size={12} /></button>
          </span>
        ))}
      </div>
      <div className="env-row">
        <button className="btn" disabled={picking} onClick={pick}>
          <Icon name="folder" size={16} className="lead" />
          {t('选择文件夹')}
        </button>
      </div>
      {err && <div className="error-line">{err}</div>}
      {extra.length > 0 && (
        <div className="ws-cands">
          <div className="muted small ws-cand-group">{t('已有工作区')}</div>
          {extra.filter(e => !has(e.path)).map(e => (
            <button key={e.path} className="ws-cand" title={e.path} onClick={() => onChange([...value, { path: e.path, name: e.name || base_name(e.path) }])}>
              {e.name || base_name(e.path)}
              <span className="muted small ws-cand-path">{e.path}</span>
            </button>
          ))}
        </div>
      )}
      {ideLeftover.length > 0 && (
        <div className="ws-cands">
          <div className="muted small ws-cand-group">{t('最近使用')}</div>
          {ideLeftover.filter(p => !has(p)).map(p => (
            <button key={p} className="ws-cand" title={p} onClick={() => onChange([...value, { path: p, name: base_name(p) }])}>
              {base_name(p)}
              <span className="muted small ws-cand-path">{p}</span>
            </button>
          ))}
        </div>
      )}
      <p className="muted small">{t('绑定后，这个助手只在这些工作区里干活。IDE 里删除被绑定的工作区时会被拦下来。')}</p>
    </div>
  )
}
