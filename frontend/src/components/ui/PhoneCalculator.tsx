'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Delete, History, X, GripHorizontal } from 'lucide-react';

type Operator = '+' | '−' | '×' | '÷';

interface HistoryItem {
  expression: string;
  result: string;
}

function cleanFloat(num: number): number {
  if (!Number.isFinite(num)) return num;
  return parseFloat(num.toPrecision(12));
}

function formatDisplayNumber(raw: string): string {
  if (raw === 'Error') return 'Error';
  if (raw === '' || raw === '-') return raw || '0';

  const isNeg = raw.startsWith('-');
  const unsigned = isNeg ? raw.slice(1) : raw;
  const [intPart, decPart] = unsigned.split('.');

  const intNum = Number(intPart || '0');
  const formattedInt = Number.isFinite(intNum)
    ? intNum.toLocaleString('en-IN')
    : intPart;

  const sign = isNeg ? '-' : '';
  if (decPart !== undefined) {
    return `${sign}${formattedInt}.${decPart}`;
  }
  return `${sign}${formattedInt}`;
}

function computeBinary(a: number, b: number, op: Operator): number {
  switch (op) {
    case '+':
      return cleanFloat(a + b);
    case '−':
      return cleanFloat(a - b);
    case '×':
      return cleanFloat(a * b);
    case '÷':
      if (b === 0) return NaN;
      return cleanFloat(a / b);
  }
}

