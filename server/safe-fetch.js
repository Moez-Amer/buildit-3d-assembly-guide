// Fetches one public web page, carefully. The address comes from a web search or from a page, so it is not trusted:
//   - http(s) on the normal ports only, a host name (no IP address), no user:password@
//   - every address the name resolves to must be public, and the connection goes to exactly the address that was checked
//     (a name that answers differently the second time gains nothing); each redirect is checked again from the start
//   - limits on time, size (after unpacking) and redirects; HTML and plain text only; no cookies, no scripts run
//   - robots.txt is read first and obeyed, and a site that answers "no" (401, 403, 429, ...) is left alone
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';

// a neutral name: outside sites learn nothing about who asks
const AGENT = 'furniture-finish-lookup';
const HEADERS = { 'user-agent': `Mozilla/5.0 (compatible; ${AGENT}/1.0)`, accept: 'text/html,application/xhtml+xml,text/plain;q=0.8', 'accept-language': 'en,de;q=0.8', 'accept-encoding': 'gzip, deflate, br' };
export class FetchRefused extends Error {}
const refuse = why => { throw new FetchRefused(why); };

const blocked = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(a, n, 'ipv4');
const global6 = new net.BlockList(); global6.addSubnet('2000::', 3, 'ipv6'); // the only range in public use
for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(a, n, 'ipv6');
/** Is this IP address on the public internet? (no loopback, private, link-local, tunnel, test or multicast range) */
export function isPublicIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, 'ipv4');
  return v === 6 && global6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
}
/** The address as a URL if it may be asked for at all, else throws FetchRefused. */
export function checkUrl(input) {
  let u; try { u = new URL(input); } catch { refuse('not a web address'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') refuse('not http or https');
  if (u.username || u.password) refuse('a password in the address');
  if (u.port) refuse('an unusual port');
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (net.isIP(h.replace(/^\[|\]$/g, '')) || !h.includes('.')) refuse('not a public host name');
  if (/\.(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|onion|arpa)$/.test(h)) refuse('not a public host name');
  u.hash = '';
  return u;
}
async function publicAddress(host, resolve) {
  let all; try { all = await resolve(host); } catch { refuse('the host name was not found'); }
  if (!all.length || all.some(a => !isPublicIp(a.address))) refuse('the host name leads to a private address');
  return all[0];
}
// one request to the checked address, without redirects: { status, headers, body }
function request(u, address, { maxBytes, signal }) {
  return new Promise((ok, bad) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'GET', headers: HEADERS, agent: false, signal,
      lookup: (_h, o, cb) => (o?.all ? cb(null, [address]) : cb(null, address.address, address.family)) }, res => {
      const fail = e => { req.destroy(); bad(e); };
      if (Number(res.headers['content-length']) > maxBytes) return fail(new FetchRefused('the page is too big'));
      const enc = String(res.headers['content-encoding'] || '').toLowerCase(), un = { gzip: zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[enc];
      if (enc && enc !== 'identity' && !un) return fail(new FetchRefused('an unknown packing'));
      const out = un ? res.pipe(un()) : res, chunks = [];
      let n = 0;
      out.on('data', c => { n += c.length; if (n > maxBytes) fail(new FetchRefused('the page is too big')); else chunks.push(c); });
      out.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      out.on('error', bad); res.on('error', bad);
    });
    req.on('error', bad); req.end();
  });
}

