import React, { useCallback, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { Icon, ToolBar } from '../../../General';
import { AllReducers } from '../../../../reducers';

type CalcOp = '+' | '-' | 'x' | '/';

type CalcHistoryItem = {
  left: number;
  op: CalcOp;
  right: number;
  result: number;
};

export const Calculator = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.calculator);
  const [equa, setEqua] = useState<(number | string)[]>([]);
  const [cval, setCval] = useState('0');
  const [err, setErr] = useState<string | null>(null);
  const [hist, setHist] = useState<CalcHistoryItem[]>([]);

  const equaText = useMemo(() => {
    if (equa.length === 0) {
      return '';
    }
    return equa.join(' ');
  }, [equa]);

  const handleAction = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const btn = event.currentTarget.dataset.ch;
      if (!btn) {
        return;
      }

      if (btn === 'C') {
        setCval('0');
        setEqua([]);
        setErr(null);
        return;
      }

      if (cval === 'Infinity' || cval === 'NaN') {
        setErr(cval);
        return;
      }

      if (btn === 'CE') {
        setCval('0');
        return;
      }

      if (btn === 'back') {
        const next = cval.substring(0, cval.length - 1);
        if (next.length === 0 || next === '-') {
          setCval('0');
        } else {
          setCval(next);
        }
        return;
      }

      if (btn === '%') {
        const num = parseFloat(cval);
        setCval((num / 100).toString());
        return;
      }

      if (btn === 'inv') {
        const num = parseFloat(cval);
        if (num === 0) {
          setErr('不能除以零');
          return;
        }
        setCval((1 / num).toString());
        return;
      }

      if (btn === 'sq') {
        const num = parseFloat(cval);
        setCval((num ** 2).toString());
        return;
      }

      if (btn === 'sqrt') {
        if (cval.startsWith('-')) {
          setErr('输入无效');
          return;
        }
        const num = parseFloat(cval);
        setCval(Math.sqrt(num).toString());
        return;
      }

      if (btn === '+-') {
        if (cval === '0') {
          return;
        }
        setCval((prev) => (prev.startsWith('-') ? prev.slice(1) : `-${prev}`));
        return;
      }

      if (btn.length === 1 && (btn === '.' || (btn >= '0' && btn <= '9'))) {
        if (equa[3] != null) {
          setEqua([]);
          if (btn === '.') {
            setCval('0.');
          } else {
            setCval(btn);
          }
          return;
        }

        if (btn === '.') {
          if (cval.includes('.')) {
            return;
          }
          setCval((prev) => (prev === '' ? '0.' : `${prev}.`));
          return;
        }

        if (cval.length >= 16) {
          return;
        }

        setCval((prev) => {
          if (prev === '0') {
            return btn;
          }
          if (!/^-?[0-9]+([.][0-9]*)?$/.test(prev + btn)) {
            return prev;
          }
          return prev + btn;
        });
        return;
      }

      if (
        btn === '=' ||
        btn === '+' ||
        btn === '-' ||
        btn === 'x' ||
        btn === '/'
      ) {
        setErr(null);

        const current = parseFloat(cval);
        const op = equa[1] as CalcOp | undefined;
        const left = equa[0] as number | undefined;

        if (btn !== '=') {
          const nextLeft = equa[3] != null ? current : (left ?? current);
          setEqua([nextLeft, btn]);
          setCval('0');
          return;
        }

        if (op == null) {
          return;
        }

        const finalLeft = left ?? current;
        const finalRight = current;

        if (op === '/' && finalRight === 0) {
          setErr('不能除以零');
          return;
        }

        const result =
          op === '/'
            ? finalLeft / finalRight
            : op === 'x'
              ? finalLeft * finalRight
              : op === '-'
                ? finalLeft - finalRight
                : finalLeft + finalRight;

        setEqua([finalLeft, op, finalRight, '=', result]);
        setCval(result.toString());
        setHist((prev) => [
          ...prev,
          { left: finalLeft, op, right: finalRight, result },
        ]);
      }
    },
    [cval, equa],
  );

  return (
    <div
      className="calcApp floatTab dpShad"
      data-size={wnapp.size}
      id={wnapp.icon + 'App'}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
    >
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="计算器"
      />
      <div className="windowScreen flex flex-col" data-dock="true">
        <div className="flex pt-2">
          <div className="flex pl-2 items-center">
            <Icon className="menuBars" fafa="faBars" color="#222" width={14} />
            <div className="mx-4 font-semibold pb-1">标准</div>
          </div>
        </div>
        <div className="restWindow h-full flex-grow flex">
          <div className="w-full flex-grow flex flex-col relative">
            <div className="valCont w-full">
              <div className="eqCont">{equaText}</div>
              <div className="vlcCont">{err == null ? cval : err}</div>
            </div>
            <div className="msrVal">
              <div>MC</div>
              <div>MR</div>
              <div>M+</div>
              <div>M-</div>
              <div>MS</div>
            </div>
            <div className="opcont" data-err={err != null}>
              <div onClick={handleAction} className="oper" data-ch="%">
                %
              </div>
              <div onClick={handleAction} className="oper" data-ch="CE">
                CE
              </div>
              <div onClick={handleAction} className="oper" data-ch="C">
                C
              </div>
              <div onClick={handleAction} className="oper" data-ch="back">
                <Icon fafa="faBackspace" />
              </div>
              <div onClick={handleAction} className="oper" data-ch="inv">
                1/x
              </div>
              <div onClick={handleAction} className="oper opow" data-ch="sq">
                x<sup className="text-xss">2</sup>
              </div>
              <div onClick={handleAction} className="oper opow" data-ch="sqrt">
                <sup className="text-xss">2</sup>
                √x
              </div>
              <div onClick={handleAction} className="oper" data-ch="/">
                /
              </div>
              <div onClick={handleAction} className="oper" data-ch="7">
                7
              </div>
              <div onClick={handleAction} className="oper" data-ch="8">
                8
              </div>
              <div onClick={handleAction} className="oper" data-ch="9">
                9
              </div>
              <div onClick={handleAction} className="oper" data-ch="x">
                x
              </div>
              <div onClick={handleAction} className="oper" data-ch="4">
                4
              </div>
              <div onClick={handleAction} className="oper" data-ch="5">
                5
              </div>
              <div onClick={handleAction} className="oper" data-ch="6">
                6
              </div>
              <div onClick={handleAction} className="oper" data-ch="-">
                -
              </div>
              <div onClick={handleAction} className="oper" data-ch="1">
                1
              </div>
              <div onClick={handleAction} className="oper" data-ch="2">
                2
              </div>
              <div onClick={handleAction} className="oper" data-ch="3">
                3
              </div>
              <div onClick={handleAction} className="oper" data-ch="+">
                +
              </div>
              <div onClick={handleAction} className="oper" data-ch="+-">
                +/-
              </div>
              <div onClick={handleAction} className="oper" data-ch="0">
                0
              </div>
              <div onClick={handleAction} className="oper" data-ch=".">
                .
              </div>
              <div onClick={handleAction} className="oper" data-ch="=">
                =
              </div>
            </div>
          </div>
          <div className="calcHis flex flex-col">
            <div className="text-sm font-semibold">历史记录</div>
            {hist.length != 0 ? null : (
              <div className="text-xs mt-4">暂无历史记录</div>
            )}
            <div className="histCont win11Scroll">
              <div className="hct h-max flex-grow">
                {hist.map((his, index) => (
                  <div
                    key={`${his.left}-${his.op}-${his.right}-${his.result}-${index}`}
                    className="flex flex-col items-end mb-6 text-gray-500"
                  >
                    {his.left} {his.op} {his.right} =
                    <div className="text-2xl text-gray-600">{his.result}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
