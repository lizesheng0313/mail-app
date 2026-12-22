import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { expect, it, vi } from 'vitest'
import zhCN from '@/i18n/messages/zh-CN'
import MailboxPicker from './index.vue'
import { chooseOption } from '@/components/CustomSelect/testUtils'
import type { MailboxRef } from './api'

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get, post } }))
const global = { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] }

it('keeps ordered selections across pages and ignores an older search response', async () => {
  const first = { type: 'external' as const, id: 3, email: 'first@example.test' }
  const last = { type: 'hosted' as const, id: 3, email: 'last@example.test' }
  get.mockResolvedValueOnce({ code: 0, data: { items: [first], next_before: '3:external' } })
    .mockResolvedValueOnce({ code: 0, data: { items: [last] } })
  const wrapper = mount(MailboxPicker, { global, props: { pageSize: 1, modelValue: [] as MailboxRef[] } })
  await flushPromises()
  await wrapper.get('input[data-choice]').setValue(true)
  const a = { type: first.type, id: first.id }
  const b = { type: last.type, id: last.id }
  await wrapper.setProps({ modelValue: [a] })
  await wrapper.findAll('button').find(item => item.text() === '下一页')!.trigger('click')
  await flushPromises()
  expect(get.mock.calls[1][1].params).toMatchObject({ type: 'all', before: '3:external', page_size: 1 })
  await wrapper.get('input[data-choice]').setValue(true)
  expect(wrapper.emitted('update:modelValue')).toEqual([[[a]], [[a, b]]])
  await wrapper.setProps({ modelValue: [a, b] })
  let resolve!: (value: unknown) => void
  get.mockReturnValueOnce(new Promise(done => { resolve = done }))
    .mockResolvedValueOnce({ code: 0, data: { items: [last] } })
  const search = wrapper.get('input[type=search]')
  await search.setValue('first')
  await search.trigger('keyup', { key: 'Enter' })
  await search.setValue('last')
  await search.trigger('keyup', { key: 'Enter' })
  await flushPromises()
  resolve({ code: 0, data: { items: [first] } })
  await flushPromises()
  expect(wrapper.text()).toContain(last.email)
  expect(wrapper.text()).not.toContain(first.email)
  expect(wrapper.text()).toContain('已选 2 个邮箱')
  wrapper.unmount()
})

it('selects only matching ungrouped addresses across pages without losing previous types', async () => {
  const selected = { type: 'system' as const, id: 3 }
  const a = { type: 'external', id: 3, email: 'a@example.test' }
  const b = { type: 'external', id: 2, email: 'b@example.test' }
  get.mockResolvedValue({ code: 0, data: { items: [a], next_before: '3:external' } })
  const wrapper = mount(MailboxPicker, { global, props: { modelValue: [selected], pageSize: 1 } })
  await flushPromises()
  expect(wrapper.findAll('[role=combobox]')).toHaveLength(1)
  await chooseOption(wrapper.get('[role=combobox]'), '第三方邮箱')
  await flushPromises()
  await chooseOption(wrapper.get('[aria-label="邮箱服务商"]'), 'Google / Gmail')
  await flushPromises()
  get.mockResolvedValueOnce({ code: 0, data: { items: [a, b] } })
  expect(wrapper.text()).not.toContain('全选匹配项')
  await wrapper.get('input[aria-label="未分组"]').setValue(true)
  await flushPromises()
  expect(get.mock.lastCall?.[1].params).toEqual({ type: 'external', provider: 'google', search: '', page_size: 1000, group_id: 0 })
  expect(wrapper.emitted('update:modelValue')).toEqual([[[selected, { type: 'external', id: 3 }, { type: 'external', id: 2 }]]])
  await chooseOption(wrapper.get('[aria-label="邮箱类型"]'), '域名邮箱')
  await flushPromises()
  expect(wrapper.findAll('[role=combobox]')).toHaveLength(1)
  expect(get.mock.lastCall?.[1].params.provider).toBeUndefined()
  expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  wrapper.unmount()
})

it('does not silently truncate a bulk selection or apply it after changing filters', async () => {
  const item = { id: 10, type: 'system', email: 'temp@example.test' }
  get.mockResolvedValue({ code: 0, data: { items: [item], next_before: '10:system' } })
  const wrapper = mount(MailboxPicker, { global, props: { modelValue: [] } })
  await flushPromises()
  const selectGroup = wrapper.get<HTMLInputElement>('input[aria-label="未分组"]')
  await selectGroup.setValue(true)
  await flushPromises()
  expect(selectGroup.element.checked).toBe(false)
  expect(wrapper.text()).toContain('每批最多 1000 个邮箱')
  let finish!: (data: unknown) => void
  get.mockReturnValueOnce(new Promise(done => { finish = done }))
  await selectGroup.setValue(true)
  await chooseOption(wrapper.get('[aria-label="邮箱类型"]'), '域名邮箱')
  finish({ code: 0, data: { items: [item] } })
  await flushPromises()
  expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  wrapper.unmount()
})

