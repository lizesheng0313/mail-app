import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/messages/zh-CN'
import { chooseOption } from '@/components/CustomSelect/testUtils'
import Sections from './GroupSections.vue'
import BindingInfo from './BindingInfo.vue'
import Options from './GroupOptions.vue'
import Picker from '../MailboxPicker/index.vue'

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/services/api', () => ({ default: mocks }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
const global = { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })], stubs: { teleport: true } }
const rows = [{ id: 1, email: 'one@example.test' }, { id: 2, email: 'two@example.test' }]
const path = '/unified-emails/mailbox-selection/groups'
const groups = { items: [{ id: 5, name: '工作邮箱' }, { id: 7, name: '个人邮箱' }], members: { 1: [5, 7] } }
const render = (type: 'external' | 'hosted' | 'system' = 'external') => mount(Sections, { attachTo: document.body, global, props: { type, filter: -1, batch: false, selection: [], rows },
  slots: { default: '<template #default="{items}"><em v-for="item in items" :key="item.id">{{item.email}}</em></template>' } })
beforeEach(() => {
  vi.resetAllMocks()
  mocks.get.mockResolvedValue({ code: 0, data: groups })
  mocks.post.mockResolvedValue({ code: 0, data: { id: 12 } })
})
afterEach(() => { document.body.replaceChildren() })

it('shows each row once, collapses groups and moves only the checked mailboxes', async () => {
  const wrapper = render()
  try {
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledWith(path, expect.objectContaining({ params: { type: 'external', ids: '1,2' } }))
    expect(wrapper.findAll('em')).toHaveLength(2)
    await wrapper.get('section button').trigger('click')
    expect(wrapper.findAll('em').map(item => item.text())).toEqual(['two@example.test'])
    await wrapper.setProps({ batch: true, selection: [2, 1] })
    expect(wrapper.findAll('em')).toHaveLength(2)
    await wrapper.findAll('button').find(b => b.text() === '移至分组')!.trigger('click')
    expect(wrapper.get('[role="dialog"]').text()).not.toContain('新建分组')
    expect(wrapper.get('[role="combobox"][aria-label="移至分组"]').text()).toBe('个人邮箱')
    expect(mocks.post).not.toHaveBeenCalled()
    await wrapper.findAll('button').find(b => b.text() === '确认')!.trigger('click')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith(path, { operation: 'move', type: 'external', group_id: 7, ids: [2, 1] }, expect.anything())
    expect(wrapper.emitted('moved')).toHaveLength(1)
  } finally { wrapper.unmount() }
})

it.each(['system', 'hosted', 'external'] as const)('scopes creation, renaming and deletion to %s', async type => {
  const wrapper = render(type)
  const click = (name: string) => wrapper.get('[aria-label="' + name + '"]').trigger('click')
  const confirm = async () => {
    await wrapper.findAll('button').find(b => b.text() === '确认')!.trigger('click')
    await flushPromises()
  }
  try {
    await flushPromises()
    await click('新建分组')
    expect(wrapper.get('[role="dialog"]').attributes('aria-modal')).toBe('false')
    await wrapper.get('input[aria-label="分组名称"]').setValue('  供应商  ')
    await confirm()
    expect(mocks.post.mock.calls[0][1]).toMatchObject({ operation: 'create', type, name: '供应商' })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    await click('重命名分组 工作邮箱')
    expect(wrapper.get('[role="dialog"]').attributes('aria-modal')).toBe('false')
    await wrapper.get('input[aria-label="分组名称"]').setValue('采购')
    await confirm()
    expect(mocks.post.mock.calls[1][1]).toMatchObject({ operation: 'rename', type, group_id: 5, name: '采购' })
    await click('删除分组 工作邮箱')
    expect(wrapper.get('[role="dialog"]').attributes('aria-modal')).toBe('false')
    expect(wrapper.get('[role="dialog"]').text()).toContain('工作邮箱')
    expect(wrapper.get('[role="dialog"]').text()).not.toContain('共用')
    await wrapper.get('[role="dialog"]').findAll('button').find(button => button.text() === '取消')!.trigger('click')
    expect(mocks.post).toHaveBeenCalledTimes(2)
    await click('删除分组 工作邮箱')
    await confirm()
    expect(mocks.post.mock.calls[2].slice(0, 2)).toEqual([path, { operation: 'delete', type, group_id: 5 }])
    expect(wrapper.findAll('em')).toHaveLength(2)
  } finally { wrapper.unmount() }
})

