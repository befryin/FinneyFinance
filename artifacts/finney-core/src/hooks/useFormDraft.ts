import { useState, useEffect } from 'react';

export function useFormDraft<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>, () => void] {
  // Read from local storage initially
  const [form, setForm] = useState<T>(() => {
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.warn(`Error reading localStorage key "${key}":`, error);
      return initialValue;
    }
  });

  // Save to local storage whenever form changes
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(form));
    } catch (error) {
      console.warn(`Error setting localStorage key "${key}":`, error);
    }
  }, [key, form]);

  // Function to clear the draft (usually called on successful save)
  const clearDraft = () => {
    try {
      window.localStorage.removeItem(key);
      setForm(initialValue);
    } catch (error) {
      console.warn(`Error clearing localStorage key "${key}":`, error);
    }
  };

  return [form, setForm, clearDraft];
}
