// info [P4 待删除] 当前无引用：Edge 侧栏已切换 yuna 面板，元素摘要卡片保留至 P4 清理
import { useMemo, type JSX } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { CapturedElement } from '../types';

// info 元素摘要卡片属性
interface ElementSummaryCardProps {
  // info 捕获的元素数据
  element: CapturedElement;
}

// info 元素摘要卡片容器
const CardWrapper = styled.div`
  margin-top: 12px;
  padding: 12px;
  border-left: 3px solid ${Color.Success};
  border-radius: 8px;
  background-color: #1a1a2e;
  color: ${Color.EdgeWhiteAlpha82};
  animation: elementSummaryIn 300ms ease-out;

  @keyframes elementSummaryIn {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
`;

// info 元素摘要头部
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
`;

// info 元素标签名称
const TagName = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.EdgeWhiteAlpha90};
  font-weight: 600;
`;

// info 元素尺寸文本
const SizeText = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.EdgeWhiteAlpha55};
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
`;

// info 语义摘要列表
const SemanticList = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 10px;
  margin-bottom: 8px;
`;

// info 语义摘要项
const SemanticItem = styled.div`
  min-width: 0;
  color: ${Color.EdgeWhiteAlpha82};
  font-size: ${FontSize.XSmall};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 语义标签
const SemanticLabel = styled.span`
  color: ${Color.EdgeWhiteAlpha45};
`;

// info 动作标签列表
const ActionList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
`;

// info 动作标签
const ActionChip = styled.span`
  max-width: 140px;
  padding: 2px 6px;
  border-radius: 999px;
  background-color: rgba(82, 196, 26, 0.14);
  color: ${Color.Success};
  font-size: ${FontSize.XSmall};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 代码预览区
const CodePreview = styled.pre`
  max-height: 132px;
  margin: 0 0 8px;
  padding: 8px;
  overflow: auto;
  border-radius: 6px;
  background-color: #0d0d1a;
  color: ${Color.EdgeWhiteAlpha82};
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
`;

// info 样式摘要列表
const StyleList = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 10px;
  margin-bottom: 8px;
`;

// info 样式摘要项
const StyleItem = styled.div`
  min-width: 0;
  color: ${Color.EdgeWhiteAlpha55};
  font-size: ${FontSize.XSmall};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
`;

// info 选择器路径
const SelectorText = styled.div`
  color: ${Color.EdgeWhiteAlpha45};
  font-size: ${FontSize.XSmall};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
`;

// info 元素摘要卡片
export function ElementSummaryCard(props: ElementSummaryCardProps): JSX.Element {
  const { element } = props;

  // info 样式摘要白名单
  const styleEntries = useMemo(() => {
    return Object.entries(element.computedStyles)
      .filter(([, value]) => Boolean(value))
      .slice(0, 5);
  }, [element.computedStyles]);

  // info 语义摘要条目
  const semanticEntries = useMemo(() => {
    const semantic = element.semantic;
    if (!semantic) {
      return [];
    }

    return [
      ['角色', semantic.role],
      ['名称', semantic.accessibleName],
      ['意图', element.elementIntent ? `${element.elementIntent.label}（${Math.round(element.elementIntent.confidence * 100)}%）` : ''],
      ['标签', semantic.attributes.labelText],
      ['占位', semantic.attributes.placeholder],
      ['状态', [
        semantic.states.interactive ? '可交互' : '',
        semantic.states.disabled ? '禁用' : '',
        semantic.states.checked ? '选中' : '',
        semantic.states.selected ? '已选择' : '',
        semantic.states.required ? '必填' : '',
        semantic.states.invalid ? '无效' : '',
      ].filter(Boolean).join(' / ')],
    ].filter(([, value]) => Boolean(value));
  }, [element.elementIntent, element.semantic]);

  // info 动作建议条目
  const actionEntries = useMemo(() => {
    return (element.possibleActions || []).slice(0, 4);
  }, [element.possibleActions]);

  // info HTML 预览文本
  const htmlPreview = useMemo(() => {
    return element.outerHTML.length > 8000
      ? `${element.outerHTML.slice(0, 8000)}...`
      : element.outerHTML;
  }, [element.outerHTML]);

  return (
    <CardWrapper>
      <CardHeader>
        <TagName>{element.tagName}</TagName>
        <SizeText>
          {element.boundingRect.width}
          {' × '}
          {element.boundingRect.height}
        </SizeText>
      </CardHeader>
      {semanticEntries.length > 0 && (
        <SemanticList>
          {semanticEntries.map(([label, value]) => (
            <SemanticItem key={label} title={`${label}: ${value}`}>
              <SemanticLabel>
                {label}
                {': '}
              </SemanticLabel>
              {value}
            </SemanticItem>
          ))}
        </SemanticList>
      )}
      {actionEntries.length > 0 && (
        <ActionList>
          {actionEntries.map((item) => (
            <ActionChip key={item.action} title={item.reason}>
              {item.label}
            </ActionChip>
          ))}
        </ActionList>
      )}
      <CodePreview>{htmlPreview}</CodePreview>
      <StyleList>
        {styleEntries.map(([key, value]) => (
          <StyleItem key={key} title={`${key}: ${value}`}>
            {key}
            {': '}
            {value}
          </StyleItem>
        ))}
      </StyleList>
      <SelectorText title={element.selector}>
        {'选择器: '}
        {element.selector}
      </SelectorText>
    </CardWrapper>
  );
}
