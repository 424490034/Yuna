// info 圆盘中心圆：展示文件名与状态，整圆即「打开」入口

import { ArrowRight } from '@icon-park/react'
import { IconPack } from '../../../../../../components/Icon'
import {
  HubButton,
  HubOpen,
  HubSubtitle,
  HubTitle,
  Spinner,
} from './styles'

// info 中心圆属性
export interface CenterHubProps {
  /** 直径 */
  size: number
  /** 标题（文件名或文件数量） */
  title: string
  /** 副标题（状态或数量说明） */
  subtitle: string
  /** 是否加载格式中 */
  loading?: boolean
  /** 正在转换的格式 id */
  converting?: string | null
  /** 打开原文件 */
  onOpen: () => void
}

// info 圆盘中心圆
export function CenterHub(props: CenterHubProps) {
  const { size, title, subtitle, loading, converting, onOpen } = props
  const busy = Boolean(converting)

  return (
    <HubButton
      type="button"
      $size={size}
      aria-label="打开原文件"
      onClick={onOpen}
      disabled={busy}
    >
      <HubTitle>{title}</HubTitle>
      <HubSubtitle>
        {loading || converting ? <Spinner /> : null}
        <span>{subtitle}</span>
      </HubSubtitle>
      {!busy ? (
        <HubOpen>
          <IconPack Comp={ArrowRight} size={11} color="var(--theme-accent)" />
          <span>打开</span>
        </HubOpen>
      ) : null}
    </HubButton>
  )
}
