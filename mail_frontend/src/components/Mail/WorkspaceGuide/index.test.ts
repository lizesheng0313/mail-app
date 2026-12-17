import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SparklesIcon } from '@heroicons/vue/24/outline'
import zhCN from '@/i18n/messages/zh-CN'
import MailAction from '../MailAction.vue'
import Guide from './index.vue'
import { guideProgress, resetGuides } from './progress'
import { plans, type GuidePage } from './steps'
import { guideMessages } from './guideMessages'

const post = vi.hoisted(() => vi.fn())
vi.mock('@/services/api', () => ({ default: { post } }))
const global = { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] }
const disposers: Array<() => void> = []
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const click = async (label: string) => {
  const button = [...dialog()!.querySelectorAll('button')].find(el => el.textContent === label)
  expect(button).toBeDefined()
  button!.click()
  await flushPromises()
}
const target = (key: string) => {
  const element = document.createElement('button')
  element.dataset.guide = key
  element.getBoundingClientRect = () => new DOMRect(24, 30, 32, 32)
  document.body.append(element)
  return element
}
async function enter(page: GuidePage, userId = 21) {
  const wrapper = mount(Guide, { props: { page, userId }, attachTo: document.body, global })
  disposers.push(() => wrapper.unmount())
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  post.mockReset().mockResolvedValue({ code: 0, data: { show: true } })
})
afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
  document.body.replaceChildren()
  sessionStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('includes every guided step in each lazily loaded translation', () => {
  const keys = new Set([...Object.values(plans).flat(), 'hostedRandom', 'externalRefresh'])
  for (const messages of Object.values(guideMessages)) {
    expect(new Set(Object.keys(messages.workspaceGuide))).toEqual(keys)
    expect(Object.values(messages.workspaceGuide).every(text => text.trim())).toBe(true)
  }
})

it.each(Object.keys(plans) as GuidePage[])('walks the visible %s controls without invoking an action', async page => {
  const action = vi.fn()
  for (const name of plans[page]) target(name).onclick = action
  await enter(page)
  expect(post).toHaveBeenCalledOnce()
  expect(post.mock.calls[0][0]).toBe('/users/me/workspace-guides/' + page + '/claim')
  const firstTitle = dialog()!.getAttribute('aria-label')
  expect(dialog()!.textContent).toContain('1 / ' + plans[page].length)
  await click('下一步')
  expect(dialog()!.getAttribute('aria-label')).not.toBe(firstTitle)
  await click('上一步')
  expect(dialog()!.getAttribute('aria-label')).toBe(firstTitle)
  for (let i = 1; i < plans[page].length; i++) {
    await click('下一步')
    const active = document.querySelectorAll<HTMLElement>('[data-guide-active]')
    expect(active).toHaveLength(1)
    expect(active[0].dataset.guide).toBe(plans[page][i])
  }
  await click('完成')
  expect(dialog()).toBeNull()
  expect(document.querySelector('[data-guide-active]')).toBeNull()
  expect(action).not.toHaveBeenCalled()
  await enter(page)
  expect(dialog()).toBeNull()
  expect(post).toHaveBeenCalledOnce()
})

it('resumes domain verification independently from the hosted inbox without opening or changing DNS', async () => {
  for (const name of new Set([...plans.hosted, ...plans.domains])) target(name)
  const details = target('domainDetail')
  const action = vi.fn()
  details.onclick = action
  await enter('hosted')
  await click('下一步')
  disposers.pop()!()
  await enter('domains')
  expect(dialog()?.textContent).toContain('添加域名')
  await click('下一步')
  expect(dialog()?.textContent).toContain('Cloudflare')
  await click('下一步')
  expect(details.hasAttribute('data-guide-active')).toBe(true)
  expect(dialog()?.textContent).toContain('TXT 和 MX')
  disposers.pop()!()
  await enter('hosted')
  expect(dialog()?.textContent).toContain('随机获取')
  disposers.pop()!()
  details.remove()
  await enter('domains')
  expect(document.querySelector('[data-guide-active]')?.getAttribute('data-guide')).toBe('domainVerify')
  expect(dialog()?.textContent).toContain('TXT 和 MX')
  expect(action).not.toHaveBeenCalled()
  expect(post).toHaveBeenCalledTimes(2)
})

