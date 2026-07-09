/* eslint-disable no-plusplus */
/* eslint-disable prefer-destructuring */
export const convertCurrency = (money: string) => {
  const cnNumbers = [
    '零',
    '壹',
    '贰',
    '叁',
    '肆',
    '伍',
    '陆',
    '柒',
    '捌',
    '玖',
  ];
  const cnIntRadices = ['', '拾', '佰', '仟'];
  const cnIntUnits = ['', '万', '亿', '兆'];
  const cnDecUnits = ['角', '分', '毫', '厘'];
  const cnInteger = '整';
  const cnIntLast = '元';

  let integerNum;
  let decimalNum;
  let parts;

  let chineseStr = '';

  if (money === '' || money.length > 20) {
    return '';
  }
  let newMoney: string | number = parseFloat(money);

  if (newMoney === 0) {
    chineseStr = cnNumbers[0] + cnIntLast + cnInteger;
    return chineseStr;
  }

  newMoney = newMoney.toString();

  if (newMoney.indexOf('.') === -1) {
    integerNum = money;
    decimalNum = '';
  } else {
    parts = money.split('.');
    integerNum = parts[0];
    decimalNum = parts[1].slice(0, 4);
  }

  if (parseInt(integerNum, 10) > 0) {
    let zeroCount = 0;
    const IntLen = integerNum.length;
    for (let i = 0; i < IntLen; i++) {
      const n = integerNum.slice(i, i + 1);
      const p = IntLen - i - 1;
      const q = p / 4;
      const m = p % 4;
      if (n === '0') {
        zeroCount++;
      } else {
        if (zeroCount > 0) {
          chineseStr += cnNumbers[0];
        }
        zeroCount = 0;
        chineseStr += cnNumbers[parseInt(n, 10)] + cnIntRadices[m];
      }
      if (m === 0 && zeroCount < 4) {
        chineseStr += cnIntUnits[q];
      }
    }

    chineseStr += cnIntLast;
  }

  if (decimalNum !== '') {
    const decLen = decimalNum.length;
    for (let i = 0; i < decLen; i++) {
      const n = decimalNum.slice(i, i + 1);
      if (n !== '0') {
        chineseStr += cnNumbers[Number(n)] + cnDecUnits[i];
      }
    }
  }
  if (chineseStr === '') {
    chineseStr += cnNumbers[0] + cnIntLast + cnInteger;
  } else if (decimalNum === '') {
    chineseStr += cnInteger;
  }

  return chineseStr;
};
