import type { DOMWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

// Vue Test Utils 部分用例在组件内渲染 Teleport，其余挂到 body。
export async function chooseOption(trigger: Pick<DOMWrapper<Element>, 'element' | 'trigger'>, label: string) {
  await trigger.trigger('click')
  const id = trigger.element.getAttribute('aria-controls')
  const list = id && (trigger.element.parentElement?.querySelector('[role="listbox"]') || document.getElementById(id))
  if (!list || list.id !== id) throw new Error('下拉未展开')
  const option = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'))
    .find(item => item.textContent?.trim() === label)
  if (!option) throw new Error(`缺少选项 ${label}`)
  option.click()
  await nextTick()
}