it('waits for visible targets, skips hidden ones and respects another client’s claim', async () => {
  const hidden = target('manage')
  hidden.style.visibility = 'hidden'
  await enter('external')
  expect(post).not.toHaveBeenCalled()
  target('add')
  await flushPromises()
  expect(dialog()!.textContent).toContain('1 / 1')
  await click('跳过')
  await enter('external')
  expect(post).toHaveBeenCalledOnce()
  post.mockResolvedValueOnce({ code: 0, data: { show: false } })
  await enter('external', 22)
  expect(post).toHaveBeenCalledTimes(2)
  expect(dialog()).toBeNull()
  await enter('external', 23)
  expect(dialog()!.textContent).toContain('添加邮箱')
  dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await flushPromises()
  expect(dialog()).toBeNull()
})

it('can return to the first step and later resume the right page without consuming another claim', async () => {
  target('random')
  target('custom')
  target('shareSearch')
  target('shareSelect')
  await enter('system')
  expect(dialog()?.textContent).toContain('随机获取')
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  await flushPromises()
  expect(dialog()?.textContent).toContain('随机获取')
  expect(guideProgress(21, 'system').read()).toBe('random')
  disposers.pop()!()
  await enter('share-links')
  await click('下一步')
  disposers.pop()!()
  await enter('system')
  expect(dialog()?.textContent).toContain('随机获取')
  await click('下一步')
  disposers.pop()!()
  await enter('share-links')
  expect(dialog()?.textContent).toContain('批量删除')
  await click('完成')
  disposers.pop()!()
  await enter('system', 22)
  expect(dialog()?.textContent).toContain('随机获取')
  await click('跳过')
  disposers.pop()!()
  await enter('system')
  expect(dialog()?.textContent).toContain('自定义创建')
  expect(post).toHaveBeenCalledTimes(3)
})

it('keeps the step after outside clicks, focus changes and Escape in another control', async () => {
  target('random')
  const custom = target('custom')
  const search = document.createElement('input')
  document.body.append(search)
  await enter('system')
  await click('下一步')
  for (const el of [custom, search, document.body]) {
    el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    el.click()
  }
  search.focus()
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await flushPromises()
  expect(dialog()?.textContent).toContain('自定义创建')
  expect(guideProgress(21, 'system').read()).toBe('custom')
  await click('完成')
  expect(dialog()).toBeNull()
})

it('resumes the same step after a dialog closes or the mailbox controls return', async () => {
  const tick = async () => {
    await flushPromises()
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    await flushPromises()
  }
  const random = target('random')
  const custom = target('custom')
  await enter('system')
  await click('下一步')
  const modal = document.createElement('section')
  modal.setAttribute('aria-modal', 'true')
  document.body.append(modal)
  await tick()
  expect(dialog()?.style.visibility).toBe('hidden')
  modal.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  modal.remove()
  await tick()
  expect(dialog()?.style.visibility).not.toBe('hidden')
  expect(custom.hasAttribute('data-guide-active')).toBe(true)
  random.remove()
  custom.remove()
  await tick()
  expect(dialog()?.style.visibility).toBe('hidden')
  document.body.append(random, custom)
  await tick()
  expect(custom.hasAttribute('data-guide-active')).toBe(true)
  expect(guideProgress(21, 'system').read()).toBe('custom')
  expect(post).toHaveBeenCalledOnce()
})

it.each(Object.keys(plans) as GuidePage[])('replays %s on demand after a prior visit and resumes a paused replay', async page => {
  for (const name of plans[page]) target(name)
  post.mockResolvedValueOnce({ code: 0, data: { show: false } })
  const wrapper = await enter(page)
  expect(dialog()).toBeNull()
  expect(wrapper.find('button[aria-label="重新查看引导"]').exists()).toBe(false)
  await resetGuides(21, page)
  wrapper.vm.replay()
  await flushPromises()
  expect(dialog()!.textContent).toContain('1 / ' + plans[page].length)
  await click('下一步')
  const title = dialog()!.getAttribute('aria-label')
  disposers.pop()!()
  const resumed = await enter(page)
  expect(dialog()!.getAttribute('aria-label')).toBe(title)
  await resetGuides(21, page)
  resumed.vm.replay()
  await flushPromises()
  expect(dialog()!.textContent).toContain('1 / ' + plans[page].length)
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
  await click('跳过')
  disposers.pop()!()
  await enter(page)
  expect(dialog()).toBeNull()
  expect(post.mock.calls.map(call => call[0])).toEqual([
    '/users/me/workspace-guides/' + page + '/claim',
    '/users/me/workspace-guides/reset',
    '/users/me/workspace-guides/reset'
  ])
})

