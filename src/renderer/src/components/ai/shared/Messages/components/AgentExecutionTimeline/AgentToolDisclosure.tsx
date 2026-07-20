// info AgentToolDisclosure — 折叠展开容器，用于工具调用详情
import React from 'react';
import { Collapse } from 'antd';
import { CaretRightOutlined } from '@ant-design/icons';
import styled from 'styled-components';

const StyledCollapse = styled(Collapse)`
  background: var(--background);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  margin: 4px 0;

  .ant-collapse-header {
    padding: 6px 12px !important;
    font-size: 13px;
    color: var(--text-primary);
  }

  .ant-collapse-content-box {
    padding: 8px 12px !important;
  }
`;

interface AgentToolDisclosureProps {
  title: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

export const AgentToolDisclosure: React.FC<AgentToolDisclosureProps> = ({
  title,
  defaultOpen = false,
  children,
}) => {
  return (
    <StyledCollapse
      defaultActiveKey={defaultOpen ? ['detail'] : undefined}
      expandIcon={({ isActive }) => (
        <CaretRightOutlined rotate={isActive ? 90 : 0} />
      )}
      items={[
        {
          key: 'detail',
          label: title,
          children,
        },
      ]}
      ghost
      size="small"
    />
  );
};
