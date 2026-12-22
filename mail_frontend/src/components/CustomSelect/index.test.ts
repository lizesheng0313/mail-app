import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it } from 'vitest'
import CustomSelect from './index.vue'
import { chooseOption } from './testUtils'

const options = [{ value: 0, label: '全部' }, { value: 7, label: '工作邮箱' }]
const list = () => document.querySelector('[role="listbox"]')
const root = document.createElement('section')
const original = Object.getOwnPropertyDescriptor(document, 'fullscreenElement')
afterEach(() => {
  if (original) Object.defineProperty(document, 'fullscreenElement', original)
  else Reflect.deleteProperty(document, 'fullscreenElement')
  root.remove()
})

it('keeps focus during keyboard selection and commits numeric values only on change', async () => {
  const wrapper = mount(CustomSelect, {
    attachTo: document.body,
    props: { modelValue: 0, id: 'mailbox', ariaLabel: '邮箱', ariaInvalid: true, options }
  })
  try {
    const button = wrapper.get('#mailbox')
    expect(button.attributes('aria-label')).toBe('邮箱')
    expect(button.attributes('aria-invalid')).toBe('true')
    await button.trigger('click')
    expect(document.activeElement).toBe(button.element)
    await button.trigger('keydown', { key: 'ArrowDown' })
    expect(document.getElementById(button.attributes('aria-activedescendant')!)?.textContent).toBe('工作邮箱')
    await button.trigger('keydown', { key: 'Escape' })
    expect(list()).toBeNull()
    expect(wrapper.emitted('change')).toBeUndefined()
    await button.trigger('keydown', { key: 'Enter' })
    await button.trigger('keydown', { key: 'End' })
    await button.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([[7]])
    expect(wrapper.emitted('change')).toEqual([[7]])
    expect(wrapper.emitted('focus')).toHaveLength(1)
    expect(wrapper.emitted('blur')).toBeUndefined()
    await wrapper.setProps({ modelValue: 7 })
    await chooseOption(button, '工作邮箱')
    expect(wrapper.emitted('change')).toHaveLength(1)
    await chooseOption(button, '全部')
    expect(wrapper.emitted('change')?.[1]).toEqual([0])
  } finally {
    wrapper.unmount()
  }
})

it('uses the fullscreen container and closes on fullscreen exit or when disabled', async () => {
  document.body.append(root)
  const wrapper = mount(CustomSelect, { attachTo: root, props: { modelValue: 7, options } })
  try {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: root })
    const button = wrapper.get('[role="combobox"]')
    await button.trigger('click')
    expect(root.contains(list())).toBe(true)
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
    document.dispatchEvent(new Event('fullscreenchange'))
    await nextTick()
    expect(list()).toBeNull()
    await button.trigger('click')
    expect(document.body.contains(list())).toBe(true)
    expect(root.contains(list())).toBe(false)
    await wrapper.setProps({ disabled: true })
    expect(list()).toBeNull()
    await button.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(wrapper.emitted('change')).toBeUndefined()
  } finally {
    wrapper.unmount()
  }
})

it('keeps an editable combobox open while searching and only commits a listed option', async () => {
  const wrapper = mount(CustomSelect, {
    attachTo: root,
    props: { modelValue: '', query: '', emptyText: '暂无邮箱', options: [], maxLength: 200 }
  })
  try {
    const field = wrapper.get('input[role=combobox]')
    await field.trigger('click')
    expect(list()?.textContent).toBe('暂无邮箱')
    expect(field.attributes('aria-activedescendant')).toBeUndefined()
    await field.setValue('工')
    expect(wrapper.emitted('search')).toEqual([['工']])
    await field.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('change')).toBeUndefined()
    await wrapper.setProps({ query: '工', options })
    await field.trigger('keydown', { key: 'ArrowDown' })
    await field.trigger('keydown', { key: 'Enter', isComposing: true })
    expect(wrapper.emitted('change')).toBeUndefined()
    await field.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('change')).toEqual([[7]])
    await wrapper.setProps({ modelValue: 7, query: '' })
    expect((field.element as HTMLInputElement).value).toBe('工作邮箱')
    await field.trigger('click')
    await field.trigger('keydown', { key: 'Escape' })
    expect(list()).toBeNull()
    expect(wrapper.emitted('change')).toHaveLength(1)
  } finally { wrapper.unmount() }
})
