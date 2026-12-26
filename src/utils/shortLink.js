// Only call after the user opts in. The complete public link goes to TinyURL,
// including any fragment that would normally stay inside the browser.
export async function shortenWithTinyUrl(url, signal) {
  const response = await fetch('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(url), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
  })
  const short = (await response.text()).trim()
  if (!response.ok || !/^https:\/\/tinyurl\.com\/[a-z0-9_-]+$/i.test(short)) throw new Error('Invalid short link')
  return short
}
