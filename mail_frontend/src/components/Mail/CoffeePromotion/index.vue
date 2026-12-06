<template>
  <div class="m-auto w-full max-w-60 flex-col gap-5 py-6">
    <div class="text-center">
      <p class="text-base font-semibold leading-7 text-gray-800">{{ coffeeCopy.headline }}</p>
      <p class="mt-2 text-sm leading-6 text-gray-500">{{ coffeeCopy.body }}</p>
    </div>
    <div class="grid grid-cols-2 gap-3">
      <a
        v-for="product in products"
        :key="product.url"
        :href="product.url"
        target="_blank"
        rel="noopener noreferrer"
        @click="trackProductEvent('coffee_promotion_click', { provider: product.provider })"
        @auxclick.middle="trackProductEvent('coffee_promotion_click', { provider: product.provider })"
        class="block overflow-hidden rounded-xl transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-600"
      >
        <img
          :src="product.image"
          :alt="product.name"
          width="640"
          height="640"
          decoding="async"
          class="aspect-square w-full object-contain"
        />
      </a>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import luckinImage from '@/assets/img/coffee/luckin-main.jpeg'
import starbucksImage from '@/assets/img/coffee/starbucks-main.png'
import { DEFAULT_COFFEE_COPY, generateCoffeeCopy } from '@/services/coffeeCopy'
import { trackProductEvent } from '@/services/productAnalytics'

const coffeeCopy = ref({ ...DEFAULT_COFFEE_COPY })
let disposed = false
onMounted(async () => {
  try {
    const generated = await generateCoffeeCopy()
    if (!disposed) coffeeCopy.value = generated
  } catch { /* Keep the default copy when the request fails. */ }
})
onUnmounted(() => { disposed = true })

const products = [
  {
    provider: 'luckin',
    name: '瑞幸咖啡 · 淘宝',
    image: luckinImage,
    url: 'https://item.taobao.com/item.htm?id=1101197786422'
  },
  {
    provider: 'starbucks',
    name: '星巴克 · 淘宝',
    image: starbucksImage,
    url: 'https://item.taobao.com/item.htm?id=1102265785927'
  }
]
</script>
