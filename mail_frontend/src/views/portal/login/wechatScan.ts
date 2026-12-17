import authAPI from '@/api/auth'

type ScanResult =
  | { status: 'success'; token: string }
  | { status: 'choose' | 'expired' | 'cancelled' }
  | { status: 'error'; message?: string }

export function waitForWechatScan(
  state: string,
  expiresAt: number,
  signal: AbortSignal,
  reconnecting: (value: boolean) => void
): Promise<ScanResult> {
  return new Promise(resolve => {
    let nextCheck: number | undefined
    let inFlight = false
    let stopped = false
    let retryDelay = 0

    // 到期独立于查询请求，即使请求挂起也能结束本轮扫码。
    const expiry = window.setTimeout(() => finish({ status: 'expired' }), expiresAt - Date.now())
    function finish(result: ScanResult) {
      stopped = true
      window.clearTimeout(expiry)
      window.clearTimeout(nextCheck)
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('online', check)
      signal.removeEventListener('abort', cancel)
      resolve(result)
    }
    function cancel() {
      finish({ status: 'cancelled' })
    }
    function schedule() {
      window.clearTimeout(nextCheck)
      const delay = Math.max(retryDelay, document.hidden ? 5000 : 2000)
      if (Date.now() + delay < expiresAt) nextCheck = window.setTimeout(check, delay)
    }
    function visibilityChanged() {
      if (!document.hidden) void check()
      else if (!inFlight) schedule()
    }
    async function check() {
      if (stopped) return
      if (Date.now() >= expiresAt) return finish({ status: 'expired' })
      if (inFlight) return
      window.clearTimeout(nextCheck)
      inFlight = true
      try {
        const result: any = await authAPI.pollWechatMiniappLogin(state, signal)
        if (stopped) return
        if (Date.now() >= expiresAt) return finish({ status: 'expired' })
        if (result.code !== 0) return finish({ status: 'error', message: result.message })
        const data = result.data
        if (data?.status === 'choose') return finish({ status: 'choose' })
        if (data?.status === 'success' && data.access_token) {
          return finish({ status: 'success', token: data.access_token })
        }
        if (data?.status !== 'pending') return finish({ status: 'error', message: data?.message })
        retryDelay = 0
      } catch (err: any) {
        if (stopped) return
        if (Date.now() >= expiresAt) return finish({ status: 'expired' })
        const status = err.response?.status
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          return finish({ status: 'error', message: err.response.data?.message })
        }
        retryDelay = Math.min(8000, retryDelay ? retryDelay * 2 : 2000)
      } finally {
        inFlight = false
      }
      reconnecting(retryDelay > 0)
      schedule()
    }

    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('online', check)
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    else void check()
  })
}
