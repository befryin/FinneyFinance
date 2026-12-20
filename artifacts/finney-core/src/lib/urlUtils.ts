/**
 * Validates that a user- or feed-supplied URL uses an explicit http: or https: scheme.
 * Returns the normalized URL string, or null if unsafe (e.g. javascript:, data:, vbscript:).
 */
export function toSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
