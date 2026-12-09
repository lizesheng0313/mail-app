import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ list: vi.fn(), choose: vi.fn(), remove: vi.fn() }))
vi.mock('@/services/desktopWorkflowFiles', () => ({
  localDirectories: mocks.list, chooseLocalDirectory: mocks.choose, removeLocalDirectory: mocks.remove
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
import Directories from './LocalDirectories.vue'

beforeEach(() => { vi.resetAllMocks(); mocks.list.mockResolvedValue([]) })
it('shows selected directories and removes their authorization without deleting files', async () => {
  mocks.choose.mockResolvedValue([{ id: 'folder', name: '发票', path: '/电脑/发票' }])
  mocks.remove.mockResolvedValue([])
  const wrapper = mount(Directories)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.chooseDirectory')!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('/电脑/发票')
  await wrapper.get('button[aria-label="workflowCanvas.removeDirectory"]').trigger('click')
  await flushPromises()
  expect(mocks.remove).toHaveBeenCalledWith('folder')
  expect(wrapper.text()).toContain('workflowCanvas.noDirectories')
  wrapper.unmount()
})
it('displays actual picker errors without claiming that a directory was selected', async () => {
  mocks.choose.mockRejectedValue('文件夹无法访问')
  const wrapper = mount(Directories)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.chooseDirectory')!.trigger('click')
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('文件夹无法访问')
  expect(wrapper.text()).toContain('workflowCanvas.noDirectories')
  wrapper.unmount()
})
