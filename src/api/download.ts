export function downloadJson(data: unknown, filename: string) {
  const safeName = filename.replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 100) || 'travel-director-export'
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = safeName.endsWith('.json') ? safeName : `${safeName}.json`
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
