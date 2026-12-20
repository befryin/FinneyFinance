import net from "net";
import dns from "dns/promises";

const PRIVATE_BLOCKLIST = new net.BlockList();
// IPv4 private, loopback, link-local, CGNAT, multicast, reserved
PRIVATE_BLOCKLIST.addSubnet("0.0.0.0", 8, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("10.0.0.0", 8, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("100.64.0.0", 10, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("127.0.0.0", 8, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("169.254.0.0", 16, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("172.16.0.0", 12, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("192.0.0.0", 24, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("192.0.2.0", 24, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("192.168.0.0", 16, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("198.18.0.0", 15, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("224.0.0.0", 4, "ipv4");
PRIVATE_BLOCKLIST.addSubnet("240.0.0.0", 4, "ipv4");
// IPv6 unspecified, loopback, unique-local, link-local, multicast, NAT64, documentation
PRIVATE_BLOCKLIST.addAddress("::", "ipv6");
PRIVATE_BLOCKLIST.addAddress("::1", "ipv6");
PRIVATE_BLOCKLIST.addSubnet("fc00::", 7, "ipv6");
PRIVATE_BLOCKLIST.addSubnet("fe80::", 10, "ipv6");
PRIVATE_BLOCKLIST.addSubnet("ff00::", 8, "ipv6");
PRIVATE_BLOCKLIST.addSubnet("64:ff9b::", 96, "ipv6");
PRIVATE_BLOCKLIST.addSubnet("100::", 64, "ipv6");
PRIVATE_BLOCKLIST.addSubnet("2001:db8::", 32, "ipv6");

/**
 * Extracts embedded IPv4 from IPv4-mapped IPv6 addresses in both dotted-decimal
 * (::ffff:127.0.0.1) and WHATWG URL hex-normalized (::ffff:7f00:1) forms.
 */
function extractMappedIpv4(ipv6: string): string | null {
  const lower = ipv6.toLowerCase();
  const dotted = lower.match(/^(?:0*:)*ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dotted && net.isIPv4(dotted[1]!)) {
    return dotted[1]!;
  }
  const hex = lower.match(/^(?:0*:)*ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1]!, 16);
    const lo = parseInt(hex[2]!, 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

export function isPrivateIpAddress(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const kind = net.isIP(clean);
  if (kind === 4) {
    return PRIVATE_BLOCKLIST.check(clean, "ipv4");
  }
  if (kind === 6) {
    const mappedV4 = extractMappedIpv4(clean);
    if (mappedV4) {
      return PRIVATE_BLOCKLIST.check(mappedV4, "ipv4");
    }
    return PRIVATE_BLOCKLIST.check(clean, "ipv6");
  }
  return true;
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain") ||
    host === "metadata.google.internal" ||
    host === "metadata"
  ) {
    return true;
  }

  if (net.isIP(host) !== 0) {
    return isPrivateIpAddress(host);
  }

  if (!host.includes(".")) {
    return true;
  }

  return false;
}

export async function assertSafeExternalUrl(
  urlStr: string,
  allowedDomains?: Set<string>,
): Promise<URL> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || isPrivateOrLocalHost(host)) {
    throw new Error(`Blocked private or local host: ${parsed.hostname}`);
  }

  if (allowedDomains && allowedDomains.size > 0) {
    let matched = false;
    for (const allowedDomain of allowedDomains) {
      if (host === allowedDomain || host.endsWith("." + allowedDomain)) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      throw new Error(`Host '${parsed.hostname}' is not in the allowed domains list`);
    }
  }

  if (net.isIP(host) === 0) {
    const addresses = await dns.lookup(host, { all: true });
    if (!addresses || addresses.length === 0) {
      throw new Error(`DNS resolution returned no addresses for '${host}'`);
    }
    for (const entry of addresses) {
      if (isPrivateIpAddress(entry.address)) {
        throw new Error(`Host '${parsed.hostname}' resolved to a blocked private IP address`);
      }
    }
  }

  return parsed;
}

export interface SafeFetchOptions extends Omit<RequestInit, "redirect"> {
  maxRedirects?: number;
  timeoutMs?: number;
  allowedDomains?: Set<string>;
}

export async function safeFetch(
  urlStr: string,
  options: SafeFetchOptions = {},
): Promise<Response> {
  const { maxRedirects = 3, timeoutMs = 15000, allowedDomains, signal, ...fetchInit } = options;
  let currentUrl = await assertSafeExternalUrl(urlStr, allowedDomains);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

    const resp = await fetch(currentUrl.toString(), {
      ...fetchInit,
      redirect: "manual",
      signal: combinedSignal,
    });

    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const location = resp.headers.get("location");
      if (!location) {
        throw new Error("Redirect without Location header");
      }
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await assertSafeExternalUrl(nextUrl.toString(), allowedDomains);
      continue;
    }

    return resp;
  }

  throw new Error("Too many redirects");
}
