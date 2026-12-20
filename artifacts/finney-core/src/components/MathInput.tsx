import { useState, useEffect } from 'react';
import { Input } from '@/components/ui/input';
import { evaluateSafeMathExpression } from '@/lib/mathEval';

export { evaluateSafeMathExpression };

interface MathInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onValueChange: (val: number) => void;
  value: number;
}

export function MathInput({ value, onValueChange, className, ...props }: MathInputProps) {
  const [displayValue, setDisplayValue] = useState(value === 0 ? '' : String(value));

  useEffect(() => {
    const currentNum = parseFloat(displayValue);
    if (!isNaN(currentNum) && currentNum === value && !displayValue.match(/[+\-*/()]/)) {
      // It's the same, do nothing
    } else if (value !== 0 && isNaN(currentNum)) {
      setDisplayValue(String(value));
    }
  }, [value]);

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const expr = displayValue.trim();
    if (!expr) {
      onValueChange(0);
      setDisplayValue('');
      if (props.onBlur) props.onBlur(e);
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

    if (props.onBlur) props.onBlur(e);
  };

  return (
    <Input
      {...props}
      type="text"
      className={className}
      value={displayValue}
      onChange={(e) => setDisplayValue(e.target.value)}
      onBlur={handleBlur}
    />
  );
}
