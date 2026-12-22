import { useState, useEffect, useRef } from 'react';
import { Input } from '@/components/ui/input';
import { evaluateSafeMathExpression } from '@/lib/mathEval';

export { evaluateSafeMathExpression };

interface MathInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onValueChange: (val: number) => void;
  value: number;
}

export function MathInput({ value, onValueChange, className, onFocus, onBlur, ...props }: MathInputProps) {
  const [displayValue, setDisplayValue] = useState(value === 0 ? '' : String(value));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (isFocusedRef.current) return;
    if (value === 0) {
      if (displayValue !== '' && displayValue !== '0') {
        setDisplayValue('');
      }
      return;
    }
    const currentNum = parseFloat(displayValue);
    const hasOperator = /[+\-*/()]/.test(displayValue.replace(/^-/, ''));
    if (isNaN(currentNum) || currentNum !== value || hasOperator) {
      setDisplayValue(String(value));
    }
  }, [value]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = true;
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = false;
    const expr = displayValue.trim();
    if (!expr) {
      onValueChange(0);
      setDisplayValue('');
      onBlur?.(e);
      return;
    }

    const result = evaluateSafeMathExpression(expr);
    if (result !== null && Number.isFinite(result)) {
      const rounded = Math.round(result * 100) / 100;
      setDisplayValue(String(rounded));
      onValueChange(rounded);
    } else {
      const num = parseFloat(expr);
      if (Number.isFinite(num)) {
        setDisplayValue(String(num));
        onValueChange(num);
      }
    }

    onBlur?.(e);
  };

  return (
    <Input
      {...props}
      type="text"
      className={className}
      value={displayValue}
      onChange={(e) => setDisplayValue(e.target.value)}
      onFocus={handleFocus}
      onBlur={handleBlur}
    />
  );
}
