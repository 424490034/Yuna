import dayjs from 'dayjs';
import React, { useCallback, useMemo } from 'react';
import { copyText } from '../../../../../../../../../../../../../utils/copy';
import { useMessage } from '../../../../../../../../../../../../../hooks/useMessage';

type DescValueProps = {
  value: string;
  isDate?: boolean;
  isBoolean?: boolean;
  isCopy?: boolean;
};

export const DescValue = ({
  value,
  isDate,
  isBoolean,
  isCopy,
}: DescValueProps) => {
  const { success } = useMessage();

  const data = useMemo(() => {
    if (isBoolean) {
      return value ? '是' : '否';
    }
    if (isDate) {
      return value ? dayjs(value).format('YYYY年MM月DD日 HH时mm分ss秒') : '-';
    }
    return value || '-';
  }, [isBoolean, isDate, value]);

  const handleCopy = useCallback(() => {
    if (isCopy) {
      copyText(data);
      success('复制成功');
    }
  }, [data, isCopy, success]);

  return (
    <div className={isCopy ? 'cursor-pointer' : ''} onClick={handleCopy}>
      {data}
    </div>
  );
};
