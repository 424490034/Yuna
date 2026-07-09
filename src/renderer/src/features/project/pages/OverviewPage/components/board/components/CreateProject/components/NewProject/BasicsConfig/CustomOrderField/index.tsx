import React, { useCallback, useMemo, useState } from 'react';
import { Input } from '../../../../../../../../../../../../components/Form';
import { CustomOrders } from '../../../../../../../../../../../../types';
import styled from 'styled-components';
import { Button, Space } from 'antd';
import { CustomOrderFieldDrawer } from './CustomOrderFieldDrawer';

type CustomOrderFieldProps = {
  value?: CustomOrders;
  onChange?: (data?: CustomOrders) => void;
};

export const CustomOrderField = ({
  value = [],
  onChange,
}: CustomOrderFieldProps) => {
  const [open, setOpen] = useState(false);

  const showValue = useMemo(() => {
    return value && value.filter((data) => !!data).length > 0
      ? value.reduce((res, item) => {
          if (item && item.name) {
            if (res === '') {
              return item.name;
            } else {
              return res + ` | ${item.name}`;
            }
          }
          return res;
        }, '')
      : '待配置';
  }, [value]);

  const handleClear = useCallback(() => {
    onChange?.([]);
    setOpen(false);
  }, [onChange]);
  return (
    <>
      <Space.Compact style={{ width: '100%' }}>
        <StyledInput title={showValue} value={showValue} readOnly />
        <Button type="primary" onClick={() => setOpen(true)}>
          配置
        </Button>
      </Space.Compact>
      <CustomOrderFieldDrawer
        onClear={handleClear}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
};

const StyledInput = styled(Input)`
  cursor: pointer;
`;
