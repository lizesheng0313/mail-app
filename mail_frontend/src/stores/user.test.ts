import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authAPI } from '@/api/auth'
import { mailboxAPI } from '@/api/mailbox'
import { userAPI } from '@/api/user'
import { getStoredGuestClaimTokens, upsertStoredGuestMailbox } from '@/utils/guestMailboxes'
import { useMailboxStore } from './auth'
import { useUserStore } from './user'
import { readPasswordCooldown, savePasswordCooldown } from '@/services/passwordCooldown'

vi.mock('@/services/productAnalytics', () => ({ trackProductEvent: vi.fn() }))

describe('guest mailboxes after login', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    setActivePinia(createPinia())
    vi.spyOn(userAPI, 'getProfile').mockResolvedValue({ code: 0, data: { id: 42 } } as any)
  })

  it('claims only this visitor’s stored mailboxes into the signed-in account', async () => {
    upsertStoredGuestMailbox({ id: 7, email: 'mine@example.test', claim_token: 'mine-token' })
    const otherVisitorId = 'b'.repeat(64)
    localStorage.setItem(`guest_mailboxes_v1:${otherVisitorId}`, JSON.stringify([
      { id: 8, email: 'other@example.test', claim_token: 'other-token' },
    ]))
    const login = vi.spyOn(authAPI, 'login').mockResolvedValue({
      code: 0,
      data: { user: { id: 42 }, access_token: 'account-token' },
    } as any)
    const claim = vi.spyOn(mailboxAPI, 'claimGuestMailboxes').mockResolvedValue({
      code: 0,
      data: { claimed_count: 1, mailboxes: [{ id: 7, email: 'mine@example.test' }] },
    } as any)

    const user = useUserStore()
    const mailboxes = useMailboxStore()
    mailboxes.restoreGuestMailboxes()
    expect((await user.login('user@example.test', 'password')).success).toBe(true)
    expect(login).toHaveBeenCalledWith('user@example.test', 'password')
    expect(claim).toHaveBeenCalledWith(['mine-token'])
    expect(user.isAuthenticated).toBe(true)
    expect(mailboxes.guestMailboxes).toEqual([])
    expect(getStoredGuestClaimTokens()).toEqual([])
    expect(localStorage.getItem(`guest_mailboxes_v1:${otherVisitorId}`)).toContain('other-token')
  })

  it('loads email reach visibility immediately after password login and clears it on logout', async () => {
    vi.spyOn(authAPI, 'login').mockResolvedValue({
      code: 0, data: { user: { id: 42 }, access_token: 'account-token' }
    } as any)
    vi.mocked(userAPI.getProfile).mockResolvedValue({
      code: 0, data: { id: 42, email_reach_visible: true }
    } as any)
    const user = useUserStore()
    expect((await user.login('user@example.test', 'password')).success).toBe(true)
    expect(user.user?.email_reach_visible).toBe(true)
    expect(userAPI.getProfile).toHaveBeenCalledWith({})
    user.logout()
    expect(user.user).toBeNull()
  })
})

describe('password cooldown metadata and recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    setActivePinia(createPinia())
  })

  it('passes the cooldown from both business failures and HTTP 429 to the login page', async () => {
    const login = vi.spyOn(authAPI, 'login').mockResolvedValueOnce({
      code: 1, message: '密码错误', data: { retry_after_seconds: 30 }
    } as any).mockRejectedValueOnce({
      response: { status: 429, data: { code: 1, message: '登录暂受限', data: { retry_after_seconds: 20 } } }
    })
    const user = useUserStore()
    expect((await user.login('member@example.com', 'wrong')).retryAfterSeconds).toBe(30)
    expect((await user.login('member@example.com', 'wrong')).retryAfterSeconds).toBe(20)
    expect(login).toHaveBeenCalledTimes(2)
  })

  it('clears only the recovered account cooldown after a verified password reset', async () => {
    savePasswordCooldown('member@example.com', 300)
    savePasswordCooldown('other@example.com', 300)
    vi.spyOn(authAPI, 'resetPassword').mockResolvedValue({ code: 0 } as any)
    expect((await useUserStore().resetPassword(' Member@EXAMPLE.com ', 'verified', 'new-password')).success).toBe(true)
    expect(readPasswordCooldown('member@example.com')).toBe(0)
    expect(readPasswordCooldown('other@example.com')).toBeGreaterThan(Date.now())
  })
})
