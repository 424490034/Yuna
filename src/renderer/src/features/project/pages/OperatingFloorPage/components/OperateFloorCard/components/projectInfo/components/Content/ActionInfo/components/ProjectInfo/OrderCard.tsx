import React from 'react';
import styled from 'styled-components';
import { OrderButton } from '../../../../../../../../../../../../../components/ButtonList/OrderButton';
import { TabOption } from '../../../../../../../../../../../../../types';
import { Empty } from '../../../../../../../../../../../../../components/Empty';

type OrderCardProps<T, J> = {
  options: TabOption<T>[];
  onClick: (data: J) => void;
};

export function OrderCard<T, J>({ options, onClick }: OrderCardProps<T, J>) {
  return (
    <Wrapper>
      {options.length > 0 ? (
        options.map((item) => {
          return (
            <OrderButton<J>
              key={item.value as string}
              data={item as J}
              text={item.label}
              onClick={onClick}
              tooltip={item.tooltip}
            />
          );
        })
      ) : (
        <div className="flex justify-center flex-1">
          <Empty title="暂未配置" />
        </div>
      )}
    </Wrapper>
  );
}

const Wrapper = styled.div`
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
`;
