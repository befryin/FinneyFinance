import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function generateId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

export function isFutureDate(dateStr: string): boolean {
  if (!dateStr) return false;
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;
  
  const d = dateStr.split('T')[0];
  return d > todayStr;
}

export function getDaysDiff(d1Str: string, d2Str: string): number {
  const d1 = new Date(d1Str);
  const d2 = new Date(d2Str);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return 999;
  const diffTime = Math.abs(d1.getTime() - d2.getTime());
  return diffTime / (1000 * 60 * 60 * 24);
}

export function hasEditAccessForAccount(
  accountId: string,
  user: any,
  accountPermissions: any[]
): boolean {
  if (user?.role === 'admin') return true;
  if (!accountPermissions || accountPermissions.length === 0) return false;
  const perm = accountPermissions.find(p => p.accountId === accountId);
  return perm?.permissionLevel === 'edit';
}
