import React, { useState, useRef, useEffect } from 'react';

interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: number | string;
  onValueChange: (val: string) => void;
  /**
   * When true (default), focusing the input clears the visible field to ""
   * so the user can type cleanly without leading zeros (e.g. "06").
   * If they blur without typing anything, the previous value is restored.
   * When false, focusing clears both the visible field and the parent value immediately.
   */
  restoreOnEmptyBlur?: boolean;
}

export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onValueChange,
  onFocus,
  onBlur,
  restoreOnEmptyBlur = true,
  ...rest
}) => {
  const externalStr = value === null || value === undefined ? '' : String(value);
  const [isFocused, setIsFocused] = useState(false);
  const [draftValue, setDraftValue] = useState(externalStr);
  const hasEditedRef = useRef(false);
  const prevExternalRef = useRef(externalStr);

  useEffect(() => {
    if (prevExternalRef.current !== externalStr) {
      prevExternalRef.current = externalStr;
      if (!isFocused) {
        setDraftValue(externalStr);
      } else if (externalStr === '' && draftValue !== '') {
        // Parent explicitly cleared the field (e.g. after scan/form submit)
        setDraftValue('');
      }
    }
  }, [externalStr, isFocused, draftValue]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    setDraftValue('');
    hasEditedRef.current = false;
    if (!restoreOnEmptyBlur && externalStr !== '') {
      onValueChange('');
    }
    onFocus?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    hasEditedRef.current = true;
    setDraftValue(next);
    onValueChange(next);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);
    if (restoreOnEmptyBlur && !hasEditedRef.current) {
      setDraftValue(externalStr);
    } else {
      setDraftValue(externalStr);
    }
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="number"
      inputMode={rest.inputMode ?? 'decimal'}
      autoComplete={rest.autoComplete ?? 'off'}
      autoCorrect={rest.autoCorrect ?? 'off'}
      autoCapitalize={rest.autoCapitalize ?? 'none'}
      spellCheck={rest.spellCheck ?? false}
      value={isFocused ? draftValue : externalStr}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
};
