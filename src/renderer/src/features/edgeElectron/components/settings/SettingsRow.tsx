import { memo, ReactNode } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 设置行属性
interface SettingsRowProps {
  // info 设置标题
  title: string;
  // info 设置说明
  description?: string;
  // info 右侧操作区域
  action?: ReactNode;
}

// info 设置行组件
export const SettingsRow = memo<SettingsRowProps>(({ title, description, action }) => {
  return (
    <RowWrapper>
      <RowText>
        <RowTitle>{title}</RowTitle>
        {description ? <RowDescription>{description}</RowDescription> : null}
      </RowText>
      {action ? <RowAction>{action}</RowAction> : null}
    </RowWrapper>
  );
});

SettingsRow.displayName = 'SettingsRow';

// info 设置行容器
const RowWrapper = styled.div`
  min-height: 58px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 14px 20px;
  border-top: 1px solid ${Color.BookmarkDrawerDivider};

  &:first-child {
    border-top: none;
  }
`;

// info 设置行文本区域
const RowText = styled.div`
  min-width: 0;
  flex: 1;
`;

// info 设置行标题
const RowTitle = styled.div`
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
`;

// info 设置行说明
const RowDescription = styled.div`
  margin-top: 4px;
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.Small};
  line-height: 1.45;
`;

// info 设置行操作区域
const RowAction = styled.div`
  display: flex;
  align-items: center;
  flex-shrink: 0;
`;
