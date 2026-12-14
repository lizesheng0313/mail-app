import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import BaseInput from './BaseInput/index.vue'
import CustomSelect from './CustomSelect/index.vue'

const cases = [
  { size: undefined, height: 'h-[46px]' },
  { size: 'xs', height: 'h-7' },
  { size: 'compact', height: 'h-8' },
  { size: 'sm', height: 'h-10' },
  { size: 'md', height: 'h-[46px]' },
  { size: 'lg', height: 'h-[58px]' }
] as const

it.each(cases)('matches input and select border boxes for size $size', async ({ size, height }) => {
  const input = mount(BaseInput, { props: { size } })
  const select = mount(CustomSelect, { props: { size, options: [], modelValue: '' } })
  const button = select.get('[role="combobox"]')
  const heights = (classes: string[]) => classes.filter(name => /^(min-|max-)?h-/.test(name))
  expect(heights(button.classes())).toEqual([height])
  expect(button.classes()).toContain('box-border')
  for (const type of ['text', 'date', 'time', 'datetime-local'] as const) {
    await input.setProps({ type })
    const field = input.get('input')
    expect(heights(field.classes())).toEqual([height])
    expect(field.classes()).toContain('box-border')
  }
  input.unmount()
  select.unmount()
})
