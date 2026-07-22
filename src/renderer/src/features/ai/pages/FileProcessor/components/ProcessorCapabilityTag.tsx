import React from 'react'
import { Tag } from 'antd'
import styled from 'styled-components'
import { FontSize } from '../../../../../styles/FontSize'

/** 能力标签映射 */
const CAPABILITY_LABELS: Record<string, { label: string; color: string }> = {
  image_to_text: { label: '图片识别', color: 'blue' },
  document_to_markdown: { label: '文档解析', color: 'green' },
}

interface ProcessorCapabilityTagProps {
  feature: string
}

/** 处理器能力标签组件 */
export const ProcessorCapabilityTag: React.FC<ProcessorCapabilityTagProps> = ({
  feature,
}) => {
  const config = CAPABILITY_LABELS[feature] ?? {
    label: feature,
    color: 'default',
  }

  return (
    <StyledTag color={config.color}>{config.label}</StyledTag>
  )
}

const StyledTag = styled(Tag)`
  font-size: ${FontSize.Small};
  margin: 0;
  border-radius: 4px;
`