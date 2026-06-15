import { useAuth } from '../contexts/AuthContext';
import { useCallback } from 'react';

export function useUserLocalStorage() {
  const { user } = useAuth();

  const cleanKey = (k: string) => k.replace(/^finney_/, '');

  const getSetting = useCallback((key: string, defaultValue: string = '') => {
    if (!user) return defaultValue;
    try {
      const userKey = `finney_${user.id}_${cleanKey(key)}`;
      const stored = localStorage.getItem(userKey);
      if (stored !== null) return stored;

      const globalKey = `finney_${cleanKey(key)}`;
      const storedGlobal = localStorage.getItem(globalKey);
      if (storedGlobal !== null) {
        localStorage.setItem(userKey, storedGlobal);
        return storedGlobal;
      }
      return defaultValue;
    } catch {
      return defaultValue;
    }
  }, [user]);

  const getJsonSetting = useCallback((key: string, defaultValue: any = null) => {
    if (!user) return defaultValue;
    try {
      const userKey = `finney_${user.id}_${cleanKey(key)}`;
      const stored = localStorage.getItem(userKey);
      if (stored !== null) return JSON.parse(stored);

      const globalKey = `finney_${cleanKey(key)}`;
      const storedGlobal = localStorage.getItem(globalKey);
      if (storedGlobal !== null) {
        localStorage.setItem(userKey, storedGlobal);
        return JSON.parse(storedGlobal);
      }
      return defaultValue;
    } catch {
      return defaultValue;
    }
  }, [user]);

  const setSetting = useCallback((key: string, value: string) => {
    if (!user) return;
    try {
      localStorage.setItem(`finney_${user.id}_${cleanKey(key)}`, value);
    } catch (e) {
      console.error(`Error writing key ${key} for user ${user.id}`, e);
    }
  }, [user]);

  const setJsonSetting = useCallback((key: string, value: any) => {
    if (!user) return;
    try {
      localStorage.setItem(`finney_${user.id}_${cleanKey(key)}`, JSON.stringify(value));
    } catch (e) {
      console.error(`Error writing key ${key} for user ${user.id}`, e);
    }
  }, [user]);

  const removeSetting = useCallback((key: string) => {
    if (!user) return;
    try {
      localStorage.removeItem(`finney_${user.id}_${cleanKey(key)}`);
    } catch (e) {
      console.error(`Error removing key ${key} for user ${user.id}`, e);
    }
  }, [user]);

  return { getSetting, getJsonSetting, setSetting, setJsonSetting, removeSetting, userId: user?.id };
}
