import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/messages/zh-CN'
import BaseModal from './index.vue'

const render = (props = {}) => mount(BaseModal, {
  props: { modelValue: true, ...props },
  global: {
    plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })],
    stubs: { teleport: true }
  }
})

it('keeps the default backdrop and respects closeOnClickOutside', async () => {
  const wrapper = render()
  try {
    expect(wrapper.get('[role="dialog"]').attributes('aria-modal')).toBe('true')
    await wrapper.get('.bg-black').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    await wrapper.setProps({ closeOnClickOutside: false })
    await wrapper.get('.bg-black').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  } finally { wrapper.unmount() }
})

it('leaves the page clickable and the panel interactive without a mask', async () => {
  const wrapper = render({ mask: false })
  try {
    expect(wrapper.find('.bg-black').exists()).toBe(false)
    const layer = wrapper.get('.app-dialog-overlay')
    expect(layer.classes()).toContain('pointer-events-none')
    const panel = wrapper.get('[role="dialog"]')
    expect(panel.classes()).toContain('pointer-events-auto')
    expect(panel.attributes('aria-modal')).toBe('false')
    await layer.trigger('click')
    expect(wrapper.emitted('close')).toBeUndefined()
    await panel.get('button[aria-label="关闭"]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  } finally { wrapper.unmount() }
})