// ---- robots.txt (RFC 9309): the group for our name, else "*"; the longest matching rule wins, "allow" on a tie
export function robotsAllow(text, path, agent = AGENT) {
  const groups = []; let g = null, open = false;
  for (const line of String(text).slice(0, 500000).split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === 'user-agent') { if (!open) { g = { names: [], rules: [] }; groups.push(g); open = true; } g.names.push(v.toLowerCase()); }
    else if ((k === 'allow' || k === 'disallow')) { open = false; if (g && v) g.rules.push([k === 'allow', v]); }
  }
  const own = groups.filter(x => x.names.some(n => n !== '*' && n && agent.toLowerCase().includes(n)));
  const rules = (own.length ? own : groups.filter(x => x.names.includes('*'))).flatMap(x => x.rules);
  let best = [-1, true];
  for (const [allow, pat] of rules) if (matches(pat, path) && (pat.length > best[0] || (pat.length === best[0] && allow))) best = [pat.length, allow];
  return best[1];
}
// "*" = anything, "$" = the end. Step by step, not as a regular expression: a pattern from outside cannot make it slow.
function matches(pattern, path) {
  const end = pattern.endsWith('$'), parts = (end ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  if (parts.length === 1) return !end || at === path.length;
  for (const p of parts.slice(1, -1)) { const i = path.indexOf(p, at); if (i < 0) return false; at = i + p.length; }
  const last = parts.at(-1);
  return end ? path.length - last.length >= at && path.endsWith(last) : path.indexOf(last, at) >= 0;
}

/** A page getter for one lookup: get(url) → { url (final), html }, or throws FetchRefused with the reason.
 *  resolve/ask can be replaced in tests. */
export function pageGetter({ timeoutMs = 12000, maxBytes = 5e6, maxRedirects = 4, signal, resolve = h => dns.lookup(h, { all: true }), ask = request } = {}) {
  const robots = new Map(), closed = new Set();
  const once = async (u, stop, bytes) => ask(u, await publicAddress(u.hostname, resolve), { maxBytes: bytes, signal: stop });
  async function follow(start, stop, bytes, before = async () => {}) {
    let u = checkUrl(start);
    for (let i = 0; ; i++) {
      await before(u);
      const r = await once(u, stop, bytes);
      if (![301, 302, 303, 307, 308].includes(r.status) || !r.headers.location) return { ...r, url: u };
      if (i >= maxRedirects) refuse('too many redirects');
      const next = checkUrl(new URL(r.headers.location, u).href);
      if (u.protocol === 'https:' && next.protocol === 'http:') refuse('a redirect to an unprotected page');
      u = next;
    }
  }
  async function allowed(u, stop) {
    if (closed.has(u.host)) refuse('the site does not want automatic visits');
    if (!robots.has(u.origin)) robots.set(u.origin, follow(`${u.origin}/robots.txt`, stop, 1e6).then(r => {
      if (r.status >= 200 && r.status < 300) return r.body;
      if (r.status === 404 || r.status === 410) return ''; // no rules
      closed.add(u.host); return null; // blocked, or the rules cannot be read: leave the site alone
    }));
    const text = await robots.get(u.origin);
    if (text == null) refuse('the site does not want automatic visits');
    if (!robotsAllow(text, u.pathname + u.search)) refuse("the site's robots.txt does not allow this page");
  }
  return async function get(url) {
    const stop = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
    try {
      const r = await follow(url, stop, maxBytes, u => allowed(u, stop));
      if ([401, 403, 407, 429, 451, 503].includes(r.status)) { closed.add(r.url.host); refuse(`the site said no (${r.status})`); }
      if (r.status !== 200) refuse(`the page was not there (${r.status})`);
      if (!/^\s*(text\/html|application\/xhtml\+xml)/i.test(r.headers['content-type'] || '')) refuse('not a web page');
      // a site can reserve its pages against automatic reading (TDM Reservation Protocol, "noai")
      const said = `${r.headers['x-robots-tag'] || ''} ${[...r.body.slice(0, 300000).matchAll(/<meta[^>]{0,300}name=["']?(?:robots|tdm-reservation)["'\s][^>]{0,300}>/gi)].map(m => m[0]).join(' ')}`;
      if (String(r.headers['tdm-reservation'] || '').trim() === '1' || /\bnoai\b/i.test(said) || /tdm-reservation[^>]*content=["']?1\b/i.test(said)) refuse('the site reserves its pages against automatic reading');
      return { url: r.url.href, html: r.body };
    } catch (e) {
      if (e instanceof FetchRefused) throw e;
      if (signal?.aborted) throw e;
      throw new FetchRefused(stop.aborted ? 'the site took too long' : `could not be read (${e.code || e.name})`);
    }
  };
}
