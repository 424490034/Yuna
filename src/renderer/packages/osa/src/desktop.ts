// 桌面 App 外壳在页面加载前放进来的 window.osaDesktop。普通浏览器里没有，下面的东西都不起作用。
// 桌面版：新窗口、下载由外壳自己处理；点了系统通知，外壳发一个 osa-open-chat 事件（detail 是对话 id）。

export type Bridge = {
  notify(title: string, body: string, chatId?: number, active?: boolean): void   // active：是不是当前打开的对话，外壳看窗口在前台时就不弹
  setBadge(count: number): void   // 菜单栏、程序坞图标上显示的待确认数
  openExternal(url: string): void // 用系统浏览器打开
  speech?: boolean                // 外壳里能用语音识别时为 true；否则不显示麦克风
  setTheme?(theme: 'light' | 'dark' | null): void   // 窗口外壳（标题栏、状态栏）固定明亮或夜间，null 是跟随系统。旧版外壳没有
  update?: {
    pending(): Promise<string | null>
    restart(): void
  }
}

// 外壳注入到 window 上的能力：桌面 App 的 osaDesktop、Electron preload 的 electron
type OsaWindow = Window & {
  osaDesktop?: Bridge
  electron?: { openExternal?: (url: string) => void }
}

export const desktop: Bridge | undefined = typeof window !== 'undefined' ? (window as OsaWindow).osaDesktop : undefined

// Electron 外壳的桥：preload 暴露的 openExternal 用系统浏览器打开链接。
// 独立桌面外壳（osaDesktop）与 Electron 二者都没有时（纯网页），链接按浏览器默认行为走。
const electronBridge = (): { openExternal: (url: string) => void } | undefined => {
  const electron = typeof window !== 'undefined' ? (window as OsaWindow).electron : undefined
  return electron?.openExternal ? { openExternal: electron.openExternal } : undefined
}

// 点到别的网站的链接：用系统浏览器打开，不在 App 的窗口里跳走。
// 外壳分不清是页面跳转还是页面里的 iframe 在加载，所以由页面自己在点击时处理。
export function handleExternalLinks() {
  const bridge = desktop || electronBridge()
  if (!bridge) return
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0) return
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a) return
    const u = new URL(a.href, location.href)
    if (u.origin === location.origin) return
    if (!/^(https?|mailto):$/.test(u.protocol)) return
    e.preventDefault()
    bridge.openExternal(u.href)
  })
}
