import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  dnsGrants: vi.fn(), saveDnsGrant: vi.fn(), revokeDnsGrant: vi.fn(), createDomain: vi.fn(),
  listDomains: vi.fn(),
  getDomainDetail: vi.fn(),
  refreshDns: vi.fn(),
  diagnoseDns: vi.fn(),
  getSharedEarningsSummary: vi.fn(),
  getPreference: vi.fn()
}))
vi.mock('@/api/hostedDomain', () => ({ hostedDomainAPI: mocks }))
vi.mock('@/api/notification', () => ({
  getSharedEarningsNoticePreference: mocks.getPreference,
  setSharedEarningsNoticePreference: vi.fn()
}))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({
    t: (key: string, params?: Record<string, string>) =>
      params ? `${key}:${Object.values(params).join(':')}` : key
  })
}))

import Page from './index.vue'

const domain = { id: 374, domain_name: 'lizhongzzzz.eu.cc', status: 'pending' }
const detail = {
  domain,
  dns_zone: domain.domain_name,
  dns_instructions: [
    {
      record_type: 'TXT',
      record_host: '_fm_verify',
      configuration_host: '_fm_verify',
      record_name: '_fm_verify.' + domain.domain_name,
      record_value: 'fmv-test',
      status: 'not_found',
      check_message: '未查询到记录；查询源：权威 NS、公共 DNS'
    },
    {
      record_type: 'MX',
      record_host: '@',
      configuration_host: '@',
      record_name: domain.domain_name,
      record_value: 'mx.zjkdongao.cn',
      priority: 10,
      status: 'invalid'
    }
  ]
}
const diagnostic = {
  domain_name: domain.domain_name,
  dns_zone: domain.domain_name,
  source: 'ai',
  summary: '域名前缀重复了',
  records: [
    {
      id: 0,
      record_type: 'TXT',
      record_host: '_fm_verify',
      record_name: '_fm_verify.' + domain.domain_name,
      record_value: 'fmv-test',
      status: 'wrong_host',
      explanation: '把主机记录改成 _fm_verify',
      misplaced_records: [
        {
          record_name: '_fm_verify.lizhongzzzz.' + domain.domain_name,
          record_host: '_fm_verify.lizhongzzzz'
        }
      ]
    },
    {
      id: 1,
      record_type: 'MX',
      record_host: '@',
      record_name: domain.domain_name,
      record_value: 'mx.zjkdongao.cn',
      priority: 10,
      status: 'mismatch',
      explanation: '把主机记录改成 @',
      misplaced_records: []
    }
  ],
  next_step: '保存后等待缓存刷新，再验证。'
}