const child = { id: 12, name: '华南', parent_id: 5 }
const nestedItems = [...groups.items, child]

it.each(['system', 'hosted', 'external'] as const)('creates an empty %s subgroup and moves mailboxes using its path', async type => {
  const wrapper = render(type)
  try {
    await flushPromises()
    const root = wrapper.get('section[aria-label="工作邮箱"]')
    const toggle = root.get('[aria-expanded]')
    await toggle.trigger('click')
    await root.get('[aria-label="新建子分组 工作邮箱"]').trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.get('[role="dialog"][aria-label="新建子分组"]').text()).toContain('工作邮箱')
    const input = wrapper.get('input[aria-label="分组名称"]')
    expect(input.element).toHaveProperty('value', '')
    await input.setValue('  ')
    await wrapper.get('form').trigger('submit')
    expect(mocks.post).not.toHaveBeenCalled()
    mocks.get.mockResolvedValue({ code: 0, data: { items: nestedItems, members: groups.members } })
    await input.setValue(' 华南 ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith(path, { operation: 'create', type, name: '华南', parent_id: 5 }, expect.anything())
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const nested = wrapper.get('section[aria-label="工作邮箱 / 华南"]')
    expect(nested.get('[aria-expanded]').text()).toBe('华南0')
    expect(nested.find('[aria-label^="新建子分组"]').exists()).toBe(false)
    expect(wrapper.findAll('[aria-label^="新建子分组"]')).toHaveLength(1)
    await toggle.trigger('click')
    expect(wrapper.find('section[aria-label="工作邮箱 / 华南"]').exists()).toBe(false)
    wrapper.vm.openMove([2])
    await flushPromises()
    expect(wrapper.get('[aria-label="移至分组"][role="combobox"]').text()).toBe('工作邮箱 / 华南')
    mocks.get.mockResolvedValue({ code: 0, data: { items: nestedItems, members: { 1: [5], 2: [12] } } })
    await wrapper.findAll('button').find(button => button.text() === '确认')!.trigger('click')
    await flushPromises()
    expect(mocks.post.mock.calls[1][1]).toEqual({ operation: 'move', type, group_id: 12, ids: [2] })
    expect(toggle.text()).toBe('工作邮箱2')
    expect(wrapper.get('section[aria-label="工作邮箱 / 华南"] em').text()).toBe(rows[1].email)
    expect(wrapper.findAll('em')).toHaveLength(2)
    await wrapper.setProps({ batch: true })
    expect(wrapper.find('[aria-label^="新建子分组"]').exists()).toBe(false)
  } finally { wrapper.unmount() }
})

it('shows an empty parent for child members, expands it on filtering and preserves paths on rename', async () => {
  mocks.get.mockResolvedValue({ code: 0, data: { items: [child, ...groups.items], members: { 1: [12] } } })
  const wrapper = render()
  try {
    await flushPromises()
    const heading = wrapper.get('section[aria-label="工作邮箱"] [aria-expanded]')
    expect(heading.text()).toBe('工作邮箱1')
    await heading.trigger('click')
    await chooseOption(wrapper.get('[aria-label="按分组筛选"]'), '工作邮箱 / 华南')
    expect(wrapper.emitted('filter')).toEqual([[12]])
    await wrapper.setProps({ filter: 12, rows: rows.slice(0, 1) })
    await flushPromises()
    expect(heading.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('section[aria-label="工作邮箱 / 华南"] em').text()).toBe(rows[0].email)
    await wrapper.get('[aria-label="重命名分组 华南"]').trigger('click')
    const input = wrapper.get('input[aria-label="分组名称"]')
    expect(input.element).toHaveProperty('value', '华南')
    await input.setValue('华北')
    mocks.get.mockResolvedValue({ code: 0, data: { items: [...groups.items, { ...child, name: '华北' }], members: { 1: [12] } } })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.post.mock.calls[0][1]).toEqual({ operation: 'rename', type: 'external', name: '华北', group_id: 12 })
    expect(wrapper.get('[aria-label="按分组筛选"]').text()).toBe('工作邮箱 / 华北')
  } finally { wrapper.unmount() }
})

