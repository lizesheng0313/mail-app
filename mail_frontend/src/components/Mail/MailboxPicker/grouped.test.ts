import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, expect, it, vi } from 'vitest'
import zhCN from '@/i18n/messages/zh-CN'
import { chooseOption } from '@/components/CustomSelect/testUtils'
import MailboxPicker from './index.vue'
import type { Mailbox, MailboxRef, PickerGroups } from './api'

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get, post } }))
const global = { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] }
const work: Mailbox = { type: 'external', id: 7, email: 'work@example.test' }
const temp: Mailbox = { type: 'system', id: 7, email: 'tmp@example.test' }
const free: Mailbox = { type: 'hosted', id: 7, email: 'hello@owned.test' }
const groups: PickerGroups = {
  external: {
    items: [
      { id: 11, name: '客户', parent_id: 0 },
      { id: 12, name: '华南', parent_id: 11 },
      { id: 13, name: '其他', parent_id: 0 }
    ],
    members: { 7: [12, 13] }
  },
  system: { items: [{ id: 41, name: '客户', parent_id: 0 }], members: { 7: [41] } },
  hosted: { items: [], members: {} }
}
const result = (items: Mailbox[], next_before?: string) => ({ code: 0, data: { groups, items, next_before } })
const ref = ({ type, id }: Mailbox): MailboxRef => ({ type, id })
function render(single = false) {
  return mount(MailboxPicker, { attachTo: document.body, global, props: { modelValue: [] as MailboxRef[], single } })
}
afterEach(() => { get.mockReset(); post.mockReset(); document.body.replaceChildren() })

it('selects a parent with its children, toggles children alone and never changes other groups', async () => {
  const parentMail = { ...work, id: 8, email: 'parent@example.test' }
  const data = result([work, temp, parentMail, free])
  data.data.groups = { ...groups, external: { ...groups.external!, members: { 7: [12, 13], 8: [11] } } }
  get.mockResolvedValueOnce(data)
  const view = render()
  const pick = (label: string) => view.get<HTMLInputElement>('input[aria-label="' + label + '"]')
  const latest = () => view.emitted('update:modelValue')!.slice(-1)[0][0] as MailboxRef[]
  try {
    await flushPromises()
    expect(view.text()).not.toContain('全选本页')
    expect(view.text()).not.toContain('全选匹配项')
    expect(view.findAll('input[type=checkbox]').every(box => box.element.closest('section'))).toBe(true)
    const parent = pick('第三方邮箱 / 客户')
    const child = pick('第三方邮箱 / 客户 / 华南')
    await pick('未分组').setValue(true)
    expect(latest()).toEqual([ref(free)])
    await view.setProps({ modelValue: latest() })
    await child.setValue(true)
    expect(latest()).toEqual([ref(free), ref(work)])
    await view.setProps({ modelValue: latest() })
    expect(parent.element.indeterminate).toBe(true)
    expect(pick('临时邮箱 / 客户').element.checked).toBe(false)
    await view.get('button[aria-label="第三方邮箱 / 客户"]').trigger('click')
    await parent.setValue(true)
    expect(latest()).toEqual([ref(free), ref(work), ref(parentMail)])
    await view.setProps({ modelValue: latest() })
    expect(parent.element.checked).toBe(true)
    expect(parent.element.indeterminate).toBe(false)
    await parent.setValue(false)
    expect(latest()).toEqual([ref(free)])
    expect(get).toHaveBeenCalledTimes(1)
  } finally { view.unmount() }
})

it('requests the entire named subtree across pages and preserves a narrowed group filter', async () => {
  const earlier = { ...work, id: 9, email: 'work-2@example.test' }
  get.mockResolvedValueOnce(result([work], '7:external'))
    .mockResolvedValueOnce(result([work], '7:external'))
    .mockResolvedValueOnce(result([earlier, work]))
    .mockResolvedValueOnce(result([work], '7:external'))
    .mockResolvedValueOnce(result([earlier, work]))
  const view = render()
  try {
    await flushPromises()
    await view.get('input[type=search]').setValue('work')
    await view.get('input[type=search]').trigger('keyup', { key: 'Enter' })
    await flushPromises()
    const parent = () => view.get<HTMLInputElement>('input[aria-label="第三方邮箱 / 客户"]')
    await parent().setValue(true)
    await flushPromises()
    expect(get.mock.lastCall![1].params).toMatchObject({
      type: 'external', group_id: 11, include_descendants: true, page_size: 1000, search: 'work', before: undefined
    })
    expect(view.emitted('update:modelValue')).toEqual([[[ref(earlier), ref(work)]]])
    await view.setProps({ modelValue: [ref(earlier), ref(work)] })
    expect(parent().element.checked).toBe(true)
    await view.setProps({ modelValue: [ref(work)] })
    expect(parent().element.indeterminate).toBe(true)
    await chooseOption(view.get('[aria-label="按分组筛选"]'), '第三方邮箱 / 客户 / 华南')
    await flushPromises()
    await view.setProps({ modelValue: [ref(earlier), ref(work), ref(free)] })
    expect(parent().element.indeterminate).toBe(true)
    await parent().trigger('click')
    await flushPromises()
    expect(get.mock.lastCall![1].params).toMatchObject({ group_id: 12, search: 'work', page_size: 1000 })
    expect(get.mock.lastCall![1].params).not.toHaveProperty('include_descendants')
    expect(view.emitted('update:modelValue')!.slice(-1)).toEqual([[[ref(free)]]])
  } finally { view.unmount() }
})

