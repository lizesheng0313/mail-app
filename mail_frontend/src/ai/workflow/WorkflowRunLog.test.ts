import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import Log from './WorkflowRunLog.vue'
import Panel from './WorkflowRunLogPanel.vue'
import { elapsed, formatDuration } from './execution'
const screenshots = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/workflow', () => ({ workflowApi: { getScreenshot: screenshots.get } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'zh-CN' } }) }))

describe('execution log panel', () => {
  it('shows verified pairs outside the raw logs and clears previous results', async () => {
    const binding = { primary_address: 'outlook@example.test', auxiliary_address: 'recovery@example.test', bound_at: 1797483665677, scope: 'root' }
    const wrapper = mount(Panel, { props: { open: false, status: 'completed', logs: [], bindings: [binding] } })
    expect(wrapper.text()).toContain(binding.primary_address)
    expect(wrapper.text()).toContain(binding.auxiliary_address)
    expect(wrapper.get('time').text()).toBeTruthy()
    await wrapper.setProps({ open: true })
    expect(wrapper.get('[role="log"]').text()).not.toContain(binding.auxiliary_address)
    await wrapper.setProps({ bindings: [] })
    expect(wrapper.text()).not.toContain(binding.primary_address)
    wrapper.unmount()
  })

  it('filters the bottom log by node, keeps actual output, and removes redundant success text', async () => {
    const wrapper = mount(Panel, { props: {
      open: true, status: 'completed', nodeId: 'step:a', nodeTitle: '处理标题',
      logs: [
        { id: 1, node_id: 'step:a', step_name: '处理标题', message: '执行成功', level: 'INFO', status: 'success' },
        { id: 2, node_id: 'step:b', step_name: '输出结果', message: 'INVOICE', level: 'INFO', status: 'success' }
      ]
    } })
    expect(wrapper.get('[role="log"]').text()).toContain('处理标题')
    expect(wrapper.get('[role="log"]').text()).not.toContain('执行成功')
    expect(wrapper.text()).not.toContain('INVOICE')
    await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.allLogs')!.trigger('click')
    expect(wrapper.emitted('update:nodeId')).toEqual([['']])
    await wrapper.setProps({ nodeId: '' })
    expect(wrapper.text()).toContain('INVOICE')
    await wrapper.get('[aria-label="workflowCanvas.collapseLogs"]').trigger('click')
    expect(wrapper.emitted('update:open')).toEqual([[false]])
    await wrapper.setProps({ open: false })
    expect(wrapper.find('[role="log"]').exists()).toBe(false)
    wrapper.unmount()
  })
  it('loads screenshots through authentication only on click, rejects unknown references, and releases previews', async () => {
    const create = vi.fn(() => 'blob:owned-preview'), revoke = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }))
    screenshots.get.mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    const log = { id: 1, message: '截图', level: 'INFO', screenshot_url: '/uploads/automation_screenshots/screenshot_41_0123abcd.png' }
    const wrapper = mount(Log, { props: { status: 'success', logs: [log, { ...log, id: 2, screenshot_url: 'file:///private.png' }] } })
    expect(wrapper.findAll('button')).toHaveLength(1)
    expect(screenshots.get).not.toHaveBeenCalled()
    await wrapper.get('button').trigger('click'); await flushPromises()
    await vi.waitFor(() => expect(screenshots.get).toHaveBeenCalledExactlyOnceWith('screenshot_41_0123abcd.png', expect.any(AbortSignal)))
    expect(wrapper.get('img').attributes('src')).toBe('blob:owned-preview')
    await wrapper.setProps({ logs: [] })
    expect(revoke).toHaveBeenCalledWith('blob:owned-preview')
    wrapper.unmount(); vi.unstubAllGlobals()
  })

  it('keeps zero timing, does not invent skipped timing, and freezes terminal durations', () => {
    expect(formatDuration(0)).toBe('0 ms')
    expect(formatDuration(1234)).toBe('1.23 s')
    expect(formatDuration(null)).toBe('—')
    expect(elapsed({ status: 'running', started_at: 100 }, 450)).toBe(350)
    expect(elapsed({ status: 'success', duration_ms: 25, started_at: 100 }, 450)).toBe(25)
    expect(elapsed({ status: 'skipped', duration_ms: 0 }, 450)).toBeUndefined()
  })

  it('shows node logs and preserves the reading position when new entries arrive', async () => {
    const log = { id: 1, created_at: 1000, node_id: 'step:a', level: 'INFO', status: 'success',
      message: '执行成功', duration_ms: 1234 }
    const wrapper = mount(Log, { props: { status: 'success', duration: 1500, logs: [log] } })
    expect(wrapper.text()).toContain('执行成功')
    expect(wrapper.text()).toContain('1.23 s')
    const area = wrapper.get('[role="log"]')
    Object.defineProperties(area.element, {
      scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 }
    })
    area.element.scrollTop = 100
    await area.trigger('scroll')
    await wrapper.setProps({ logs: [log, { ...log, id: 2 }] })
    await flushPromises()
    expect(area.element.scrollTop).toBe(100)
    expect(wrapper.text()).toContain('1.50 s')
    expect(wrapper.findAll('[data-log-id]')).toHaveLength(2)
    expect(wrapper.get('[role="log"]').element.scrollTop).toBe(100)
    await wrapper.setProps({ status: 'failed', logs: [{ ...log, id: 3, status: 'failed', message: '连接失败' }] })
    expect(wrapper.get('[data-log-id="3"]').text()).toContain('连接失败')
    expect(wrapper.find('[data-log-id="3"] .text-red-600').exists()).toBe(true)
    wrapper.unmount()
  })
})