it('reopens stored references, supports single replacement and can clear unavailable mailboxes', async () => {
  const ref = { type: 'hosted' as const, id: 9 }
  const item = { type: 'system', id: 10, email: 'other@example.test' }
  get.mockResolvedValue({ code: 0, data: { items: [item] } })
  post.mockResolvedValueOnce({ code: 0, data: { items: [{ ...ref, email: 'saved@example.test' }] } })
  const wrapper = mount(MailboxPicker, { global, props: { modelValue: [ref], single: true } })
  await flushPromises()
  expect(wrapper.find('input[type=checkbox]').exists()).toBe(false)
  await wrapper.get('button[aria-pressed]').trigger('click')
  await flushPromises()
  expect(post).toHaveBeenCalledWith('/unified-emails/mailbox-selection/resolve', { mailboxes: [ref] }, expect.anything())
  expect(wrapper.text()).toContain('saved@example.test')
  await wrapper.get('button[aria-pressed]').trigger('click')
  await flushPromises()
  await chooseOption(wrapper.get('input[role=combobox]'), 'other@example.test · 临时邮箱')
  expect(wrapper.emitted('update:modelValue')).toEqual([[[{ type: 'system', id: 10 }]]])
  post.mockResolvedValueOnce({ code: 1 })
  await wrapper.get('button[aria-pressed]').trigger('click')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('不可用')
  await wrapper.findAll('button').find(item => item.text() === '清空')!.trigger('click')
  expect(wrapper.emitted('update:modelValue')?.slice(-1)).toEqual([[[]]])
  wrapper.unmount()
})

it('searches and pages within the resolved selection without another mailbox query', async () => {
  const refs = [{ id: 8, type: 'hosted' as const }, { id: 8, type: 'external' as const }]
  post.mockClear().mockResolvedValueOnce({ code: 0, data: { items: [
    { ...refs[0], email: 'first@example.test' }, { ...refs[1], email: 'last@example.test' }
  ] } })
  get.mockClear().mockResolvedValue({ code: 0, data: { items: [] } })
  const wrapper = mount(MailboxPicker, { global, props: { modelValue: refs, pageSize: 1 } })
  await flushPromises()
  await wrapper.get('button[aria-pressed]').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('first@example.test')
  await wrapper.findAll('button').find(item => item.text() === '下一页')!.trigger('click')
  expect(wrapper.text()).toContain('last@example.test')
  await wrapper.get('input[type=search]').setValue('FIRST')
  expect(wrapper.text()).toContain('first@example.test')
  expect(wrapper.text()).not.toContain('last@example.test')
  expect(get).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledTimes(1)
  wrapper.unmount()
})

it('moves focus between search and the mailbox candidates of the same picker', async () => {
  get.mockResolvedValue({ code: 0, data: { items: [{ type: 'system', id: 11, email: 'hello@example.test' }] } })
  const wrapper = mount(MailboxPicker, { attachTo: document.body, global, props: { modelValue: [] } })
  try {
    await flushPromises()
    const picker = wrapper.get('[role=group]')
    const field = picker.get('input[type=search]')
    const option = picker.get('[data-choice]')
    await field.trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(option.element)
    await option.trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(field.element)
  } finally { wrapper.unmount() }
})

it('searches and selects one mailbox by source and numeric id without losing it on a page refresh', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const one = { id: 9, type: 'system', email: 'first@example.test' }
  const match = { id: 9, type: 'external', email: 'second@example.test' }
  get.mockResolvedValue({ code: 0, data: { items: [one] } })
  const wrapper = mount(MailboxPicker, { global, props: { modelValue: [], single: true } })
  try {
    await flushPromises()
    const input = wrapper.get<HTMLInputElement>('input[role=combobox]')
    expect(wrapper.findAll('input')).toHaveLength(1)
    get.mockResolvedValueOnce({ code: 0, data: { items: [match] } })
    await input.setValue('second')
    await vi.advanceTimersByTimeAsync(260)
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([[[{ id: 9, type: 'external' }]]])
    await wrapper.setProps({ modelValue: [{ id: 9, type: 'external' }] })
    await vi.advanceTimersByTimeAsync(260)
    expect(input.element.value).toContain('second@example.test')
    expect(input.element.value).toContain('第三方邮箱')
  } finally { wrapper.unmount(); vi.useRealTimers() }
})