it('separates types, collapses descendants and reopens search hits in the correct group', async () => {
  get.mockResolvedValueOnce(result([work, temp, free])).mockResolvedValueOnce(result([work]))
  const view = render()
  try {
    await flushPromises()
    expect(get.mock.calls[0][1].params).toMatchObject({ with_groups: true, type: 'all' })
    expect(view.get('section[aria-label="临时邮箱 / 客户"]').text()).toContain(temp.email)
    expect(view.get('section[aria-label="第三方邮箱 / 客户 / 华南"]').text()).toContain(work.email)
    expect(view.get('section[aria-label="未分组"]').text()).toContain(free.email)
    expect(view.findAll('[data-choice]')).toHaveLength(3)
    await view.get('button[aria-label="第三方邮箱 / 客户"]').trigger('click')
    expect(view.text()).not.toContain(work.email)
    expect(view.text()).toContain(temp.email)
    await view.get('input[type=search]').setValue('work')
    await view.get('input[type=search]').trigger('keyup', { key: 'Enter' })
    await flushPromises()
    expect(view.get('section[aria-label="第三方邮箱 / 客户 / 华南"]').text()).toContain(work.email)
    expect(view.text()).not.toContain(free.email)
    expect(view.emitted('update:modelValue')).toBeUndefined()
  } finally { view.unmount() }
})

it('selects only addresses in the filtered group across pages and keeps order when reviewing', async () => {
  const later: Mailbox = { ...work, id: 6, email: 'later@example.test' }
  get.mockResolvedValueOnce(result([free])).mockResolvedValueOnce(result([work], '7:external'))
    .mockResolvedValueOnce(result([later])).mockResolvedValueOnce(result([free]))
  const view = render()
  try {
    await flushPromises()
    const filter = () => view.get('[aria-label="按分组筛选"]')
    await chooseOption(filter(), '第三方邮箱 / 其他')
    await flushPromises()
    expect(view.get('section[aria-label="第三方邮箱 / 其他"]').text()).toContain(work.email)
    await view.get('[data-choice]').setValue(true)
    await view.setProps({ modelValue: [ref(work)] })
    await view.findAll('button').find(b => b.text() === '下一页')!.trigger('click')
    await flushPromises()
    expect(get.mock.lastCall![1].params).toMatchObject({ before: '7:external', group_id: 13 })
    await view.get('[data-choice]').setValue(true)
    await view.setProps({ modelValue: [ref(work), ref(later)] })
    await chooseOption(filter(), '未分组')
    await flushPromises()
    expect(get.mock.lastCall![1].params).toMatchObject({ group_id: 0, before: undefined })
    await view.get('[data-choice]').setValue(true)
    const ordered = [ref(work), ref(later), ref(free)]
    expect(view.emitted('update:modelValue')!.slice(-1)).toEqual([[ordered]])
    await view.setProps({ modelValue: ordered })
    post.mockResolvedValueOnce(result([work, later, free]))
    await view.get('button[aria-pressed=false]').trigger('click')
    await flushPromises()
    expect(post.mock.calls[0][1]).toEqual({ mailboxes: ordered })
    expect(post.mock.calls[0][2].params).toEqual({ with_groups: true })
    expect(view.find('section input[type=checkbox]:not([data-choice])').exists()).toBe(false)
    expect(view.get('section[aria-label="第三方邮箱 / 客户 / 华南"]').text()).toContain(work.email)
    expect(view.get('section[aria-label="未分组"]').text()).toContain(free.email)
    expect(view.emitted('update:modelValue')!.slice(-1)).toEqual([[ordered]])
  } finally { view.unmount() }
})

it('keeps the ungrouped parent even when no groups exist', async () => {
  get.mockResolvedValue({ code: 0, data: { items: [free], groups: { hosted: groups.hosted } } })
  const view = render()
  try {
    await flushPromises()
    const part = view.get('section[aria-label="未分组"]')
    expect(part.text()).toContain(free.email)
    await part.get('button').trigger('click')
    expect(view.find('[data-choice]').exists()).toBe(false)
    await part.get('button').trigger('click')
    await part.get('[data-choice]').setValue(true)
    expect(view.emitted('update:modelValue')).toEqual([[[ref(free)]]])
  } finally { view.unmount() }
})

it('keeps headers out of the single-select keyboard order and payload', async () => {
  get.mockResolvedValue(result([free, work]))
  const view = render(true)
  try {
    await flushPromises()
    const input = view.get('input[role=combobox]')
    await input.trigger('click')
    const menu = document.getElementById(input.attributes('aria-controls')!)!
    expect(menu.textContent).toContain('第三方邮箱 / 客户 / 华南')
    expect(menu.textContent).toContain('未分组')
    expect(menu.querySelectorAll('[role=option]')).toHaveLength(2)
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(document.getElementById(input.attributes('aria-activedescendant')!)?.textContent).toContain(free.email)
    await input.trigger('keydown', { key: 'Enter' })
    expect(view.emitted('update:modelValue')).toEqual([[[ref(free)]]])
  } finally { view.unmount() }
})
