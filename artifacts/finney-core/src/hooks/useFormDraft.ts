import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';

export function useFormDraft<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>, () => void] {
  const { user } = useAuth();
  const cleanKey = key.replace(/^finney_/, '');
  const actualKey = user ? `finney_${user.id}_${cleanKey}` : `finney_guest_${cleanKey}`;

  const [form, setForm] = useState<T>(initialValue);
  const initialRef = useRef<T>(initialValue);
  initialRef.current = initialValue;
  const skipNextSaveRef = useRef<boolean>(true);

  // Read from local storage initially or when key changes
  useEffect(() => {
    skipNextSaveRef.current = true;
    try {
      const item = window.localStorage.getItem(actualKey);
      if (item) {
        setForm(JSON.parse(item));
      } else {
        setForm(initialRef.current);
      }
    } catch (error) {
      console.warn(`Error reading localStorage key "${actualKey}":`, error);
    }
  }, [actualKey]);

  // Save to local storage whenever form changes (unless skipped by load or clearDraft)
  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    try {
      window.localStorage.setItem(actualKey, JSON.stringify(form));
    } catch (error) {
      console.warn(`Error setting localStorage key "${actualKey}":`, error);
    }
  }, [actualKey, form]);

  // Clear draft without immediately re-persisting initialValue back into localStorage
  const clearDraft = useCallback(() => {
    skipNextSaveRef.current = true;
    try {
      window.localStorage.removeItem(actualKey);
      setForm(initialRef.current);
    } catch (error) {
      console.warn(`Error clearing localStorage key "${actualKey}":`, error);
    }
  }, [actualKey]);

  return [form, setForm, clearDraft];
}
