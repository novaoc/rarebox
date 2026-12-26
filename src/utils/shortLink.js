// Short links are opt-in. Only call after disclosing that da.gd receives the full URL.
async function request(path, signal) {
  const timeout = AbortSignal.timeout(8000)
  const response = await fetch('https://da.gd/' + path, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error('Short link request failed')
  return (await response.text()).trim()
}

export async function dagdShorten(url, signal) {
  const text = await request('shorten?url=' + encodeURIComponent(url), signal)
  if (!text.startsWith('https://da.gd/')) throw new Error('shorten failed')
  return text.slice('https://da.gd/'.length)
}

export async function dagdResolve(code, signal) {
  const text = await request('coshorten/' + encodeURIComponent(code), signal)
  if (!/^https?:\/\//.test(text)) throw new Error('resolve failed')
  return text
}

// Compare the complete target, including every character of the packed deck.
// Never navigate to the provider's response or show a truncated destination.
export async function verifiedShortLink(url, signal) {
  const code = await dagdShorten(url, signal)
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(code) || await dagdResolve(code, signal) !== url) {
    throw new Error('Short link destination mismatch')
  }
  return 'https://da.gd/' + code
}
