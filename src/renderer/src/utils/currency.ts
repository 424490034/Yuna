import currency from 'currency.js';
import { round } from 'mathjs';

export const toCurrencyWithSymbol = (value: number) =>
  `${value > 0 ? '+' : ''}${value}`;

export const toCurrency = (value: number) =>
  currency(value).format({ symbol: '' });

export const toCurrencyWithoutSeparator = (value: number) =>
  currency(value, { separator: '' }).format({ symbol: '' });

export const toCurrencyWithRetainTwoPoint = (value: number) =>
  currency(round(value, 2)).format({ symbol: '' });

export const toFeeWithSymbol = (value: number) =>
  `${value > 0 ? '+' : ''}${toCurrencyWithRetainTwoPoint(value)}`;

export const moneyFixed = (num: number, decimalPlaces: number) => {
  const d = decimalPlaces || 0;
  const m = 10 ** d;
  const n = +(d ? num * m : num).toFixed(8);
  const i = Math.floor(n);
  const f = n - i;
  const e = 1e-8;
  const r =
    // eslint-disable-next-line no-nested-ternary
    f > 0.5 - e && f < 0.5 + e ? (i % 2 === 0 ? i : i + 1) : Math.round(n);
  return d ? r / m : r;
};