it('preserves the child draft on duplicate and clears the parent when creating a top-level group', async () => {
  const wrapper = render()
  try {
    await flushPromises()
    mocks.post.mockResolvedValueOnce({ code: 1, message: '分组名称已存在' })
    await wrapper.get('[aria-label="新建子分组 工作邮箱"]').trigger('click')
    await wrapper.get('input[aria-label="分组名称"]').setValue('个人邮箱')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('分组名称已存在')
    expect(wrapper.get('input[aria-label="分组名称"]').element).toHaveProperty('value', '个人邮箱')
    await wrapper.get('button[aria-label="关闭"]').trigger('click')
    await wrapper.get('[aria-label="新建分组"]').trigger('click')
    await wrapper.get('input[aria-label="分组名称"]').setValue('供应商')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.post.mock.calls[1][1]).toEqual({ operation: 'create', type: 'external', name: '供应商' })
  } finally { wrapper.unmount() }
})

it('combines the group filter with Microsoft and keyword filters', async () => {
  mocks.get.mockImplementation(async url => ({ code: 0, data: url === path ? groups : { items: rows } }))
  const wrapper = mount(Picker, { global, props: { fixedProvider: 'microsoft', modelValue: [] } })
  try {
    await wrapper.findAll('button').find(b => b.text() === '按分组筛选')!.trigger('click')
    await flushPromises()
    await chooseOption(wrapper.get('[aria-label="按分组筛选"]'), '工作邮箱')
    await wrapper.get('input[type="search"]').setValue('iris')
    await wrapper.get('input[type="search"]').trigger('keyup', { key: 'Enter' })
    await flushPromises()
    expect(mocks.get.mock.lastCall?.[1].params).toMatchObject({ group_id: 5, provider: 'microsoft', search: 'iris' })
  } finally { wrapper.unmount() }
})

it('clears the group filter when changing mailbox type', async () => {
  mocks.get.mockImplementation(async (url, { params }) => ({ code: 0, data: url === path
    ? { items: [{ id: 7, name: params.type === 'system' ? '临时组' : '域名组' }], members: {} }
    : { items: [] } }))
  const wrapper = mount(Picker, { global, props: { modelValue: [] } })
  try {
    expect(wrapper.text()).not.toContain('按分组筛选')
    await chooseOption(wrapper.get('[aria-label="邮箱类型"]'), '临时邮箱')
    const expand = () => wrapper.findAll('button').find(b => b.text() === '按分组筛选')!.trigger('click')
    await expand()
    await flushPromises()
    await chooseOption(wrapper.get('[aria-label="按分组筛选"]'), '临时组')
    expect(mocks.get.mock.lastCall?.[1].params).toMatchObject({ type: 'system', group_id: 7 })
    await chooseOption(wrapper.get('[aria-label="邮箱类型"]'), '域名邮箱')
    expect(mocks.get.mock.lastCall?.[1].params).not.toHaveProperty('group_id')
    await expand()
    await flushPromises()
    expect(mocks.get.mock.lastCall?.[1].params.type).toBe('hosted')
    expect(wrapper.get('[aria-label="按分组筛选"]').text()).toBe('全部分组')
    await chooseOption(wrapper.get('[aria-label="按分组筛选"]'), '域名组')
    expect(mocks.get.mock.lastCall?.[1].params).toMatchObject({ type: 'hosted', group_id: 7 })
  } finally { wrapper.unmount() }
})