export function PhoneCalculator({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [display, setDisplay] = useState('0');
  const [prevValue, setPrevValue] = useState<number | null>(null);
  const [operator, setOperator] = useState<Operator | null>(null);
  const [waitingForOperand, setWaitingForOperand] = useState(false);
  const [expression, setExpression] = useState('');
  const [lastRepeatOp, setLastRepeatOp] = useState<{ op: Operator; operand: number } | null>(
    null
  );
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState(false);

  // Draggable position
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && pos === null && typeof window !== 'undefined') {
      setPos({
        x: Math.max(16, window.innerWidth - 360),
        y: 72,
      });
    }
  }, [open, pos]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!pos) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const maxX = typeof window !== 'undefined' ? window.innerWidth - 336 : 900;
    const maxY = typeof window !== 'undefined' ? window.innerHeight - 120 : 600;
    setPos({
      x: Math.min(Math.max(8, dragRef.current.origX + dx), Math.max(8, maxX)),
      y: Math.min(Math.max(8, dragRef.current.origY + dy), Math.max(8, maxY)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const clearAll = useCallback(() => {
    setDisplay('0');
    setPrevValue(null);
    setOperator(null);
    setWaitingForOperand(false);
    setExpression('');
    setLastRepeatOp(null);
  }, []);

  const inputDigit = useCallback(
    (digit: string) => {
      setLastRepeatOp(null);
      if (display === 'Error' || waitingForOperand) {
        setDisplay(digit);
        setWaitingForOperand(false);
        return;
      }
      if (display === '0') {
        setDisplay(digit);
        return;
      }
      if (display.replace(/[-.]/g, '').length >= 14) return;
      setDisplay(display + digit);
    },
    [display, waitingForOperand]
  );

  const inputDot = useCallback(() => {
    setLastRepeatOp(null);
    if (display === 'Error' || waitingForOperand) {
      setDisplay('0.');
      setWaitingForOperand(false);
      return;
    }
    if (!display.includes('.')) {
      setDisplay(display + '.');
    }
  }, [display, waitingForOperand]);

  const backspace = useCallback(() => {
    if (display === 'Error' || waitingForOperand) {
      setDisplay('0');
      setWaitingForOperand(false);
      return;
    }
    if (display.length <= 1 || (display.length === 2 && display.startsWith('-'))) {
      setDisplay('0');
      return;
    }
    setDisplay(display.slice(0, -1));
  }, [display, waitingForOperand]);

  const toggleSign = useCallback(() => {
    if (display === 'Error' || display === '0') return;
    setDisplay(display.startsWith('-') ? display.slice(1) : '-' + display);
  }, [display]);

  const handlePercent = useCallback(() => {
    if (display === 'Error') return;
    const current = Number(display);
    if (!Number.isFinite(current)) return;

    let pctVal: number;
    if (prevValue !== null && (operator === '+' || operator === '−')) {
      // Standard phone behavior for + / - percentage (e.g., 1000 + 5% -> 50)
      pctVal = cleanFloat((prevValue * current) / 100);
    } else {
      pctVal = cleanFloat(current / 100);
    }
    setDisplay(String(pctVal));
  }, [display, prevValue, operator]);

  const handleOperator = useCallback(
    (nextOp: Operator) => {
      if (display === 'Error') return;
      const inputVal = Number(display);
      setLastRepeatOp(null);

      if (prevValue === null) {
        setPrevValue(inputVal);
        setOperator(nextOp);
        setWaitingForOperand(true);
        setExpression(`${formatDisplayNumber(String(inputVal))} ${nextOp}`);
        return;
      }

      if (waitingForOperand && operator) {
        // User changed operator before typing next operand
        setOperator(nextOp);
        setExpression(`${formatDisplayNumber(String(prevValue))} ${nextOp}`);
        return;
      }

      if (operator) {
        const result = computeBinary(prevValue, inputVal, operator);
        if (Number.isNaN(result)) {
          setDisplay('Error');
          setPrevValue(null);
          setOperator(null);
          setWaitingForOperand(true);
          setExpression('');
          return;
        }
        const resStr = String(result);
        setDisplay(resStr);
        setPrevValue(result);
        setOperator(nextOp);
        setWaitingForOperand(true);
        setExpression(`${formatDisplayNumber(resStr)} ${nextOp}`);
      }
    },
    [display, prevValue, operator, waitingForOperand]
  );

  const handleEquals = useCallback(() => {
    if (display === 'Error') return;
    const inputVal = Number(display);

    if (operator && prevValue !== null) {
      const result = computeBinary(prevValue, inputVal, operator);
      const exprText = `${formatDisplayNumber(String(prevValue))} ${operator} ${formatDisplayNumber(
        String(inputVal)
      )} =`;
      if (Number.isNaN(result)) {
        setDisplay('Error');
        setPrevValue(null);
        setOperator(null);
        setWaitingForOperand(true);
        setExpression(exprText);
        return;
      }
      const resStr = String(result);
      setDisplay(resStr);
      setExpression(exprText);
      setHistory((prev) => [{ expression: exprText, result: resStr }, ...prev].slice(0, 8));
      setLastRepeatOp({ op: operator, operand: inputVal });
      setPrevValue(null);
      setOperator(null);
      setWaitingForOperand(true);
      return;
    }

    // Repeated '=' press repeats last operation (just like smartphone calculator)
    if (lastRepeatOp) {
      const result = computeBinary(inputVal, lastRepeatOp.operand, lastRepeatOp.op);
      const exprText = `${formatDisplayNumber(String(inputVal))} ${lastRepeatOp.op} ${formatDisplayNumber(
        String(lastRepeatOp.operand)
      )} =`;
      if (Number.isNaN(result)) {
        setDisplay('Error');
        setWaitingForOperand(true);
        return;
      }
      const resStr = String(result);
      setDisplay(resStr);
      setExpression(exprText);
      setHistory((prev) => [{ expression: exprText, result: resStr }, ...prev].slice(0, 8));
      setWaitingForOperand(true);
    }
  }, [display, operator, prevValue, lastRepeatOp]);

  const handleCopy = async () => {
    if (display === 'Error') return;
    try {
      await navigator.clipboard.writeText(display);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  // Physical keyboard support when not typing inside an invoice/form input
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        (tag === 'input' || tag === 'textarea' || tag === 'select') &&
        !containerRef.current?.contains(target)
      ) {
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        inputDigit(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        inputDot();
      } else if (e.key === '+') {
        e.preventDefault();
        handleOperator('+');
      } else if (e.key === '-') {
        e.preventDefault();
        handleOperator('−');
      } else if (e.key === '*') {
        e.preventDefault();
        handleOperator('×');
      } else if (e.key === '/') {
        e.preventDefault();
        handleOperator('÷');
      } else if (e.key === '%') {
        e.preventDefault();
        handlePercent();
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        clearAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    open,
    inputDigit,
    inputDot,
    handleOperator,
    handlePercent,
    handleEquals,
    backspace,
    clearAll,
    onClose,
  ]);

  if (!open) return null;

  const formatted = formatDisplayNumber(display);
  const displayFontSize =
    formatted.length > 13
      ? 'text-2xl'
      : formatted.length > 10
        ? 'text-3xl'
        : formatted.length > 7
          ? 'text-4xl'
          : 'text-[42px]';

  const isAllClear = display === '0' && prevValue === null && !operator && !expression;

  return (
    <div
      ref={containerRef}
      style={
        pos
          ? { left: `${pos.x}px`, top: `${pos.y}px` }
          : { right: '24px', top: '68px' }
      }
      className="fixed z-[90] w-[320px] rounded-[28px] bg-[#141416] text-white shadow-[0_24px_60px_rgba(15,23,42,0.55)] border border-slate-700/80 select-none overflow-hidden no-print"
    >
      {/* Top Phone Bezel / Drag Handle */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="px-4 pt-3 pb-2 flex items-center justify-between cursor-grab active:cursor-grabbing border-b border-white/5"
      >
        <div className="flex items-center gap-1.5 text-slate-400">
          <GripHorizontal className="w-4 h-4 text-slate-500" />
          <span className="text-[11px] font-semibold tracking-wide text-slate-300">
            Calculator
          </span>
        </div>

        <div className="flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            title="Recent calculations"
            className={`p-1.5 rounded-full transition-colors ${
              showHistory ? 'bg-white/15 text-amber-400' : 'text-slate-400 hover:text-white hover:bg-white/10'
            }`}
          >
            <History className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            title="Copy result"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold bg-white/10 hover:bg-white/20 text-slate-200 transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close calculator (Esc)"
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-rose-500/25 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* History Drawer OR Phone Display */}
      {showHistory ? (
        <div className="px-4 py-3 h-[116px] overflow-y-auto bg-black/30 border-b border-white/5 space-y-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
            <span>Recent Calculations</span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-rose-400 hover:text-rose-300"
              >
                Clear
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <div className="text-xs text-slate-500 text-center pt-4">No calculations yet</div>
          ) : (
            history.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setDisplay(item.result);
                  setWaitingForOperand(false);
                  setShowHistory(false);
                }}
                className="w-full text-right px-2 py-1 rounded-lg hover:bg-white/10 transition-colors"
              >
                <div className="text-[11px] text-slate-400 tabular-nums">{item.expression}</div>
                <div className="text-sm font-bold text-white tabular-nums">
                  {formatDisplayNumber(item.result)}
                </div>
              </button>
            ))
          )}
        </div>
      ) : (
        <div className="px-5 pt-4 pb-3 h-[116px] flex flex-col justify-end text-right">
          <div className="flex items-center justify-between gap-2 min-h-[20px]">
            <button
              type="button"
              onClick={backspace}
              title="Backspace"
              className="p-1 rounded-md text-slate-500 hover:text-slate-200 hover:bg-white/10 transition-colors"
            >
              <Delete className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-400 font-medium truncate tabular-nums">
              {expression || '\u00A0'}
            </div>
          </div>
          <div
            className={`${displayFontSize} font-light leading-tight tracking-tight text-white tabular-nums truncate mt-1`}
          >
            {formatted}
          </div>
        </div>
      )}

      {/* Classic 4x5 Phone Keypad */}
      <div className="p-3.5 pt-1 grid grid-cols-4 gap-2.5">
        {/* Row 1 */}
        <button
          type="button"
          onClick={clearAll}
          className="h-14 rounded-full bg-[#A5A5A7] hover:bg-[#BDBDBF] active:scale-95 text-black text-lg font-semibold transition-all"
        >
          {isAllClear ? 'AC' : 'C'}
        </button>
        <button
          type="button"
          onClick={toggleSign}
          className="h-14 rounded-full bg-[#A5A5A7] hover:bg-[#BDBDBF] active:scale-95 text-black text-lg font-semibold transition-all"
        >
          +/−
        </button>
        <button
          type="button"
          onClick={handlePercent}
          className="h-14 rounded-full bg-[#A5A5A7] hover:bg-[#BDBDBF] active:scale-95 text-black text-lg font-semibold transition-all"
        >
          %
        </button>
        <button
          type="button"
          onClick={() => handleOperator('÷')}
          className={`h-14 rounded-full text-2xl font-medium active:scale-95 transition-all ${
            operator === '÷' && waitingForOperand
              ? 'bg-white text-[#FF9F0A]'
              : 'bg-[#FF9F0A] hover:bg-[#FFB340] text-white'
          }`}
        >
          ÷
        </button>

        {/* Row 2 */}
        {['7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => inputDigit(d)}
            className="h-14 rounded-full bg-[#333336] hover:bg-[#48484C] active:scale-95 text-white text-2xl font-normal transition-all"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => handleOperator('×')}
          className={`h-14 rounded-full text-2xl font-medium active:scale-95 transition-all ${
            operator === '×' && waitingForOperand
              ? 'bg-white text-[#FF9F0A]'
              : 'bg-[#FF9F0A] hover:bg-[#FFB340] text-white'
          }`}
        >
          ×
        </button>

        {/* Row 3 */}
        {['4', '5', '6'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => inputDigit(d)}
            className="h-14 rounded-full bg-[#333336] hover:bg-[#48484C] active:scale-95 text-white text-2xl font-normal transition-all"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => handleOperator('−')}
          className={`h-14 rounded-full text-2xl font-medium active:scale-95 transition-all ${
            operator === '−' && waitingForOperand
              ? 'bg-white text-[#FF9F0A]'
              : 'bg-[#FF9F0A] hover:bg-[#FFB340] text-white'
          }`}
        >
          −
        </button>

        {/* Row 4 */}
        {['1', '2', '3'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => inputDigit(d)}
            className="h-14 rounded-full bg-[#333336] hover:bg-[#48484C] active:scale-95 text-white text-2xl font-normal transition-all"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => handleOperator('+')}
          className={`h-14 rounded-full text-2xl font-medium active:scale-95 transition-all ${
            operator === '+' && waitingForOperand
              ? 'bg-white text-[#FF9F0A]'
              : 'bg-[#FF9F0A] hover:bg-[#FFB340] text-white'
          }`}
        >
          +
        </button>

        {/* Row 5 */}
        <button
          type="button"
          onClick={() => inputDigit('0')}
          className="col-span-2 h-14 px-6 rounded-full bg-[#333336] hover:bg-[#48484C] active:scale-95 text-white text-2xl font-normal text-left transition-all"
        >
          0
        </button>
        <button
          type="button"
          onClick={inputDot}
          className="h-14 rounded-full bg-[#333336] hover:bg-[#48484C] active:scale-95 text-white text-2xl font-normal transition-all"
        >
          .
        </button>
        <button
          type="button"
          onClick={handleEquals}
          className="h-14 rounded-full bg-[#FF9F0A] hover:bg-[#FFB340] active:scale-95 text-white text-2xl font-medium transition-all"
        >
          =
        </button>
      </div>
    </div>
  );
}
