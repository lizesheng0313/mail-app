<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  ArrowRightIcon, ArrowUpRightIcon, BoltIcon, CheckIcon, ChevronDownIcon,
  EnvelopeIcon, GlobeAltIcon, InboxStackIcon, LinkIcon
} from '@heroicons/vue/24/outline'
import { mailboxCards, providers, samples, shareUrl, topics, topicUrl, type MailboxKey, type Topic } from './content'
import './landing.css'

const props = defineProps<{ topic: Topic; signedIn: boolean }>()
const page = topics[props.topic]
const brand = props.topic === 'mail-client'
const icons = { 'temp-mail': BoltIcon, 'domain-mail': GlobeAltIcon, 'external-mail': InboxStackIcon }
const initial = page.example === 'temp-mail' || page.example === 'domain-mail' ? page.example : 'external-mail'
const choice = ref<MailboxKey>(initial)
const medium = computed(() => brand ? choice.value : page.example)
const sample = computed(() => samples[medium.value])
const expanded = ref(-1)
const copied = ref<'idle' | 'done' | 'manual'>('idle')
const currentShare = shareUrl(props.topic)
const links: Topic[] = ['temp-mail', 'domain-mail', 'external-mail', ...providers, 'email-automation']
const workspace = computed(() => props.signedIn ? '/user' : '/workspace')

function preloadWorkspace() {
  document.dispatchEvent(new Event('mail:preload-workspace'))
}

let cancelIdle: (() => void) | undefined
onMounted(() => {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  if (connection?.saveData || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')) return
  const prepare = () => { if (!document.hidden) preloadWorkspace() }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(prepare, { timeout: 2000 })
    cancelIdle = () => window.cancelIdleCallback(id)
  } else {
    const id = window.setTimeout(prepare, 400)
    cancelIdle = () => window.clearTimeout(id)
  }
})
onUnmounted(() => cancelIdle?.())

function choose(key: MailboxKey) {
  choice.value = key
  expanded.value = -1
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(currentShare)
    copied.value = 'done'
  } catch {
    copied.value = 'manual'
  }
}
</script>

