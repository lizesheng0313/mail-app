import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key })
}))

import ExecutionResultModal from './index.vue'

describe('personal workflow result', () => {
  it('shows a single inventory account returned by a workflow', () => {
    const wrapper = mount(ExecutionResultModal, {
      props: {
        visible: true,
        executionData: {
          result: { data: { variables: { inventory_account: 'ACCOUNT-1' } } },
        },
      },
      global: { stubs: { ActionButton: true } },
    })

    expect(wrapper.text()).toContain('executionResult.successTitle')
    expect(wrapper.text()).toContain('ACCOUNT-1')
    expect(wrapper.text()).not.toContain('executionResult.noAccountInfo')
    wrapper.unmount()
  })

  it('shows all accounts returned by a batch inventory execution', () => {
    const wrapper = mount(ExecutionResultModal, {
      props: {
        visible: true,
        executionData: { accounts: [{ account_data: 'ACCOUNT-1' }, { inventory_account: 'ACCOUNT-2' }] },
      },
    })

    expect(wrapper.text()).toContain('ACCOUNT-1')
    expect(wrapper.text()).toContain('ACCOUNT-2')
    expect(wrapper.text()).not.toContain('executionResult.noAccountInfo')
    wrapper.unmount()
  })
})
