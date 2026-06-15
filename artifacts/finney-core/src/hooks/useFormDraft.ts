import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';

export function useFormDraft<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>, () => void] {
  const { user } = useAuth();
  const cleanKey = key.replace(/^finney_/, '');
  const actualKey = user ? `finney_${user.id}_${cleanKey}` : `finney_guest_${cleanKey}`;

  // State initialized with initialValue, will be populated by useEffect once actualKey resolves
  const [form, setForm] = useState<T>(initialValue);

  // Read from local storage initially or when key changes
  useEffect(() => {
    try {
      const item = window.localStorage.getItem(actualKey);
      if (item) {
        setForm(JSON.parse(item));
      } else {
        setForm(initialValue);
      }
    } catch (error) {
      console.warn(`Error reading localStorage key "${actualKey}":`, error);
    }
  }, [actualKey]);

  // Save to local storage whenever form changes
  useEffect(() => {
    try {
      window.localStorage.setItem(actualKey, JSON.stringify(form));
    } catch (error) {
      console.warn(`Error setting localStorage key "${actualKey}":`, error);
    }
  }, [actualKey, form]);

  // Function to clear the draft (usually called on successful save)
  const clearDraft = () => {
    try {
      window.localStorage.removeItem(actualKey);
      setForm(initialValue);
    } catch (error) {
      console.warn(`Error clearing localStorage key "${actualKey}":`, error);
    }
  };

  return [form, setForm, clearDraft];
}
