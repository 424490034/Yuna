import React from 'react'
import { Segmented } from 'antd'
import styled from 'styled-components'
import { FontSize } from '../../../../../styles/FontSize'

type FileProcessorFeature = 'image_to_text' | 'document_to_markdown'

interface FeatureFilterProps {
  value: FileProcessorFeature | 'all'
  onChange: (value: FileProcessorFeature | 'all') => void
}

/** 功能筛选标签页组件 */
export const FeatureFilter: React.FC<FeatureFilterProps> = ({
  value,
  onChange,
}) => {
  return (
    <StyledSegmented
      value={value}
      onChange={(val) => onChange(val as FileProcessorFeature | 'all')}
      options={[
        { label: '全部', value: 'all' },
        { label: '图片识别', value: 'image_to_text' as FileProcessorFeature },
        { label: '文档解析', value: 'document_to_markdown' as FileProcessorFeature },
      ]}
    />
  )
}

const StyledSegmented = styled(Segmented)`
  margin-bottom: 16px;
  font-size: ${FontSize.Medium};
`