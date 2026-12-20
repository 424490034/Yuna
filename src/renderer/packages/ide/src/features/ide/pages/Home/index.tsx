/**
 * ide - 首页
 * 展示窗口打开参数（projectPath / filePath），演示 useRouteData 路由数据读取
 */
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { Spacing } from '../../../../styles/Spacing';
import { Radius } from '../../../../styles/Radius';
import { useRouteData } from '../../../../hooks/useRouteData';

/** 首页组件 */
export const HomePage = (): React.ReactElement => {
  const [{ query }] = useRouteData<never, unknown>();
  const projectPath = query.get('projectPath');
  const filePath = query.get('filePath');

  return (
    <Container>
      <Title>欢迎使用 coding agent</Title>
      <Card>
        <Field>
          <Label>项目路径</Label>
          <Value>{projectPath ?? '未指定'}</Value>
        </Field>
        <Field>
          <Label>文件路径</Label>
          <Value>{filePath ?? '未指定'}</Value>
        </Field>
      </Card>
    </Container>
  );
};

const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.LG};
`;

const Title = styled.h2`
  margin: 0;
  font-size: ${FontSize.XLarge};
  color: ${Color.TextPrimary};
`;

const Card = styled.div`
  padding: ${Spacing.LG};
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Medium};
  background: ${Color.CardBg};
`;

const Field = styled.div`
  display: flex;
  gap: ${Spacing.MD};
  padding: ${Spacing.SM} 0;
`;

const Label = styled.span`
  width: 80px;
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;

const Value = styled.span`
  font-size: ${FontSize.Medium};
  color: ${Color.TextPrimary};
`;