it('limits the main and auxiliary targets to their respective types', async () => {
  const main = mount(Options, { global, props: { type: 'external', binding: true, grouping: {} } })
  const aux = mount(Options, { global, props: { type: 'system', binding: true, auxiliary: true, grouping: {} } })
  try {
    await main.get('button').trigger('click')
    await flushPromises()
    expect(mocks.get.mock.lastCall?.[1].params.type).toBe('external')
    expect(main.find('[aria-label="辅助邮箱分组"]').exists()).toBe(false)
    for (const [name, option] of [['待绑定分组','工作邮箱'],['绑定成功分组','个人邮箱'],['待绑定分组','保持原分组']]) {
      await chooseOption(main.get('[aria-label="' + name + '"]'), option)
      const calls = main.emitted('update:grouping')!
      await main.setProps({ grouping: calls[calls.length-1][0] as any })
    }
    expect(main.props('grouping')).toEqual({ bound: 7 })
    await aux.setProps({ grouping: main.props('grouping') })
    await aux.get('button').trigger('click')
    await flushPromises()
    expect(mocks.get.mock.lastCall?.[1].params.type).toBe('system')
    expect(aux.findAll('[role=combobox]')).toHaveLength(1)
    await chooseOption(aux.get('[aria-label="辅助邮箱分组"]'), '未分组')
    expect(aux.emitted('update:grouping')).toEqual([[{ bound: 7, auxiliary: 0 }]])
    for (const options of [main, aux]) {
      expect(options.text()).not.toContain('新建分组')
      expect(options.find('form, input[aria-label="分组名称"]').exists()).toBe(false)
    }
    expect(mocks.post).not.toHaveBeenCalled()
    expect(mocks.get.mock.calls.map(([, config]) => config.params.type)).toEqual(['external', 'system'])
  } finally { main.unmount(); aux.unmount() }
})

it.each(['system', 'hosted', 'external'] as const)('offers %s edit actions on named rows without toggling them', async type => {
  const wrapper = render(type)
  try {
    await flushPromises()
    expect(wrapper.find('[aria-label="管理分组"]').exists()).toBe(false)
    const [group, ungrouped] = wrapper.findAll('section')
    expect(ungrouped.findAll('button')).toHaveLength(1)
    const toggle = group.get('[aria-expanded]')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await group.get('[aria-label="重命名分组 工作邮箱"]').trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.get('input[aria-label="分组名称"]').element).toHaveProperty('value', '工作邮箱')
    await wrapper.get('button[aria-label="关闭"]').trigger('click')
    await group.get('[aria-label="删除分组 工作邮箱"]').trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(mocks.post).not.toHaveBeenCalled()
    await wrapper.get('button[aria-label="关闭"]').trigger('click')
    await wrapper.setProps({ batch: true })
    expect(group.findAll('button')).toHaveLength(1)
  } finally { wrapper.unmount() }
})

it('keeps a filtered empty group editable and returns to all groups after deletion', async () => {
  const wrapper = render()
  try {
    await flushPromises()
    await chooseOption(wrapper.get('[aria-label="按分组筛选"]'), '个人邮箱')
    expect(wrapper.emitted('filter')).toEqual([[7]])
    await wrapper.setProps({ filter: 7, rows: [] })
    await flushPromises()
    expect(wrapper.get('section [aria-expanded]').text()).toContain('个人邮箱0')
    expect(wrapper.find('button[aria-label="重命名分组 个人邮箱"]').exists()).toBe(true)
    await wrapper.get('button[aria-label="删除分组 个人邮箱"]').trigger('click')
    mocks.get.mockResolvedValue({ code: 0, data: { items: [groups.items[0]], members: {} } })
    await wrapper.findAll('button').find(button => button.text() === '确认')!.trigger('click')
    await flushPromises()
    expect(mocks.post.mock.calls[0][1]).toEqual({ operation: 'delete', type: 'external', group_id: 7 })
    expect(wrapper.emitted('filter')).toEqual([[7], [-1]])
  } finally { wrapper.unmount() }
})

