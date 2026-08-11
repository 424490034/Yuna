/**
 * 执行审批对话框样式定义
 */
export const approvalStyles = {
  /** 遮罩层 */
  overlay: {
    position: 'fixed' as const,
    inset: 0,
    zIndex: 9999,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(0, 0, 0, 0.5)',
    backdropFilter: 'blur(4px)',
  },
  /** 对话框容器 */
  dialog: {
    margin: '16px',
    maxWidth: '560px',
    width: 'calc(var(--ocw-w) - 32px)',
    maxHeight: 'calc(var(--ocw-h) * 0.8)',
    borderRadius: '12px',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    background: 'hsl(var(--card))',
    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
    display: 'flex',
    flexDirection: 'column' as const,
    overflow: 'hidden',
  },
  /** 头部区域 */
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '20px 24px 0',
  },
  /** 头部标题 */
  title: {
    fontSize: '18px',
    fontWeight: 600,
    color: 'rgba(0, 0, 0, 0.88)',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  /** 队列指示器 */
  queueBadge: {
    fontSize: '12px',
    padding: '2px 8px',
    borderRadius: '9999px',
    background: 'var(--gradient-primary)',
    color: '#fff',
  },
  /** 倒计时文字 */
  countdownText: {
    fontSize: '13px',
    color: 'rgba(0, 0, 0, 0.45)',
  },
  /** 倒计时警告状态 */
  countdownWarning: {
    color: 'hsl(var(--warning))',
    fontWeight: 500,
  },
  /** 内容区域 */
  content: {
    padding: '16px 24px',
    flex: 1,
    overflowY: 'auto' as const,
  },
  /** 命令显示区 */
  commandBox: {
    borderRadius: '8px',
    background: 'hsl(var(--muted))',
    padding: '14px 16px',
    fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
    fontSize: '13px',
    lineHeight: 1.6,
    color: 'rgba(0, 0, 0, 0.88)',
    overflowX: 'auto' as const,
    whiteSpace: 'pre-wrap' as const,
    wordBreak: 'break-all' as const,
    border: '1px solid hsl(var(--border))',
  },
  /** 元信息网格 */
  metaGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
    gap: '10px',
    marginTop: '14px',
  },
  /** 元信息项 */
  metaItem: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '2px',
  },
  /** 元信息标签 */
  metaLabel: {
    fontSize: '11px',
    color: 'rgba(0, 0, 0, 0.45)',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.05em',
  },
  /** 元信息值 */
  metaValue: {
    fontSize: '13px',
    color: 'rgba(0, 0, 0, 0.88)',
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis' as const,
    whiteSpace: 'nowrap' as const,
  },
  /** 操作按钮区域 */
  actions: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '16px 24px 20px',
    gap: '12px',
  },
  /** 自动确认提示 */
  autoConfirmHint: {
    fontSize: '12px',
    color: 'rgba(0, 0, 0, 0.35)',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  /** 按钮组 */
  buttonGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
};