<template>
  <main lang="zh-CN" class="mail-landing" :data-product="choice" itemscope itemtype="https://schema.org/WebPage">
    <header class="landing-nav">
      <div class="landing-frame">
        <RouterLink class="landing-brand" to="/">
          <svg width="37" height="37" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M3 15 5 4Q6 2 8 3L16 8Q20 7 24 8L32 3Q35 2 35 5L37 16V27Q37 36 27 36H13Q3 36 3 27Z" fill="currentColor"/>
            <path d="m6 22 12 7q2 1 4 0l12-7" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round"/>
            <path d="M12 15V18M28 15V18M19 20L20 21 21 20" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>
          </svg>
          肥猫猫邮箱
        </RouterLink>
        <nav aria-label="官网导航">
          <RouterLink to="/open-platform">开放平台</RouterLink>
          <RouterLink class="landing-download" to="/download"><span>下载<span class="landing-wide">客户端</span></span></RouterLink>
          <RouterLink class="landing-workspace" :to="workspace" @pointerenter="preloadWorkspace" @focus="preloadWorkspace">
            <span><span class="landing-wide">进入</span>工作台</span> <ArrowUpRightIcon />
          </RouterLink>
        </nav>
      </div>
    </header>

    <div class="landing-hero">
      <div class="landing-frame">
        <div class="landing-intro">
          <svg class="landing-illustration" viewBox="0 0 920 180" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M-14 96C50 139 134 68 91 48S39 111 192 140M936 118C850 161 780 82 836 62C874 49 848 140 720 140"
              stroke-opacity=".4" stroke-width="1.6" stroke-dasharray="5 7" stroke-linecap="round"/>
            <g transform="translate(53 53) rotate(-15)" stroke-width="2">
              <rect width="55" height="38" rx="8" fill="var(--wash)"/>
              <path d="M2 6 24 22Q28 25 32 22L53 6"/>
            </g>
            <g transform="translate(790 35) rotate(12)" stroke-width="2" stroke-linejoin="round">
              <path d="M0 26 60 0 42 54 28 35 16 44 18 30Z" fill="var(--wash)"/>
              <path d="M18 30 60 0 28 35"/>
            </g>
            <path d="M153 47v15m-7.5-7.5h15M760 95v12m-6-6h12" stroke-opacity=".55" stroke-width="3" stroke-linecap="round"/>
          </svg>
          <h1 itemprop="name"><span>{{ page.title }}</span><span>{{ page.focus }}</span></h1>
          <div v-if="'highlights' in page" class="landing-highlights">
            <span v-for="highlight in page.highlights" :key="highlight">{{ highlight }}</span>
          </div>
          <div v-else class="landing-highlights">
            <RouterLink to="/share-links">邮箱分享</RouterLink>
            <RouterLink to="/user/external-bulk-send">AI 写信</RouterLink>
            <RouterLink to="/email-automation/">邮件自动处理</RouterLink>
          </div>
        </div>
        <div v-if="brand" class="landing-choices" role="group" aria-label="邮箱类型">
          <button v-for="card in mailboxCards" :key="card.key" type="button" :data-product="card.key"
            :aria-pressed="choice === card.key" aria-controls="landing-preview" @click="choose(card.key)">
            <span class="landing-symbol"><component :is="icons[card.key]" /></span>
            <span class="landing-check" aria-hidden="true"><CheckIcon v-if="choice === card.key" /></span>
            <strong>{{ topics[card.key].label }}</strong>
            <span class="landing-detail">{{ card.detail }}</span>
          </button>
        </div>

        <section id="landing-preview" aria-label="示例收件箱">
          <div class="landing-label">
            <div aria-live="polite">
              <h2><EnvelopeIcon />{{ sample.label }}</h2>
              <span class="landing-caption">{{ medium === 'email-automation' ? '示例处理结果' : '示例收件箱' }}<template v-if="medium === 'temp-mail'"> · cloud83@example.com</template></span>
            </div>
            <RouterLink class="landing-action" :to="sample.target"
              @pointerenter="sample.target === '/workspace' && preloadWorkspace()" @focus="sample.target === '/workspace' && preloadWorkspace()">
              {{ sample.action }} <ArrowRightIcon />
            </RouterLink>
          </div>
          <div v-for="([sender, subject, time, content], index) in sample.mail" :key="medium + index" class="landing-row">
            <button type="button" :aria-controls="'landing-letter-' + index" :aria-expanded="expanded === index"
              @click="expanded = expanded === index ? -1 : index">
              <span class="landing-address">{{ sender }}</span>
              <span class="landing-subject">{{ subject }}</span>
              <time>{{ time }}</time>
              <ChevronDownIcon />
            </button>
            <div :id="'landing-letter-' + index" :hidden="expanded !== index" class="landing-letter">{{ content }}</div>
          </div>
          <div v-if="!brand" class="landing-context">
            <RouterLink to="/">全部邮箱服务</RouterLink>
            <RouterLink v-if="'help' in page" :to="{ path: '/about', query: { help: page.help[0] } }">{{ page.help[1] }}</RouterLink>
            <RouterLink v-if="topic === 'domain-mail'" to="/user/mailboxes/hosted">域名收件箱</RouterLink>
            <RouterLink v-else-if="topic === 'email-automation'" to="/open-platform">开放 API</RouterLink>
            <RouterLink v-else-if="topic === 'temp-mail'" to="/share-links">我的分享</RouterLink>
            <RouterLink v-else to="/user/external-batch-verify">批量验号</RouterLink>
          </div>
        </section>
      </div>
    </div>
    <footer class="landing-frame">
      <div class="landing-bottom">
        <nav aria-label="产品专题">
          <RouterLink v-for="key in links" :key="key" :to="topicUrl(key)">{{ topics[key].label }}</RouterLink>
        </nav>
        <button class="landing-share" type="button" @click="copyLink">
          <CheckIcon v-if="copied === 'done'" /><LinkIcon v-else />
          <span aria-live="polite">{{ copied === 'done' ? '链接已复制' : '复制分享链接' }}</span>
        </button>
      </div>
      <input v-if="copied === 'manual'" class="landing-manual" aria-label="分享链接" readonly
        :value="currentShare" @focus="($event.target as HTMLInputElement).select()" />
      <nav class="landing-legal" aria-label="网站服务">
        <RouterLink to="/download">客户端下载</RouterLink>
        <RouterLink to="/about">帮助中心</RouterLink>
        <RouterLink to="/privacy-policy">隐私政策</RouterLink>
        <RouterLink to="/terms-of-service">服务条款</RouterLink>
      </nav>
    </footer>
  </main>
</template>
