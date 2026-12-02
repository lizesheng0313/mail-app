import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { generateCoffeeCopy } from './coffeeCopy'

vi.mock('@/services/api', () => ({ getApiBaseURL: () => '/mail-api/v1' }))

const first = { headline: '老板，给忙碌按个暂停', body: '出去走走，让一杯咖啡陪你透口气。' }
const second = { headline: '忙归忙，咖啡别忘', body: '离开屏幕一会儿，去街角闻闻咖啡香。' }

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

it('calls the API on every visit and sends the previous copy only to prevent repeats', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ code: 0, data: first }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ code: 0, data: second }) })
  vi.stubGlobal('fetch', fetch)
  expect(await generateCoffeeCopy()).toEqual(first)
  expect(await generateCoffeeCopy()).toEqual(second)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[0][1].method).toBe('POST')
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({})
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ previous: first })
})

it('still requests new copy when browser storage is unavailable', async () => {
  const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage blocked') })
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ code: 0, data: first }) })
  vi.stubGlobal('fetch', fetch)
  try {
    expect(await generateCoffeeCopy()).toEqual(first)
    expect(fetch).toHaveBeenCalledTimes(1)
  } finally {
    storage.mockRestore()
  }
})