it('resumes by step name once the target appears and skips a removed target', async () => {
  target('random')
  target('refresh')
  sessionStorage.setItem('workspace-guide:21:system', 'manage')
  await enter('system')
  expect(dialog()).toBeNull()
  const group = target('manage')
  await flushPromises()
  expect(dialog()?.textContent).toContain('邮箱分组')
  disposers.pop()!()
  group.remove()
  await enter('system')
  await vi.advanceTimersByTimeAsync(1600)
  expect(dialog()?.textContent).toContain('立即刷新')
})

it('keeps a late claim for the original page and retries a failed reset without losing progress', async () => {
  target('random')
  let finish!: () => void
  post.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ code: 0, data: { show: true } }) }))
  await enter('system')
  disposers.pop()!()
  finish()
  await flushPromises()
  expect(dialog()).toBeNull()
  post.mockRejectedValueOnce(new Error('offline'))
  const hosted = await enter('hosted')
  expect(dialog()).toBeNull()
  expect(sessionStorage.getItem('workspace-guide:21:hosted')).toBeNull()
  expect(sessionStorage.getItem('workspace-guide:21:system')).toBe('random')
  post.mockRejectedValueOnce(new Error('offline'))
  await expect(resetGuides(21, 'hosted')).rejects.toThrow('offline')
  expect(guideProgress(21, 'system').read()).toBe('random')
  await resetGuides(21, 'hosted')
  hosted.vm.replay()
  await flushPromises()
  await vi.advanceTimersByTimeAsync(1600)
  expect(dialog()?.textContent).toContain('随机获取')
  expect(document.querySelector('[data-guide-active]')?.getAttribute('data-guide')).toBe('random')
})

it('resets all five pages only for the current account and ignores claims started before the reset', async () => {
  let finish!: () => void
  post.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ code: 0, data: { show: false } }) }))
  const pendingClaim = guideProgress(21, 'system').claim()
  guideProgress(21, 'external').remember('more')
  guideProgress(21, 'hosted').finish()
  guideProgress(21, 'domains').remember('domainVerify')
  guideProgress(21, 'share-links').finish()
  guideProgress(22, 'domains').remember('domainVerify')
  await resetGuides(21, 'domains')
  finish()
  await pendingClaim
  expect(guideProgress(21, 'domains').read()).toBe('domainAdd')
  expect(guideProgress(22, 'domains').read()).toBe('domainVerify')
  for (const page of ['system', 'hosted', 'external', 'share-links'] as const) {
    const progress = guideProgress(21, page)
    expect(progress.read()).toBeNull()
    expect(await progress.claim()).toBe(plans[page][0])
  }
})

it('exposes icon labels on hover and focus and hides them on exit or Escape', async () => {
  const wrapper = mount(MailAction, { props: { icon: SparklesIcon, label: '随机获取' }, attachTo: document.body })
  disposers.push(() => wrapper.unmount())
  const button = wrapper.get('button')
  expect(button.attributes('aria-label')).toBe('随机获取')
  expect(button.get('.sr-only').text()).toBe('随机获取')
  expect(button.find('svg').exists()).toBe(true)
  const tooltip = () => document.querySelector('[role="tooltip"]')
  await wrapper.get('div').trigger('mouseenter')
  expect(tooltip()?.textContent).toBe('随机获取')
  await wrapper.get('div').trigger('mouseleave')
  expect(tooltip()).toBeNull()
  await button.trigger('focusin')
  expect(tooltip()?.textContent).toBe('随机获取')
  await button.trigger('keydown', { key: 'Escape' })
  expect(tooltip()).toBeNull()
})
