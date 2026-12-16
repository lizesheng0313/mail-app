import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import Log from './WorkflowRunLog.vue'
import { elapsed, formatDuration } from './execution'
const screenshots = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/workflow', () => ({ workflowApi: { getScreenshot: screenshots.get } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'zh-CN' } }) }))

describe('execution log panel', () => {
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
