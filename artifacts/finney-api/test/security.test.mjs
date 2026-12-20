import assert from 'node:assert/strict';
import net from 'node:net';
import {
  isPrivateIpAddress,
  isPrivateOrLocalHost,
  assertSafeExternalUrl,
} from '../src/lib/ssrf.ts';
import { toSafeHttpUrl } from '../../finney-core/src/lib/urlUtils.ts';
import { evaluateSafeMathExpression } from '../../finney-core/src/lib/mathEval.ts';
import { sanitizeCsvCell, parseDate } from '../../finney-core/src/lib/csvUtils.ts';

console.log('--- Starting Production Security, SSRF, XSS, MathEval & CSV Tests ---');

// 1. Production SSRF guards (IPv4, IPv6, hex IPv4-mapped IPv6, internal Docker hostnames, metadata IPs)
{
  assert.equal(isPrivateIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('10.0.0.1'), true);
  assert.equal(isPrivateIpAddress('172.16.0.5'), true);
  assert.equal(isPrivateIpAddress('192.168.1.10'), true);
  assert.equal(isPrivateIpAddress('169.254.169.254'), true);
  assert.equal(isPrivateIpAddress('100.64.0.1'), true);
  assert.equal(isPrivateIpAddress('::1'), true);
  assert.equal(isPrivateIpAddress('fc00::1'), true);
  assert.equal(isPrivateIpAddress('fe80::1'), true);
  // WHATWG URL normalized hex IPv4-mapped IPv6 bypasses
  assert.equal(isPrivateIpAddress('::ffff:7f00:1'), true);
  assert.equal(isPrivateIpAddress('::ffff:a9fe:a9fe'), true);
  assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('8.8.8.8'), false);
  assert.equal(isPrivateIpAddress('1.1.1.1'), false);

  assert.equal(isPrivateOrLocalHost('localhost'), true);
  assert.equal(isPrivateOrLocalHost('finney-api'), true, 'Single-label internal Docker hostname must be blocked');
  assert.equal(isPrivateOrLocalHost('metadata.google.internal'), true);
  assert.equal(isPrivateOrLocalHost('[::ffff:7f00:1]'), true);
  assert.equal(isPrivateOrLocalHost('feeds.a.dj.com'), false);

  await assert.rejects(
    () => assertSafeExternalUrl('http://[::ffff:127.0.0.1]:3030/api/healthz'),
    /Blocked private or local host/,
  );
  await assert.rejects(
    () => assertSafeExternalUrl('http://169.254.169.254/latest/meta-data/'),
    /Blocked private or local host/,
  );
  await assert.rejects(
    () => assertSafeExternalUrl('http://finney-api:3030/api/db/users'),
    /Blocked private or local host/,
  );
  await assert.rejects(
    () => assertSafeExternalUrl('file:///etc/passwd'),
    /Unsupported URL protocol/,
  );
  await assert.rejects(
    () => assertSafeExternalUrl('https://evil.com/x.csv', new Set(['vanguard.com'])),
    /allowed domains/,
  );

  // CORS net.isIPv4 prefix bypass verification
  assert.equal(net.isIPv4('10.attacker.com'), false);
  assert.equal(net.isIPv4('192.168.evil.org'), false);
  assert.equal(net.isIPv4('192.168.1.42'), true);
  console.log('✓ Production SSRF & CORS IPv4 guards passed');
}

// 2. URL Sanitization (XSS prevention)
{
  assert.equal(toSafeHttpUrl('https://example.com/path?a=1'), 'https://example.com/path?a=1');
  assert.equal(toSafeHttpUrl('http://192.168.1.50:7575'), 'http://192.168.1.50:7575/');
  assert.equal(toSafeHttpUrl('javascript:alert(1)'), null);
  assert.equal(toSafeHttpUrl('  JaVaScRiPt:alert(document.cookie)  '), null);
  assert.equal(toSafeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(toSafeHttpUrl('vbscript:msgbox(1)'), null);
  assert.equal(toSafeHttpUrl('file:///etc/passwd'), null);
  assert.equal(toSafeHttpUrl(''), null);
  assert.equal(toSafeHttpUrl(null), null);
  console.log('✓ toSafeHttpUrl XSS checks passed');
}

// 3. CSP-safe MathInput arithmetic parser
{
  assert.equal(evaluateSafeMathExpression('10 + 5 * 2'), 20);
  assert.equal(evaluateSafeMathExpression('(10 + 5) * 2 / 3'), 10);
  assert.equal(evaluateSafeMathExpression('-12.5 + 2.5'), -10);
  assert.equal(evaluateSafeMathExpression('1 / 0'), null);
  assert.equal(evaluateSafeMathExpression('constructor.constructor("return process")()'), null);
  assert.equal(evaluateSafeMathExpression('alert(1)'), null);
  assert.equal(evaluateSafeMathExpression('(10 + 5'), null);
  console.log('✓ CSP-safe MathInput evaluator checks passed');
}

// 4. CSV Formula Injection neutralization & strict calendar parseDate
{
  assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('-2+3+cmd|" /C calc"!A0'), "'-2+3+cmd|\" /C calc\"!A0");
  assert.equal(sanitizeCsvCell('@SUM(1+1)'), "'@SUM(1+1)");
  assert.equal(sanitizeCsvCell('\t=1+1'), "'\t=1+1");
  assert.equal(sanitizeCsvCell(-45.5), -45.5);
  assert.equal(sanitizeCsvCell('-45.50'), '-45.50');
  assert.equal(sanitizeCsvCell('Starbucks Coffee'), 'Starbucks Coffee');

  assert.equal(parseDate('2025-02-28'), '2025-02-28');
  assert.equal(parseDate('2025-02-31'), null);
  assert.equal(parseDate('2024-02-29'), '2024-02-29');
  assert.equal(parseDate('2025-02-29'), null);
  assert.equal(parseDate('25/12/2025'), '2025-12-25');
  console.log('✓ CSV injection neutralization & strict calendar parseDate checks passed');
}

console.log('--- ALL PRODUCTION SECURITY & UTILITY TESTS PASSED SUCCESSFULLY ---');