const mountPage = () =>
  mount(Page, {
    global: {
      stubs: {
        AdminDataTable: {
          template:
            '<div><slot name="header"/><table><thead><slot name="thead"/></thead><tbody><slot name="tbody"/></tbody></table></div>'
        },
        ActionButton: {
          props: ['tooltip'],
          template: '<button :aria-label="tooltip" @click="$emit(\'click\')">{{ tooltip }}</button>'
        },
        BaseModal: {
          name: 'BaseModal',
          props: ['modelValue'],
          template:
            '<div v-if="modelValue" role="dialog"><button aria-label="close" @click="$emit(\'close\')">close</button><slot/></div>'
        },
        Dialog: { props: ['open'], template: '<div v-if="open" role="dialog"><slot/></div>' },
        DialogPanel: { template: '<div><slot/></div>' },
        DialogTitle: { template: '<h2><slot/></h2>' },
        BaseInput: { props: ['modelValue', 'size'], template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />' },
        ConfirmDialog: true,
        CatchAllSettingCard: true
      }
    }
  })

const openDetails = async (wrapper: ReturnType<typeof mountPage>) => {
  await wrapper.get('button[aria-label="domainsPage.detail"]').trigger('click')
  await flushPromises()
}
const openAndVerify = async (wrapper: ReturnType<typeof mountPage>) => {
  await openDetails(wrapper)
  await wrapper
    .findAll('button')
    .find((button) => button.text() === '立即验证DNS')!
    .trigger('click')
  await flushPromises()
}
const deferred = () => {
  let resolve!: (value: any) => void
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const dnsRows = (wrapper: ReturnType<typeof mountPage>) =>
  wrapper.get('[role="dialog"] table').findAll('tbody tr')
const statusText = (wrapper: ReturnType<typeof mountPage>, index: number) =>
  dnsRows(wrapper)[index].findAll('td')[4].text()
const adviceText = (wrapper: ReturnType<typeof mountPage>, index: number) =>
  dnsRows(wrapper)[index].findAll('td')[5].text()
const verifiedDetail = {
  ...detail,
  domain: { ...domain, status: 'verified' },
  dns_instructions: detail.dns_instructions.map((record) => ({ ...record, status: 'valid' }))
}

describe('DNS verification advice', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.dnsGrants.mockResolvedValue({ code: 0, data: { items: [] } })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) }
    })
    mocks.listDomains.mockResolvedValue({
      code: 0,
      data: { items: [domain], pagination: { page: 1, limit: 20, total: 1, pages: 1 } }
    })
    mocks.getDomainDetail.mockResolvedValue({ code: 0, data: detail })
    mocks.refreshDns.mockResolvedValue({ code: 0, data: detail })
    mocks.diagnoseDns.mockResolvedValue({ code: 0, data: diagnostic })
    mocks.getSharedEarningsSummary.mockResolvedValue({ code: 0, data: {} })
    mocks.getPreference.mockResolvedValue({ code: 0, data: { enabled: true } })
  })

  it('exposes domain guide targets on the toolbar, status column and pending details', async () => {
    const wrapper = mountPage()
    try {
      await flushPromises()
      for (const [key, label] of [['domainAdd', 'domainsPage.addDomain'], ['domainGrants', 'autoDns.grants']]) {
        const button = wrapper.get(`button[data-guide="${key}"]`)
        expect(button.text()).toBe(label)
        expect(button.find('svg, .sr-only').exists()).toBe(false)
      }
      expect(wrapper.get('[data-guide="domainDetail"]').attributes('aria-label')).toBe('domainsPage.detail')
      expect(wrapper.get('[data-guide="domainVerify"]').text()).toBe('domainsPage.status')
      expect(wrapper.find('[data-guide="domainEarnings"] [role="switch"]').exists()).toBe(true)
      expect(mocks.refreshDns).not.toHaveBeenCalled()
    } finally { wrapper.unmount() }
  })

  it('saves a DNS grant separately, defaults new domains to automatic DNS and verifies the result', async () => {
    mocks.saveDnsGrant.mockResolvedValue({ code: 0 })
    mocks.revokeDnsGrant.mockResolvedValue({ code: 0 })
    mocks.createDomain.mockResolvedValue({ code: 0, data: { ...detail, auto_dns: {
      status: 'added', provider: 'cloudflare', records: { TXT: 'added', MX: 'exists' }
    } } })
    mocks.refreshDns.mockResolvedValue({ code: 0, data: verifiedDetail })
    const w = mountPage()
    await flushPromises()
    const button = (label: string) => w.findAll('button').find(b => b.text() === label)!
    await button('domainsPage.addDomain').trigger('click')
    expect(w.get('[data-auto-create]').attributes('disabled')).toBeDefined()
    await button('autoDns.grants').trigger('click')
    await w.get('[data-edit=cloudflare]').trigger('click')
    await w.get('input[type=password]').setValue('test-api-token')
    await w.get('[data-grant-submit]').trigger('click')
    await flushPromises()
    expect(mocks.saveDnsGrant).toHaveBeenCalledWith('cloudflare', { secret: 'test-api-token' })
    expect((w.get('[data-auto-create]').element as HTMLInputElement).checked).toBe(true)
    expect(w.find('input[type=password]').exists()).toBe(false)
    await w.get('[data-revoke=cloudflare]').trigger('click')
    expect(mocks.revokeDnsGrant).not.toHaveBeenCalled()
    await w.get('button[aria-label=close]').trigger('click')
    await w.get('[role=dialog] input').setValue(domain.domain_name)
    const modal = w.findAllComponents({ name: 'BaseModal' }).find(m => m.props('modelValue'))
    modal!.vm.$emit('confirm')
    await flushPromises()
    expect(mocks.createDomain).toHaveBeenCalledWith(expect.objectContaining({ auto_dns_enabled: true }))
    expect(JSON.stringify(mocks.createDomain.mock.calls)).not.toContain('test-api-token')
    expect(mocks.refreshDns).toHaveBeenCalledWith(domain.id)
    expect(w.text()).toContain('MX · autoDns.exists')
    w.unmount()
  })

  it('shows statuses and an empty AI column without starting analysis when details open', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await openDetails(wrapper)
    expect(mocks.refreshDns).not.toHaveBeenCalled()
    expect(mocks.diagnoseDns).not.toHaveBeenCalled()
    expect(wrapper.get('[role="dialog"] table').findAll('th').map((cell) => cell.text()))
      .toEqual(['主机记录', '记录类型', '值', '优先级', '状态', 'dnsDiagnosis.aiAdvice'])
    expect(statusText(wrapper, 0)).toBe('dnsDiagnosis.status.missing')
    expect(adviceText(wrapper, 0)).toBe('—')
    expect(wrapper.text()).not.toContain('dnsDiagnosis.viewAdvice')
    expect(wrapper.text()).not.toContain('dnsDiagnosis.noticeHint')
    expect(wrapper.text()).not.toContain('dnsDiagnosis.hint.missing')
    expect(wrapper.findAll('[role="dialog"]')).toHaveLength(1)
    wrapper.unmount()
  })

  it('waits for failed verification before requesting per-record AI suggestions', async () => {
    const verification = deferred()
    mocks.refreshDns.mockReturnValueOnce(verification.promise)
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(mocks.refreshDns).toHaveBeenCalledWith(374)
    expect(mocks.diagnoseDns).not.toHaveBeenCalled()
    verification.resolve({ code: 0, data: detail })
    await flushPromises()
    expect(mocks.diagnoseDns).toHaveBeenCalledExactlyOnceWith(374)
    expect(mocks.refreshDns.mock.invocationCallOrder[0]).toBeLessThan(mocks.diagnoseDns.mock.invocationCallOrder[0])
    expect(statusText(wrapper, 0)).toBe('dnsDiagnosis.status.wrongHost')
    expect(adviceText(wrapper, 0)).toContain('dnsDiagnosis.changeHost')
    expect(adviceText(wrapper, 1)).toContain('dnsDiagnosis.changeValue')
    expect(wrapper.findAll('[role="dialog"]')).toHaveLength(1)
    expect(wrapper.text()).not.toContain('dnsDiagnosis.viewProgress')
    wrapper.unmount()
  })

  it('does not request AI suggestions when verification succeeds', async () => {
    mocks.refreshDns.mockResolvedValue({ code: 0, data: verifiedDetail })
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(mocks.diagnoseDns).not.toHaveBeenCalled()
    expect(statusText(wrapper, 0)).toBe('dnsDiagnosis.status.valid')
    expect(adviceText(wrapper, 0)).toBe('—')
    expect(adviceText(wrapper, 1)).toBe('—')
    wrapper.unmount()
  })

  it('does not request AI suggestions after a failed verification request', async () => {
    mocks.refreshDns.mockResolvedValue({ code: 1, message: 'unavailable' })
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(mocks.diagnoseDns).not.toHaveBeenCalled()
    expect(adviceText(wrapper, 0)).toBe('—')
    wrapper.unmount()
  })

  it('keeps loading feedback inside the suggestion cells while retaining copyable DNS values', async () => {
    const pending = deferred()
    mocks.diagnoseDns.mockReturnValueOnce(pending.promise)
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(adviceText(wrapper, 0)).toBe('dnsDiagnosis.adviceLoading')
    expect(adviceText(wrapper, 1)).toBe('dnsDiagnosis.adviceLoading')
    expect(wrapper.text()).not.toContain('dnsDiagnosis.backgroundHint')
    const cells = dnsRows(wrapper)[0].findAll('td')
    await cells[0].get('button').trigger('click')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('_fm_verify')
    await cells[2].get('button').trigger('click')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('fmv-test')
    pending.resolve({ code: 0, data: diagnostic })
    await flushPromises()
    expect(adviceText(wrapper, 0)).toContain('dnsDiagnosis.changeHost')
    wrapper.unmount()
  })

  it('matches suggestions by record identity and distinguishes missing records from query errors', async () => {
    mocks.diagnoseDns.mockResolvedValue({
      code: 0,
      data: {
        ...diagnostic,
        records: [
          { ...diagnostic.records[1], status: 'query_failed', explanation: 'DNS 查询超时，请稍后再试' },
          { ...diagnostic.records[0], status: 'missing', explanation: '请在 _fm_verify 添加要求的 TXT 值' }
        ]
      }
    })
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(statusText(wrapper, 0)).toBe('dnsDiagnosis.status.missing')
    expect(statusText(wrapper, 1)).toBe('dnsDiagnosis.status.queryFailed')
    expect(adviceText(wrapper, 0)).toContain('dnsDiagnosis.addRecord:TXT')
    expect(adviceText(wrapper, 1)).toBe('dnsDiagnosis.retryLookup')
    expect(wrapper.text()).not.toContain('查询源：权威 NS')
    expect(wrapper.text()).not.toContain('dnsDiagnosis.hint.missing')
    wrapper.unmount()
  })

  it('shows concise copyable actions instead of long AI paragraphs', async () => {
    const explanation = '未查到记录。请在 DNS 区域添加主机记录，保持记录值和优先级不变。'
    mocks.diagnoseDns.mockResolvedValue({ code: 0, data: { ...diagnostic, records: diagnostic.records.map(record => ({ ...record, status: 'missing', explanation })) } })
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(adviceText(wrapper, 0)).toContain('dnsDiagnosis.addRecord:TXT')
    expect(adviceText(wrapper, 1)).toContain('dnsDiagnosis.addRecord:MX')
    expect(wrapper.text()).not.toContain(explanation)
    const txt = dnsRows(wrapper)[0].findAll('td')[5]
    await txt.get('button[aria-label="dnsDiagnosis.copyHost"]').trigger('click')
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('_fm_verify')
    await txt.get('button[aria-label="dnsDiagnosis.copyValue"]').trigger('click')
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('fmv-test')
    const mx = dnsRows(wrapper)[1].findAll('td')[5]
    await mx.get('button[aria-label="dnsDiagnosis.copyPriority"]').trigger('click')
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('10')
    wrapper.unmount()
  })

  it('does not show advice for records that are already valid', async () => {
    mocks.diagnoseDns.mockResolvedValue({
      code: 0,
      data: { ...diagnostic, records: [{ ...diagnostic.records[0], status: 'valid' }, diagnostic.records[1]] }
    })
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(statusText(wrapper, 0)).toBe('dnsDiagnosis.status.valid')
    expect(adviceText(wrapper, 0)).toBe('—')
    expect(adviceText(wrapper, 1)).toContain('dnsDiagnosis.changeValue')
    wrapper.unmount()
  })

  it('shows an inline failure and retries only after another failed DNS verification', async () => {
    mocks.diagnoseDns.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(adviceText(wrapper, 0)).toBe('dnsDiagnosis.adviceUnavailable')
    expect(wrapper.text()).toContain('mx.zjkdongao.cn')
    await wrapper.findAll('button').find((button) => button.text() === '立即验证DNS')!.trigger('click')
    await flushPromises()
    expect(mocks.refreshDns).toHaveBeenCalledTimes(2)
    expect(mocks.diagnoseDns).toHaveBeenCalledTimes(2)
    expect(adviceText(wrapper, 0)).toContain('dnsDiagnosis.changeHost')
    wrapper.unmount()
  })

  it('does not present rule-based fallback messages as AI suggestions', async () => {
    mocks.diagnoseDns.mockResolvedValue({ code: 0, data: { ...diagnostic, source: 'rules' } })
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(adviceText(wrapper, 0)).toBe('dnsDiagnosis.adviceUnavailable')
    expect(wrapper.text()).not.toContain('把主机记录改成 _fm_verify')
    wrapper.unmount()
  })

  it('clears previous suggestions as soon as verification starts again', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    expect(adviceText(wrapper, 0)).toContain('dnsDiagnosis.changeHost')
    const pending = deferred()
    mocks.refreshDns.mockReturnValueOnce(pending.promise)
    await wrapper.findAll('button').find((button) => button.text() === '立即验证DNS')!.trigger('click')
    await flushPromises()
    expect(adviceText(wrapper, 0)).toBe('—')
    pending.resolve({ code: 0, data: verifiedDetail })
    await flushPromises()
    expect(mocks.diagnoseDns).toHaveBeenCalledTimes(1)
    expect(statusText(wrapper, 0)).toBe('dnsDiagnosis.status.valid')
    expect(adviceText(wrapper, 0)).toBe('—')
    wrapper.unmount()
  })

  it('does not restore an old AI response after a new verification succeeds', async () => {
    const oldAdvice = deferred()
    mocks.diagnoseDns.mockReturnValueOnce(oldAdvice.promise)
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    mocks.refreshDns.mockResolvedValue({ code: 0, data: verifiedDetail })
    await wrapper.findAll('button').find((button) => button.text() === '立即验证DNS')!.trigger('click')
    await flushPromises()
    oldAdvice.resolve({ code: 0, data: diagnostic })
    await flushPromises()
    expect(statusText(wrapper, 0)).toBe('dnsDiagnosis.status.valid')
    expect(adviceText(wrapper, 0)).toBe('—')
    expect(wrapper.text()).not.toContain('把主机记录改成 _fm_verify')
    wrapper.unmount()
  })

  it('discards a diagnosis that returns after the domain modal closes', async () => {
    const pending = deferred()
    mocks.diagnoseDns.mockReturnValueOnce(pending.promise)
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    await wrapper.get('button[aria-label="close"]').trigger('click')
    pending.resolve({ code: 0, data: diagnostic })
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not attach an earlier response to a newly opened domain', async () => {
    const pending = deferred()
    mocks.diagnoseDns.mockReturnValueOnce(pending.promise)
    const wrapper = mountPage()
    await flushPromises()
    await openAndVerify(wrapper)
    await wrapper.get('button[aria-label="close"]').trigger('click')
    mocks.getDomainDetail.mockResolvedValue({
      code: 0,
      data: { ...detail, domain: { ...domain, id: 375, domain_name: 'other.example.com' } }
    })
    await openDetails(wrapper)
    pending.resolve({ code: 0, data: diagnostic })
    await flushPromises()
    expect(adviceText(wrapper, 0)).toBe('—')
    expect(mocks.diagnoseDns).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).not.toContain('把主机记录改成 _fm_verify')
    wrapper.unmount()
  })
})