it('keeps the move action in mailbox details without a second management entry', async () => {
  const wrapper = mount(BindingInfo, { global, props: {
    record: { id: 1, email: rows[0].email, address: 'backup@example.test', bound_at: 0 }
  } })
  try {
    await flushPromises()
    expect(wrapper.text()).not.toContain('管理分组')
    await wrapper.get('button[aria-label="移至分组"]').trigger('click')
    expect(wrapper.emitted('move')).toEqual([[1]])
  } finally { wrapper.unmount() }
})

it.each(['system', 'hosted', 'external'] as const)('moves a single %s mailbox from its own action', async type => {
  const wrapper = render(type)
  try {
    await flushPromises()
    wrapper.vm.openMove([1])
    await flushPromises()
    expect(wrapper.get('[role="dialog"]').text()).not.toContain('新建分组')
    expect(wrapper.get('[role="dialog"]').attributes('aria-modal')).toBe('false')
    expect(wrapper.get('[role="combobox"][aria-label="移至分组"]').text()).toBe('个人邮箱')
    await wrapper.setProps({ rows: rows.slice(1) })
    expect(wrapper.get('[role="dialog"]').text()).toContain(rows[0].email)
    await chooseOption(wrapper.get('[role="combobox"][aria-label="移至分组"]'), '未分组')
    await wrapper.findAll('button').find(b => b.text() === '确认')!.trigger('click')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith(path, { operation: 'move', type, group_id: 0, ids: [1] }, expect.anything())
    expect(wrapper.emitted('moved')).toHaveLength(1)
    expect(wrapper.emitted('filter')).toBeUndefined()
  } finally { wrapper.unmount() }
})

it('defaults after loading, preserves a manual choice on refresh and resets on reopening', async () => {
  let finish!: () => void
  mocks.get.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ code: 0, data: groups }) }))
  const wrapper = render()
  const select = () => wrapper.get('[role="combobox"][aria-label="移至分组"]')
  try {
    wrapper.vm.openMove([2])
    await flushPromises()
    expect(select().text()).toBe('移至分组')
    finish()
    await flushPromises()
    expect(select().text()).toBe('个人邮箱')
    await chooseOption(select(), '工作邮箱')
    mocks.get.mockResolvedValue({ code: 0, data: {
      items: [{ id: 12, name: '最新分组' }, ...groups.items], members: groups.members
    } })
    window.dispatchEvent(new Event('mailbox-groups-changed'))
    await flushPromises()
    expect(select().text()).toBe('工作邮箱')
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
    wrapper.vm.openMove([2])
    await flushPromises()
    expect(select().text()).toBe('最新分组')
    expect(mocks.post).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})

it('leaves the move target empty when there are no groups', async () => {
  mocks.get.mockResolvedValue({ code: 0, data: { items: [], members: {} } })
  const wrapper = render()
  try {
    await flushPromises()
    wrapper.vm.openMove([1])
    await flushPromises()
    expect(wrapper.get('[role="combobox"][aria-label="移至分组"]').text()).toBe('移至分组')
    expect(wrapper.findAll('button').find(button => button.text() === '确认')!.attributes('disabled')).toBeDefined()
    expect(mocks.post).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})

it('dismisses a stale batch move when selection changes behind the panel', async () => {
  const wrapper = render()
  try {
    await flushPromises()
    await wrapper.setProps({ batch: true, selection: [1, 2] })
    await wrapper.findAll('button').find(b => b.text() === '移至分组')!.trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    await wrapper.setProps({ selection: [2] })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(mocks.post).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})

it('keeps the submitted action until saving finishes even if a list action is clicked', async () => {
  let finish!: () => void
  mocks.post.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ code: 0, data: {} }) }))
  const wrapper = render()
  try {
    await flushPromises()
    await wrapper.get('button[aria-label="新建分组"]').trigger('click')
    await wrapper.get('input[aria-label="分组名称"]').setValue('项目')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('button[aria-label="删除分组 工作邮箱"]').trigger('click')
    wrapper.vm.openMove([2])
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="dialog"]').attributes('aria-label')).toBe('新建分组')
    expect(mocks.post).toHaveBeenCalledTimes(1)
    finish()
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  } finally { wrapper.unmount() }
})
