import { Tabs } from 'antd';
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../styles/Color';

type TabItem = {
  key: string;
  label: string;
  closable?: boolean;
};

type TerminalTabProps = {
  tabs: TabItem[];
  tabKey: string;
  handleTabKey: (tabKey: string) => void;
  handleDeleteTabKey: (tabKey: string) => void;
};

export const TerminalTab = ({
  tabs,
  tabKey,
  handleTabKey,
  handleDeleteTabKey,
}: TerminalTabProps) => {
  return (
    <Wrapper>
      <Tabs
        hideAdd
        activeKey={tabKey}
        onTabClick={(key) => handleTabKey(key)}
        type="editable-card"
        size="large"
        indicator={{
          size: 0,
        }}
        items={tabs}
        onEdit={(key) => handleDeleteTabKey(key as string)}
      />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  background-color: #1f1f1f;
  color: #ffffff;

  & .ant-tabs-card > .ant-tabs-nav .ant-tabs-tab {
    width: 110px;
    font-size: 12px;
    font-weight: 600;
    color: #666666;
    font-family: inherit;
    cursor: pointer;
    position: relative;
    border: none;
    background: none;
    text-transform: uppercase;
    transition-timing-function: cubic-bezier(0.25, 0.8, 0.25, 1);
    transition-duration: 400ms;
    transition-property: color;
    display: flex;
    justify-content: center;

    &:focus,
    &:hover {
      color: #fff;
    }

    &:focus:after,
    &:hover:after {
      width: 100%;
      left: 0%;
    }

    &::after {
      content: '';
      pointer-events: none;
      bottom: 1px;
      left: 50%;
      position: absolute;
      width: 0%;
      height: 2px;
      background-color: #fff;
      transition-timing-function: cubic-bezier(0.25, 0.8, 0.25, 1);
      transition-duration: 400ms;
      transition-property: width, left, color;
    }
  }

  & .ant-tabs-top > .ant-tabs-nav::before {
    border-color: #1f1f1f;
  }

  & .ant-tabs-card.ant-tabs-top > .ant-tabs-nav .ant-tabs-tab-active {
    color: #e1e1e1;

    &::after {
      background-color: ${Color.Primary};
    }

    & .ant-tabs-tab-remove {
      color: #fff;
    }
  }

  & .ant-tabs > .ant-tabs-nav .ant-tabs-nav-more {
    color: #fff;
  }

  & .ant-tabs .ant-tabs-tab-remove {
    color: #666666;
  }
`;
