import { mount, flushPromises } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import AutoDns from './AutoDns.vue'

const call = vi.hoisted(() => vi.fn())
vi.mock('@/api/hostedDomain', () => ({ hostedDomainAPI: { autoDns: call } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
const domain = { id: 19, domain_name: 'shop.example.org' }
const records = [
  { type: 'TXT', host: '_fm.shop', value: 'proof', current: [], status: 'missing' },
  { type: 'MX', host: 'shop', value: 'mail.example.org', current: ['old.example.org'], status: 'conflict' }
]
const plan = { code: 0, data: { domain: domain.domain_name, records, confirmation: 'signed' } }
const setup = async () => {
  const w = mount(AutoDns, { props: { domain, verifying: false } })
  await w.get('[data-auto-dns=toggle]').trigger('click')
  await w.get('input[type=text]').setValue('key')
  await w.get('input[type=password]').setValue('secret')
  return w
}

beforeEach(() => call.mockReset())

it('uses the saved account grant without reading or resending a key', async () => {
  const w = mount(AutoDns, { props: { domain, verifying: false, saved: ['cloudflare'] } })
  call.mockResolvedValueOnce(plan)
  await w.get('[data-auto-dns=toggle]').trigger('click')
  expect(w.find('input[type=password]').exists()).toBe(false)
  await w.get('[data-auto-dns=submit]').trigger('click')
  await flushPromises()
  expect(call.mock.calls[0][1]).toEqual({ provider: 'cloudflare', use_saved: true })
  await w.setProps({ saved: [] })
  expect(w.find('input[type=password]').exists()).toBe(true)
  expect(w.find('input[value=TXT]').exists()).toBe(false)
  w.unmount()
})

it('only submits selected additions after confirmation; verification happens after a write', async () => {
  const w = await setup()
  call.mockResolvedValueOnce(plan).mockResolvedValueOnce({ code: 0, data: {
    domain: domain.domain_name, records: [{ ...records[0], status: 'added' }, records[1]]
  } })
  const submit = () => w.get('[data-auto-dns=submit]').trigger('click')
  await submit()
  await flushPromises()
  expect(call.mock.calls[0][1]).toEqual({ provider: 'aliyun', access_key: 'key', secret: 'secret' })
  expect(w.emitted('verify')).toBeUndefined()
  expect(w.get('input[value=MX]').attributes('disabled')).toBeDefined()
  await w.get('input[value=TXT]').setValue(false)
  expect(w.get('[data-auto-dns=submit]').attributes('disabled')).toBeDefined()
  await w.get('input[value=TXT]').setValue(true)
  await submit()
  await flushPromises()
  expect(call.mock.calls[1][1].selected).toEqual(['TXT'])
  expect(call.mock.calls[1][1].confirmation).toBe('signed')
  expect(w.emitted('verify')).toEqual([[19]])
  expect(w.text()).toContain('autoDns.added')
  expect(w.html()).not.toContain('secret')
  w.unmount()
})

it('switching providers clears keys; a late response from a previous domain is ignored', async () => {
  const w = await setup()
  await w.get('[data-provider=cloudflare]').trigger('click')
  expect(w.find('input[type=text]').exists()).toBe(false)
  expect((w.get('input[type=password]').element as HTMLInputElement).value).toBe('')
  let resolve!: (data: unknown) => void
  call.mockReturnValue(new Promise(done => { resolve = done }))
  await w.get('input[type=password]').setValue('api-token')
  await w.get('[data-auto-dns=submit]').trigger('click')
  await w.setProps({ domain: { id: 20, domain_name: 'new.example.org' } })
  expect(call.mock.calls[0][2].aborted).toBe(true)
  resolve(plan)
  await flushPromises()
  expect(w.text()).not.toContain('old.example.org')
  expect(w.emitted('verify')).toBeUndefined()
  w.unmount()
})
