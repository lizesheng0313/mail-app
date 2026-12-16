import { mount, flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import NodeRun from './WorkflowNodeRun.vue'
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'zh-CN' } }) }))
it('shows one status and keeps business errors and artifacts while hiding duplicate lifecycle messages', async () => {
  const wrapper = mount(NodeRun, { props: { nodeId: 'step:bind', title: '绑定', status: 'success', duration: 1200, expanded: false, logs: [
    { id: 1, message: '开始执行', level: 'INFO' }, { id: 2, message: '执行成功', status: 'success', level: 'INFO' },
    { id: 3, message: '已绑定 2 个邮箱', level: 'INFO' }, { id: 4, message: '验证码过期', level: 'ERROR', status: 'failed' }
  ] } })
  expect(wrapper.text().match(/workflowCanvas.status_success/g)).toHaveLength(1)
  expect(wrapper.text()).not.toContain('已绑定 2 个邮箱')
  await wrapper.get('button').trigger('click'); expect(wrapper.emitted('toggle')).toHaveLength(1)
  await wrapper.setProps({ expanded: true }); await flushPromises()
  expect(wrapper.text()).toContain('已绑定 2 个邮箱'); expect(wrapper.text()).toContain('验证码过期')
  expect(wrapper.text()).not.toContain('执行成功'); expect(wrapper.text()).not.toContain('开始执行')
  expect(wrapper.text().match(/workflowCanvas.status_success/g)).toHaveLength(1)
  wrapper.unmount()
})
