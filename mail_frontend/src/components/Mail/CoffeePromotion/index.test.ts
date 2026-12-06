import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const recordProductEvent = vi.hoisted(() => vi.fn())
vi.mock('@/api/monitoring', () => ({ monitoringAPI: { recordProductEvent } }))
vi.mock('@/services/coffeeCopy', () => ({
  DEFAULT_COFFEE_COPY: { headline: '咖啡', body: '休息一会儿' },
  generateCoffeeCopy: vi.fn().mockResolvedValue({ headline: '咖啡', body: '休息一会儿' })
}))

import CoffeePromotion from './index.vue'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  recordProductEvent.mockReset().mockResolvedValue({ code: 0 })
})

describe('coffee promotion click tracking', () => {
  it('records actual brand clicks and keeps the original product links', async () => {
    const wrapper = mount(CoffeePromotion)
    await flushPromises()
    expect(recordProductEvent).not.toHaveBeenCalled()
    const links = wrapper.findAll('a')
    expect(links[0].attributes('href')).toBe('https://item.taobao.com/item.htm?id=1101197786422')
    expect(links[1].attributes('href')).toBe('https://item.taobao.com/item.htm?id=1102265785927')
    expect(links.every(link => link.attributes('target') === '_blank')).toBe(true)
    await links[0].trigger('click', { button: 0 })
    await links[1].trigger('click', { button: 0 })
    expect(recordProductEvent.mock.calls.map(([event]) => event.properties.provider)).toEqual([
      'luckin', 'starbucks'
    ])
    expect(recordProductEvent.mock.calls[0][0]).toMatchObject({
      event_name: 'coffee_promotion_click',
      visitor_id: localStorage.getItem('browser_instance_id'),
      session_id: sessionStorage.getItem('tab_session_id'),
      page_path: window.location.pathname,
      properties: { provider: 'luckin' }
    })
    wrapper.unmount()
  })

  it('counts middle-button activation and ignores right-button context menus', async () => {
    const wrapper = mount(CoffeePromotion)
    const link = wrapper.find('a')
    await link.trigger('auxclick', { button: 2 })
    expect(recordProductEvent).not.toHaveBeenCalled()
    await link.trigger('auxclick', { button: 1 })
    expect(recordProductEvent).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('keeps link navigation available when reporting fails', async () => {
    recordProductEvent.mockRejectedValue(new Error('tracking unavailable'))
    const wrapper = mount(CoffeePromotion)
    const event = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true })
    wrapper.find('a').element.dispatchEvent(event)
    await flushPromises()
    expect(event.defaultPrevented).toBe(false)
    expect(wrapper.findAll('a')).toHaveLength(2)
    wrapper.unmount()
  })
})
