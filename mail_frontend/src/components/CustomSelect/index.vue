<template>
  <div ref="selectRef" class="relative">
    <input
      v-if="searchable"
      ref="triggerRef"
      v-bind="triggerAttrs"
      type="text"
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      aria-autocomplete="list"
      :maxlength="maxLength"
      :placeholder="placeholder"
      :value="query || selected?.label || selectedLabel || ''"
      @click="openSearch"
      @input="onSearch"
    />
    <button
      v-else
      ref="triggerRef"
      v-bind="triggerAttrs"
      type="button"
      @click="toggleDropdown"
    >
      <span class="block truncate">{{ selected?.label ?? placeholder }}</span>
    </button>
    <span class="absolute inset-y-0 right-0 flex items-center pointer-events-none" :class="controlSizes[size].arrow">
      <ChevronDownIcon class="select-arrow" :class="{ 'rotate-180': isOpen }" />
    </span>

    <Teleport :to="portal">
      <transition name="select-popover">
        <div
          v-if="isOpen"
          :id="listId"
          ref="dropdownRef"
          role="listbox"
          :aria-label="ariaLabel"
          class="custom-select-list"
          :style="dropdownStyle"
          @mousedown.prevent
        >
          <div v-if="searchable && !options.length" role="status" class="px-3 py-2 text-gray-500">
            {{ emptyText }}
          </div>
          <template v-for="(option, index) in options" :key="option.value">
            <div v-if="option.group && option.group !== options[index - 1]?.group" aria-hidden="true"
              class="break-words bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
              {{ option.group }}
            </div>
            <button
              :id="listId + '-' + index"
              type="button"
              role="option"
              tabindex="-1"
              :aria-selected="option.value === modelValue"
              :aria-label="option.group ? option.group + ' · ' + option.label : undefined"
              class="custom-select-option"
              :class="{ 'bg-primary-50 text-primary-700': option.value === modelValue, 'bg-gray-100': index === activeIndex && option.value !== modelValue }"
              @pointermove="activeIndex = index"
              @click="selectOption(option)"
            >
              <span class="block truncate" :class="{ 'pl-4': option.group }">{{ option.label }}</span>
            </button>
          </template>
        </div>
      </transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useId, watch } from 'vue'
import { ChevronDownIcon } from '@heroicons/vue/24/outline'
import { controlSizes, defaultControlSize, type ControlSize } from '../controlSizes'

interface Option {
  label: string
  value: string | number
  group?: string
}

interface Props {
  modelValue: string | number
  options: readonly Option[]
  id?: string
  ariaLabel?: string
  ariaInvalid?: boolean
  placeholder?: string
  placement?: 'top' | 'bottom'
  size?: ControlSize
  disabled?: boolean
  query?: string
  selectedLabel?: string
  emptyText?: string
  maxLength?: number
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请选择',
  placement: 'bottom',
  size: defaultControlSize,
  disabled: false
})

const emit = defineEmits<{
  'update:modelValue': [value: string | number]
  change: [value: string | number]
  search: [query: string]
  focus: [event: FocusEvent]
  blur: [event: FocusEvent]
}>()

const listId = useId()
const portal = shallowRef<Element | string>('body')
const isOpen = ref(false)
const activeIndex = ref(0)
const triggerRef = ref<HTMLButtonElement | HTMLInputElement>()
const selectRef = ref<HTMLElement>()
const dropdownRef = ref<HTMLElement>()
const dropdownStyle = ref<Record<string, string>>({})

// Supplying a query opts into a single editable combobox. Only option selection changes the model.
const searchable = computed(() => props.query !== undefined)
const selected = computed(() => props.options.find(option => option.value === props.modelValue))
const triggerAttrs = computed(() => {
  const disabledClass = props.disabled
    ? 'cursor-not-allowed bg-gray-50 text-gray-500 opacity-75'
    : searchable.value ? 'cursor-text bg-white' : 'cursor-pointer bg-white'
  const size = controlSizes[props.size]
  return {
    id: props.id,
    role: 'combobox',
    disabled: props.disabled,
    onFocus: (event: FocusEvent) => emit('focus', event),
    onBlur: (event: FocusEvent) => { close(); emit('blur', event) },
    onKeydown,
    'aria-label': props.ariaLabel,
    'aria-invalid': props.ariaInvalid,
    'aria-expanded': isOpen.value,
    'aria-controls': isOpen.value ? listId : undefined,
    'aria-activedescendant': isOpen.value && props.options.length ? listId + '-' + activeIndex.value : undefined,
    class: [
      `custom-select-trigger box-border ${size.base} ${size.select} ${disabledClass}`,
      { 'border-primary-500 ring-2 ring-primary-500': isOpen.value && !props.disabled, '!border-red-400': props.ariaInvalid }
    ]
  }
})

