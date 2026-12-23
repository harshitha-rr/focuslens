// The face library tries to send usage logs to Google. Page security policies do not cover
// workers, so block every outside request here too. Must be imported before the library.
const same = (u: string) => { try { const x = new URL(u, self.location.href); return x.origin === self.location.origin || x.protocol === 'blob:' || x.protocol === 'data:' } catch { return false } }
const realFetch = self.fetch.bind(self)
self.fetch = (input, init) => same(input instanceof Request ? input.url : String(input)) ? realFetch(input, init) : Promise.reject(new TypeError('Blocked: outside connection'))
const open = XMLHttpRequest.prototype.open
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) {
  if (!same(String(url))) throw new DOMException('Blocked: outside connection', 'SecurityError')
  return (open as any).call(this, method, url, ...rest)
} as any
for (const k of ['WebSocket', 'WebTransport', 'EventSource']) (self as any)[k] = undefined
export {}
