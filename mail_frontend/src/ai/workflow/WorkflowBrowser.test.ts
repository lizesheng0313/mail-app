import { chooseOption } from '@/components/CustomSelect/testUtils'
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import WorkflowBrowser from './WorkflowBrowser.vue'
import WorkflowNodePicker from './WorkflowNodePicker.vue'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/messages/zh-CN'
import WorkflowNodeConfig from './WorkflowNodeConfig.vue'

const desktop = vi.hoisted(() => vi.fn())
const directories = vi.hoisted(() => vi.fn())
vi.mock('@/services/desktopWorkflowFiles', () => ({ localDirectories: directories }))
vi.mock('@/services/api', () => ({ default: {} }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => 'Chrome' }))
vi.mock('@/services/clientPlatform', () => ({ isTauri: desktop }))
const showMessage = vi.hoisted(() => vi.fn())
vi.mock('@/utils/message', () => ({ showMessage }))
const global = { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] }

it.each([true, false])('shows common browser cards and finds folded actions without a menu, desktop=%s', async value => {
  const steps = ['scroll_page', 'open_browser', 'click_element', 'input_text', 'get_text', 'wait_element', 'capture_screenshot', 'open_tab']
    .map(action => ({ name: 'local_browser__' + action, action, title: action, plugin_id: 'local_browser' }))
  const w = mount(WorkflowNodePicker, { global, props: { steps, locked: false, desktop: value,
    startCollapsed: false, previous: 0, otherDevice: false, browserChannel: value ? 'Chrome' : undefined
  } })
  const group = w.get('[data-category=browser]')
  const cards = () => group.findAll('.palette-grid button')
  expect(cards()).toHaveLength(0)
  await group.get('button[aria-expanded]').trigger('click')
  expect(cards().map(item => item.text())).toEqual(['打开网址', '点击元素', '输入文本', '读取文本', '等待元素', '页面截图'])
  expect(group.get('[data-browser=local]').text()).toContain(value ? 'Chrome' : '仅支持桌面端')
  expect(group.find('[data-browser=online]').exists()).toBe(false)
  expect(group.text()).not.toContain('线上浏览器')
  expect(w.emitted('add')).toBeUndefined()
  await cards()[0].trigger('click')
  expect(cards()[0].attributes('draggable')).toBe(String(value))
  if (value) {
    expect(w.emitted('add')).toEqual([['local_browser__open_browser']])
  } else {
    expect(showMessage).toHaveBeenCalledWith('仅支持桌面端', 'info')
    expect(w.emitted('add')).toBeUndefined()
    await cards()[0].trigger('dragstart', { dataTransfer: { setData: vi.fn() } })
    expect(w.emitted('drag')).toBeUndefined()
  }
  await group.findAll('button').find(b => b.text() === '更多')!.trigger('click')
  expect(cards()).toHaveLength(8)
  await group.findAll('button').find(b => b.text() === '收起')!.trigger('click')
  await w.get('input[type=search]').setValue('标签页')
  expect(cards().map(item => item.text())).toEqual(['新建标签页'])
  expect(w.find('[data-browser=online]').exists()).toBe(false)
  w.unmount()
})

it.each([0, 2])('keeps device changes and legacy conversion explicit, previous=%s', async previous => {
  const w = mount(WorkflowBrowser, { global, props: { busy: false, previous, channel: 'Chrome' } })
  expect(w.find('select, [role="combobox"]').exists()).toBe(false)
  await w.get('button.bg-primary-600').trigger('click')
  expect(w.emitted(previous ? 'convert' : 'bind')).toHaveLength(1)
  w.unmount()
})

it.each([true, false])('only this computer can select its own download directories, desktop=%s', async value => {
  desktop.mockReturnValue(value)
  directories.mockReset().mockResolvedValue([{ id: 'a'.repeat(32), name: '订单', path: '/private/path' }])
  const wrapper = mount(WorkflowNodeConfig, { global, props: {
    step: { plugin_id: 'local_browser', action: 'download_file', step_id: 'file', parameters: {} },
    tool: { inputSchema: { properties: {
      directory_id: { type: 'string', description: '保存文件夹' },
      conflict: { type: 'string', enum: ['rename', 'skip'], default: 'rename', enum_labels: { rename: '自动重命名', skip: '跳过' } }
    }, required: ['directory_id'] } }, edits: {}, errors: {}
  } })
  await flushPromises()
  const select = wrapper.get('[data-field="parameters:directory_id"] [role="combobox"]')
  const manage = wrapper.find('button[aria-label="管理保存文件夹"]')
  expect(manage.exists()).toBe(value)
  if (value) {
    expect(wrapper.html()).not.toContain('/private/path')
    await manage.trigger('click')
    expect(wrapper.emitted('directories')).toHaveLength(1)
    await wrapper.setProps({ directoriesOpen: true })
    directories.mockResolvedValue([{ id: 'b'.repeat(32), name: '新目录', path: '/other/private/path' }])
    await wrapper.setProps({ directoriesOpen: false })
    await flushPromises()
    expect(directories).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('edit')).toBeUndefined()
    await chooseOption(select, '新目录')
    expect(wrapper.emitted('edit')?.[0][1]).toBe('b'.repeat(32))
    expect(wrapper.get('[data-field="parameters:conflict"] [role="combobox"]').text()).toContain('自动重命名')
  } else {
    expect(directories).not.toHaveBeenCalled()
    expect(select.attributes('disabled')).toBeDefined()
  }
  wrapper.unmount()
})
