import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  clearPasswordCooldown,
  readPasswordCooldown,
  savePasswordCooldown
} from '@/services/passwordCooldown'

export const usePasswordCooldown = (email: () => string) => {
  const now = ref(Date.now())
  const deadline = ref(0)
  let timer: ReturnType<typeof setInterval> | undefined
  const remaining = computed(() => Math.max(0, Math.ceil((deadline.value - now.value) / 1000)))

  watch(email, value => {
    now.value = Date.now()
    deadline.value = readPasswordCooldown(value)
  }, { immediate: true })

  const start = (seconds: number) => {
    if (seconds > 0) {
      now.value = Date.now()
      deadline.value = savePasswordCooldown(email(), seconds)
    }
  }
  const clear = () => {
    clearPasswordCooldown(email())
    deadline.value = 0
  }

  onMounted(() => {
    timer = setInterval(() => { now.value = Date.now() }, 250)
  })
  onBeforeUnmount(() => clearInterval(timer))

  return { remaining, start, clear }
}