// 切换下拉状态
const updateDropdownPosition = () => {
  if (!isOpen.value || !selectRef.value) return
  const rect = selectRef.value.getBoundingClientRect()
  const dropdownHeight = Math.min(dropdownRef.value?.scrollHeight || 240, 240)
  const width = Math.max(rect.width, dropdownRef.value?.offsetWidth || 0)
  const spaceBelow = window.innerHeight - rect.bottom
  const shouldOpenTop =
    props.placement === 'top' || (spaceBelow < dropdownHeight + 8 && rect.top > spaceBelow)
  const top = shouldOpenTop
    ? Math.max(8, rect.top - dropdownHeight - 4)
    : Math.min(window.innerHeight - 8, rect.bottom + 4)

  dropdownStyle.value = {
    left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
    top: `${top}px`,
    minWidth: `${Math.min(rect.width, window.innerWidth - 16)}px`,
    maxHeight: `${Math.min(240, (shouldOpenTop ? rect.top : spaceBelow) - 12)}px`,
    transformOrigin: shouldOpenTop ? 'bottom' : 'top'
  }
}

function close() {
  isOpen.value = false
}

function toggleDropdown() {
  if (isOpen.value) return close()
  if (props.disabled || (!searchable.value && !props.options.length)) return
  triggerRef.value?.focus({ preventScroll: true })
  portal.value = document.fullscreenElement || 'body'
  activeIndex.value = Math.max(0, props.options.findIndex(option => option.value === props.modelValue))
  isOpen.value = true
}

function openSearch() {
  if (isOpen.value || props.disabled) return
  toggleDropdown()
  if (!props.query && (selected.value || props.selectedLabel) && triggerRef.value instanceof HTMLInputElement) triggerRef.value.select()
}

function onSearch(event: Event) {
  if (props.disabled) return
  if (!isOpen.value) toggleDropdown()
  activeIndex.value = 0
  emit('search', (event.target as HTMLInputElement).value)
}

function revealActive() {
  const list = dropdownRef.value
  const item = list?.querySelectorAll<HTMLElement>('[role="option"]')[activeIndex.value]
  if (!list || !item) return
  if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop
  else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight
  }
}

function onKeydown(event: KeyboardEvent) {
  const { key } = event
  if (event.isComposing || (searchable.value && [' ', 'Home', 'End'].includes(key))) return
  if (!isOpen.value && !['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) return
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape', 'Enter', ' '].includes(key)) return
  event.preventDefault()
  event.stopPropagation()
  if (!isOpen.value) return searchable.value ? openSearch() : toggleDropdown()
  if (key === 'Escape') return close()
  if (!props.options.length) return
  if (key === 'Enter' || key === ' ') return selectOption(props.options[activeIndex.value])
  const last = props.options.length - 1
  if (key === 'Home') activeIndex.value = 0
  else if (key === 'End') activeIndex.value = last
  else activeIndex.value = Math.min(last, Math.max(0, activeIndex.value + (key === 'ArrowDown' ? 1 : -1)))
  revealActive()
}

// 选择选项
const selectOption = (option: Option) => {
  if (props.disabled || !isOpen.value) return
  close()
  if (option.value === props.modelValue) {
    if (props.query) emit('search', '')
    return
  }
  emit('update:modelValue', option.value)
  emit('change', option.value)
}

// 点击外部关闭
const handleClickOutside = (event: MouseEvent) => {
  const target = event.target as Node
  if (
    selectRef.value &&
    !selectRef.value.contains(target) &&
    !dropdownRef.value?.contains(target)
  ) {
    isOpen.value = false
  }
}

watch(() => [props.disabled, props.options.length], () => {
  if (props.disabled || (!searchable.value && !props.options.length)) close()
  else activeIndex.value = Math.max(0, Math.min(activeIndex.value, props.options.length - 1))
})

watch([isOpen, () => props.options], () => {
  if (!isOpen.value) return
  updateDropdownPosition()
  nextTick(revealActive)
}, { flush: 'post' })

watch(isOpen, (open, _, cleanup) => {
  if (!open) return
  document.addEventListener('click', handleClickOutside)
  document.addEventListener('fullscreenchange', close)
  window.addEventListener('resize', updateDropdownPosition)
  window.addEventListener('scroll', updateDropdownPosition, true)
  cleanup(() => {
    document.removeEventListener('click', handleClickOutside)
    document.removeEventListener('fullscreenchange', close)
    window.removeEventListener('resize', updateDropdownPosition)
    window.removeEventListener('scroll', updateDropdownPosition, true)
  })
})
</script>

<style scoped>
.select-popover-enter-active { transition: opacity .15s ease-out, transform .15s ease-out; }
.select-popover-leave-active { transition: opacity .075s ease-in, transform .075s ease-in; }
.select-popover-enter-from, .select-popover-leave-to { opacity: 0; transform: scale(.95); }

.select-arrow { @apply h-4 w-4 text-gray-400 transition-transform duration-200; }
.custom-select-trigger {
  @apply relative block w-full border border-gray-300 py-0 text-left focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500;
}
.custom-select-list {
  @apply fixed z-[12000] w-max max-w-[calc(100vw-16px)] max-h-60 overflow-auto overscroll-contain rounded-md bg-white py-1 text-sm text-gray-900 shadow-lg ring-1 ring-black/5 focus:outline-none;
}
.custom-select-option {
  @apply block w-full px-3 py-2 text-left transition-colors focus:outline-none;
}
</style>
