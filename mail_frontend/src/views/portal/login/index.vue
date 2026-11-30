<template>
  <div
    class="min-h-screen bg-gray-50 flex items-center justify-center px-4 sm:px-6 lg:px-8"
    :class="isRegisterMode ? 'py-5 sm:py-6' : 'py-12'"
  >
    <div class="fixed right-4 top-4 z-40">
      <LanguageSwitcher />
    </div>
    <div
      v-if="wechatLoading && !wechatQrVisible"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-black/20 backdrop-blur-[1px]"
      aria-live="polite"
      aria-label="Loading"
    >
      <div class="rounded-xl bg-white/95 p-4 shadow-xl">
        <svg class="h-8 w-8 animate-spin text-green-600" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="3" opacity="0.2" />
          <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
        </svg>
      </div>
    </div>
    <!-- 消息提示 -->
    <div v-if="message" class="fixed top-4 right-4 z-50">
      <div :class="[
        'px-6 py-4 rounded-lg shadow-lg border-l-4 max-w-sm',
        messageType === 'success' ? 'bg-primary-50 border-success-400 text-success-800' : 'bg-red-50 border-red-400 text-red-800'
      ]">
        <div class="flex items-center">
          <svg v-if="messageType === 'success'" class="h-5 w-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
            <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd" />
          </svg>
          <svg v-else class="h-5 w-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
            <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clip-rule="evenodd" />
          </svg>
          <span class="font-medium">{{ message }}</span>
        </div>
      </div>
    </div>
    <div v-if="wechatQrVisible" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div class="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
        <h3 class="text-xl font-semibold text-gray-900">{{ t('login.wechatQrTitle') }}</h3>
        <p class="mt-2 text-sm leading-6 text-gray-600">{{ t('login.wechatQrDesc') }}</p>
        <div class="mx-auto mt-5 flex h-56 w-56 items-center justify-center rounded-xl border border-gray-200 bg-white p-3">
          <img v-if="wechatQrUrl" :src="wechatQrUrl" alt="微信小程序登录二维码" class="h-full w-full object-contain" />
          <span v-else class="text-sm text-gray-500">{{ t('login.wechatQrLoading') }}</span>
        </div>
        <p v-if="wechatStatusMessage" role="status" class="mt-3 text-sm text-gray-600">{{ wechatStatusMessage }}</p>
        <button
          type="button"
          class="mt-5 w-full rounded-lg bg-primary-600 px-4 py-3 text-sm font-medium text-white disabled:opacity-50"
          :disabled="checkingWechatStatus"
          @click="checkWechatStatus?.()"
        >
          {{ checkingWechatStatus ? t('login.wechatCheckingStatus') : t('login.wechatCheckStatus') }}
        </button>
        <button
          type="button"
          class="mt-3 w-full rounded-lg border border-gray-300 px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
          @click="stopWechatLogin"
        >
          {{ t('login.wechatQrCancel') }}
        </button>
      </div>
    </div>
    <div v-if="wechatChoiceVisible" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h3 class="text-xl font-semibold text-gray-900">{{ t('login.wechatAccountChoiceTitle') }}</h3>
            <p class="mt-2 text-sm leading-6 text-gray-600">{{ t('login.wechatAccountChoiceDesc') }}</p>
          </div>
          <button type="button" class="text-2xl leading-none text-gray-400 hover:text-gray-700" @click="closeWechatChoice">&times;</button>
        </div>

        <div v-if="wechatChoiceError" class="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {{ wechatChoiceError }}
        </div>

        <div v-if="wechatBindMode" class="mt-5 space-y-4">
          <div>
            <label class="mb-2 block text-sm font-medium text-gray-900">{{ t('login.wechatBindEmail') }}</label>
            <BaseInput
              v-model="wechatBindEmail"
              type="email"
              autocomplete="email"
              :placeholder="t('login.emailPlaceholder')"
              :disabled="wechatCompleting"
            />
          </div>
          <div>
            <label class="mb-2 block text-sm font-medium text-gray-900">{{ t('login.wechatBindPassword') }}</label>
            <BaseInput
              v-model="wechatBindPassword"
              type="password"
              autocomplete="current-password"
              :placeholder="t('login.passwordPlaceholder')"
              :disabled="wechatCompleting"
            />
          </div>
          <div class="flex gap-3">
            <button
              type="button"
              class="flex-1 rounded-lg border border-gray-300 px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              :disabled="wechatCompleting"
              @click="wechatBindMode = false"
            >
              {{ t('login.wechatBackToChoice') }}
            </button>
            <button
              type="button"
              class="flex-1 rounded-lg bg-primary-600 px-4 py-3 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
              :disabled="wechatCompleting || wechatPasswordCooldown > 0"
              @click="completeWechatChoice('bind')"
            >
              {{ wechatPasswordCooldown > 0 ? t('login.retryAfter', { seconds: wechatPasswordCooldown }) : (wechatCompleting ? t('login.wechatCompleting') : t('login.wechatBindConfirm')) }}
            </button>
          </div>
        </div>

        <div v-else class="mt-6 space-y-3">
          <button
            type="button"
            class="w-full rounded-lg border border-gray-300 px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
            @click="wechatBindMode = true"
          >
            {{ t('login.wechatBindExisting') }}
          </button>
          <button
            type="button"
            class="w-full rounded-lg bg-green-600 px-4 py-3 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
            :disabled="wechatCompleting"
            @click="completeWechatChoice('create')"
          >
            {{ wechatCompleting ? t('login.wechatCompleting') : t('login.wechatCreateNew') }}
          </button>
        </div>
      </div>
    </div>
    <div class="w-full max-w-4xl">
      <div class="text-center" :class="isRegisterMode ? 'mb-5' : 'mb-8'">
        <h2 class="text-3xl font-bold text-black" :class="isRegisterMode ? 'mt-0' : 'mt-6'">{{ t('pageHeader.siteName') }}</h2>
        <p class="mt-2 text-sm text-black">
          {{ isResetMode ? t('login.subtitleReset') : (isLoginMode ? t('login.subtitleLogin') : t('login.subtitleRegister')) }}
        </p>
      </div>

      <div
        class="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white shadow-lg"
        :class="isRegisterMode ? 'p-6' : 'p-8'"
      >
        <div
          v-if="saveGuestMailboxMode"
          class="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm leading-6 text-green-800"
        >
          {{ t('login.saveGuestMailboxNotice') }}
        </div>
        <form @submit.prevent="handleSubmit" :class="isRegisterMode ? 'space-y-4' : 'space-y-6'">
          <div>
            <label for="email" class="block text-sm font-medium text-black mb-2">{{ t('login.emailLabel') }}</label>
            <BaseInput
              id="email"
              v-model="form.email"
              type="email"
              required
              :placeholder="t('login.emailPlaceholder')"
              :disabled="userStore.loading"
            >
              <template #right-icon>
                <button
                  v-if="((!isLoginMode && !isResetMode) || isResetMode) && !userStore.verificationCodeSent"
                  type="button"
                  @click="sendVerificationCode"
                  :disabled="userStore.loading || !form.email"
                  class="px-3 py-1 text-sm text-primary-600 hover:text-primary-700 font-medium transition-colors disabled:opacity-50 whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-opacity-50 rounded"
                >
                  {{ t('login.sendCode') }}
                </button>
                <button
                  v-else-if="!isLoginMode && !userStore.verificationCodeSent"
                  type="button"
                  @click="showDomainHelp = !showDomainHelp"
                  class="text-gray-400 hover:text-black focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-opacity-50 rounded"
                >
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                  </svg>
                </button>
              </template>
            </BaseInput>

            <!-- 邮箱域名提示 -->
            <div v-if="!isLoginMode && showDomainHelp" class="mt-2 p-3 bg-primary-50 rounded-lg text-sm">
              <p class="text-primary-800 font-medium mb-2">{{ t('login.supportedDomainsTitle') }}</p>
              <div class="text-primary-700 space-y-1">
                <p>{{ t('login.domestic') }}</p>
                <p>{{ t('login.overseas') }}</p>
                <p class="text-xs text-primary-600 mt-2">{{ t('login.moreDomains') }}</p>
              </div>
            </div>
          </div>
          
          <!-- 验证码输入 -->
          <div v-if="(!isLoginMode && !isResetMode) || (isResetMode && userStore.verificationCodeSent)">
            <label for="verificationCode" class="block text-sm font-medium text-black mb-2">{{ t('login.verificationCode') }}</label>
            <BaseInput
              id="verificationCode"
              v-model="form.verificationCode"
              type="text"
              required
              maxlength="6"
              :placeholder="t('login.verificationPlaceholder')"
              :disabled="userStore.loading"
            >
              <template #right-icon>
                <button
                  v-if="userStore.verificationCodeSent"
                  type="button"
                  @click="sendVerificationCode"
                  :disabled="userStore.loading"
                  class="px-3 py-1 text-sm text-primary-600 hover:text-primary-700 font-medium transition-colors disabled:opacity-50 whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-opacity-50 rounded"
                >
                  {{ t('login.resend') }}
                </button>
              </template>
            </BaseInput>
            <p v-if="userStore.verificationCodeSent" class="mt-2 text-sm text-black">
              {{ t('login.sentTo', { email: userStore.verificationEmail }) }}
            </p>
          </div>

          <div v-if="!isResetMode || (isResetMode && userStore.verificationCodeSent)">
            <label for="password" class="block text-sm font-medium text-black mb-2">
              {{ isResetMode ? t('login.newPassword') : t('login.password') }}
            </label>
            <BaseInput
              id="password"
              v-model="form.password"
              :type="showPassword ? 'text' : 'password'"
              required
              :placeholder="isResetMode ? t('login.newPasswordPlaceholder') : t('login.passwordPlaceholder')"
              :disabled="userStore.loading"
            >
              <template #right-icon>
                <button
                  type="button"
                  @click="showPassword = !showPassword"
                  class="text-gray-400 hover:text-black transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-opacity-50 rounded"
                >
                  <svg v-if="showPassword" class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21"></path>
                  </svg>
                  <svg v-else class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path>
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path>
                  </svg>
                </button>
              </template>
            </BaseInput>

          </div>

          <div v-if="(!isLoginMode && !isResetMode) || (isResetMode && userStore.verificationCodeSent)">
            <label for="confirmPassword" class="block text-sm font-medium text-black mb-2">
              {{ isResetMode ? t('login.confirmNewPassword') : t('login.confirmPassword') }}
            </label>
            <BaseInput
              id="confirmPassword"
              v-model="form.confirmPassword"
              :type="showConfirmPassword ? 'text' : 'password'"
              required
              :placeholder="isResetMode ? t('login.confirmNewPasswordPlaceholder') : t('login.confirmPasswordPlaceholder')"
              :disabled="userStore.loading"
            >
              <template #right-icon>
                <button
                  type="button"
                  @click="showConfirmPassword = !showConfirmPassword"
                  class="text-gray-400 hover:text-black transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-opacity-50 rounded"
                >
                  <svg v-if="showConfirmPassword" class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21"></path>
                  </svg>
                  <svg v-else class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path>
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path>
                  </svg>
                </button>
              </template>
            </BaseInput>

            <!-- 密码匹配提示 -->
            <div v-if="form.confirmPassword && form.password !== form.confirmPassword" class="mt-2 text-red-600 text-sm flex items-center">
              <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
              </svg>
              {{ t('login.passwordMismatch') }}
            </div>
            <div v-else-if="form.confirmPassword && form.password === form.confirmPassword" class="mt-2 text-primary-600 text-sm flex items-center">
              <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
              </svg>
              {{ t('login.passwordMatched') }}
            </div>
          </div>
          
          <div v-if="error" class="text-red-600 text-sm bg-red-50 p-3 rounded-lg">
            {{ error }}
          </div>

          <div v-if="isAbnormalAccountError" class="rounded-xl border border-orange-200 bg-orange-50 p-4">
            <div class="flex items-start">
              <svg class="mt-0.5 h-5 w-5 text-orange-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
              </svg>
              <div class="ml-3 flex-1">
                <p class="text-sm font-medium text-orange-900">{{ t('login.abnormalTitle') }}</p>
                <p class="mt-1 text-sm text-orange-800">{{ t('login.abnormalDesc') }}</p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    @click="copySupportWechat"
                    class="inline-flex items-center rounded-lg border border-orange-300 bg-white px-3 py-2 text-xs font-medium text-orange-700 hover:bg-orange-100"
                  >
                    {{ t('login.copyWechat') }}
                  </button>
                  <span class="inline-flex items-center text-xs text-orange-700">{{ t('login.wechatLabel', { wechat: supportWechat }) }}</span>
                </div>
              </div>
            </div>
          </div>
          
          <button
            type="submit"
            :disabled="userStore.loading || !isFormValid || (isLoginMode && passwordCooldown > 0)"
            class="w-full bg-primary-600 hover:bg-primary-700 text-white py-3 px-4 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span v-if="isLoginMode && passwordCooldown > 0">{{ t('login.retryAfter', { seconds: passwordCooldown }) }}</span>
            <span v-else-if="userStore.loading" class="flex items-center justify-center">
              <svg class="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              {{ isResetMode ? t('login.submittingReset') : (isLoginMode ? t('login.submittingLogin') : t('login.submittingRegister')) }}
            </span>
            <span v-else>{{ isResetMode ? t('login.submitReset') : (isLoginMode ? t('login.submitLogin') : t('login.submitRegister')) }}</span>
          </button>

          <p class="text-center text-xs leading-6 text-gray-500">
            {{ t('login.agreementPrefix') }}
            <a href="/terms-of-service" target="_blank" rel="noopener noreferrer" class="text-primary-600 hover:text-primary-700">
              {{ t('login.terms') }}
            </a>
            &
            <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" class="text-primary-600 hover:text-primary-700">
              {{ t('login.privacy') }}
            </a>
          </p>
        </form>

        <div v-if="!isResetMode" :class="isRegisterMode ? 'mt-4' : 'mt-6'">
          <div class="mb-3 flex items-center gap-3">
            <span class="h-px flex-1 bg-gray-200"></span>
            <span class="text-xs font-medium text-gray-400">{{ t('login.socialAuthTitle') }}</span>
            <span class="h-px flex-1 bg-gray-200"></span>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              @click="loginWithWechat"
              type="button"
              :disabled="wechatLoading"
              class="flex h-12 items-center justify-center rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 shadow-sm transition-colors hover:border-green-200 hover:bg-green-50 hover:text-green-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg class="mr-2 h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path fill="#07C160" d="M12.2 4C6.57 4 2 7.72 2 12.31c0 2.51 1.4 4.76 3.64 6.27L4.7 21.5l3.52-1.91c1.21.35 2.56.54 3.98.54 5.63 0 10.2-3.72 10.2-8.31S17.83 4 12.2 4Z"/>
                <circle cx="8.5" cy="12" r="1" fill="white"/>
                <circle cx="15.5" cy="12" r="1" fill="white"/>
              </svg>
              <span class="leading-5">{{ t('login.wechatAuthAction') }}</span>
            </button>

            <button
              @click="loginWithGoogle"
              type="button"
              :disabled="googleLoading"
              class="flex h-12 items-center justify-center rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 shadow-sm transition-colors hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg class="mr-2 h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              <span v-if="googleLoading" class="leading-5">{{ t('login.submittingLogin') }}</span>
              <span v-else class="leading-5">{{ t('login.googleAuthAction') }}</span>
            </button>
          </div>
        </div>
        
        <div class="text-center space-y-3" :class="isRegisterMode ? 'mt-4' : 'mt-6'">
          <button
            v-if="!isResetMode"
            @click="toggleMode"
            class="text-primary-600 hover:text-primary-700 text-sm font-medium transition-colors"
          >
            {{ isLoginMode ? t('login.noAccount') : t('login.hasAccount') }}
          </button>

          <div class="flex justify-center space-x-4 text-sm">
            <button
              v-if="isLoginMode"
              @click="switchToResetMode"
              class="text-primary-600 hover:text-primary-700 font-medium transition-colors"
            >
              {{ t('login.forgotPassword') }}
            </button>
            <button
              v-if="isResetMode"
              @click="switchToLoginMode"
              class="text-black hover:text-black font-medium transition-colors"
            >
              {{ t('login.backToLogin') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, useRoute } from 'vue-router'
import { useUserStore } from '@/stores/user'
import authAPI from '@/api/auth'
import BaseInput from '@/components/BaseInput/index.vue'
import LanguageSwitcher from '@/components/LanguageSwitcher/index.vue'
import { showMessage } from '@/utils/message'
import { isTauri } from '@/services/api'
import { openExternalAuthUrl } from '@/utils/openExternalAuthUrl'
import { rememberLoginRedirect } from '@/utils/loginRedirect'
import { beginGoogleAuth } from '@/services/googleAuth'
import { usePasswordCooldown } from '@/composables/usePasswordCooldown'
import { getPasswordRetryAfter } from '@/services/passwordCooldown'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const userStore = useUserStore()

const isLoginMode = ref(true)
const isResetMode = ref(false)
const isRegisterMode = computed(() => !isLoginMode.value && !isResetMode.value)
const saveGuestMailboxMode = computed(() => route.query.save_guest === '1')
const error = ref('')
const showDomainHelp = ref(false)
const showPassword = ref(false)
const showConfirmPassword = ref(false)
const googleLoading = ref(false)
const wechatLoading = ref(false)
const wechatQrVisible = ref(false)
const wechatQrUrl = ref('')
const wechatChoiceVisible = ref(false)
const wechatBindMode = ref(false)
const wechatCompleting = ref(false)
const wechatChoiceError = ref('')
const wechatState = ref('')
const wechatBindEmail = ref('')
const wechatBindPassword = ref('')
const supportWechat = 'lizesheng1234'
let wechatExpiryTimer: number | null = null
const checkingWechatStatus = ref(false)
const wechatStatusMessage = ref('')
let checkWechatStatus: (() => Promise<unknown>) | undefined
let activeWechatState = ''
let wechatCheckInFlight = false

// 消息提示
const message = ref('')
const messageType = ref<'success' | 'error'>('success')

const form = ref({
  email: '',
  password: '',
  confirmPassword: '',
  verificationCode: ''
})
const { remaining: passwordCooldown, start: startPasswordCooldown, clear: clearPasswordCooldown } =
  usePasswordCooldown(() => form.value.email)
const { remaining: wechatPasswordCooldown, start: startWechatPasswordCooldown, clear: clearWechatPasswordCooldown } =
  usePasswordCooldown(() => wechatBindEmail.value)

const isFormValid = computed(() => {
  if (isLoginMode.value) {
    return form.value.email.trim() && form.value.password.trim()
  } else if (isResetMode.value) {
    if (!userStore.verificationCodeSent) {
      return form.value.email.trim()
    } else {
      return (
        form.value.email.trim() &&
        form.value.password.trim() &&
        form.value.confirmPassword.trim() &&
        form.value.password === form.value.confirmPassword &&
        form.value.verificationCode.trim()
      )
    }
  } else {
    return (
      form.value.email.trim() &&
      form.value.password.trim() &&
      form.value.confirmPassword.trim() &&
      form.value.password === form.value.confirmPassword &&
      userStore.verificationCodeSent &&
      form.value.verificationCode.trim()
    )
  }
})

const abnormalAccountKeywords = computed(() => [
  t('common.accountDisabled'),
  '账户已被禁用',
  '帳戶已被停用'
])

const isAbnormalAccountError = computed(() => abnormalAccountKeywords.value.some(keyword => error.value.includes(keyword)))

const toggleMode = () => {
  isLoginMode.value = !isLoginMode.value
  isResetMode.value = false
  error.value = ''
  showDomainHelp.value = false
  showPassword.value = false
  showConfirmPassword.value = false
  form.value = {
    email: '',
    password: '',
    confirmPassword: '',
    verificationCode: ''
  }
  // 重置验证码状态
  userStore.verificationCodeSent = false
  userStore.verificationEmail = ''
}

const switchToResetMode = () => {
  isResetMode.value = true
  isLoginMode.value = false
  error.value = ''
  showDomainHelp.value = false
  showPassword.value = false
  showConfirmPassword.value = false
  form.value = {
    email: '',
    password: '',
    confirmPassword: '',
    verificationCode: ''
  }
  userStore.verificationCodeSent = false
  userStore.verificationEmail = ''
}

const switchToLoginMode = () => {
  isLoginMode.value = true
  isResetMode.value = false
  error.value = ''
  showDomainHelp.value = false
  showPassword.value = false
  showConfirmPassword.value = false
  form.value = {
    email: '',
    password: '',
    confirmPassword: '',
    verificationCode: ''
  }
  userStore.verificationCodeSent = false
  userStore.verificationEmail = ''
}



const sendVerificationCode = async () => {
  if (!form.value.email.trim()) {
    error.value = t('login.errorEmailRequired')
    return
  }

  error.value = ''
  // 根据当前模式决定验证码用途
  const purpose = isResetMode.value ? 'reset_password' : 'register'
  const result = await userStore.sendVerificationCode(form.value.email, purpose)

  if (!result.success) {
    error.value = result.error || t('login.networkError')
  }
}


const handleSubmit = async () => {
  if (userStore.loading || (isLoginMode.value && passwordCooldown.value > 0)) return
  error.value = ''

  if (!isLoginMode.value || (isResetMode.value && userStore.verificationCodeSent)) {
    if (form.value.password !== form.value.confirmPassword) {
      error.value = t('login.passwordMismatch')
      return
    }
  }

  let result
  if (isLoginMode.value) {
    result = await userStore.login(form.value.email, form.value.password)
  } else if (isResetMode.value) {
    result = await userStore.resetPassword(
      form.value.email,
      form.value.verificationCode,
      form.value.password
    )
  } else {
    result = await userStore.register(
      form.value.email,
      form.value.password,
      form.value.verificationCode
    )
  }

  if (result.success) {
    if (isLoginMode.value || isResetMode.value) clearPasswordCooldown()
    if (isLoginMode.value) {
      const redirectPath = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/user'
      router.push(redirectPath)
    } else if (isResetMode.value) {
      // 密码重置成功，显示提示并跳转到登录
      showMessage(result.message || t('login.resetSuccess'), 'success')
      switchToLoginMode()
    } else {
      // 注册接口已返回登录令牌，直接进入首页并保存游客邮箱。
      showMessage(result.message || t('login.registerSuccess'), 'success')
      const redirectPath = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/user'
      router.push(redirectPath)
    }
  } else {
    if (isLoginMode.value) startPasswordCooldown(result.retryAfterSeconds || 0)
    error.value = result.error || t('login.networkError')
  }
}

// Google 登录
const loginWithGoogle = async () => {
  try {
    googleLoading.value = true
    error.value = ''
    
    // 获取 Google 授权 URL
    const result = await beginGoogleAuth({ is_desktop: isTauri() })
    
    if (result.code === 0) {
      rememberLoginRedirect(route.query.redirect)
      await openExternalAuthUrl(result.data.auth_url)
    } else {
      error.value = result.message || t('login.getAuthLinkFailed')
    }
  } catch (err: any) {
    error.value = t('login.networkError')
  } finally {
    googleLoading.value = false
  }
}

const stopWechatLogin = () => {
  activeWechatState = ''
  checkWechatStatus = undefined
  wechatStatusMessage.value = ''
  if (wechatExpiryTimer !== null) {
    window.clearTimeout(wechatExpiryTimer)
    wechatExpiryTimer = null
  }
  wechatCheckInFlight = false
  wechatLoading.value = false
  wechatQrVisible.value = false
  wechatQrUrl.value = ''
}

const closeWechatChoice = () => {
  wechatChoiceVisible.value = false
  wechatBindMode.value = false
  wechatCompleting.value = false
  wechatChoiceError.value = ''
  wechatState.value = ''
  wechatBindEmail.value = ''
  wechatBindPassword.value = ''
}

const completeWechatChoice = async (action: 'bind' | 'create') => {
  if (!wechatState.value || wechatCompleting.value) return
  if (action === 'bind' && wechatPasswordCooldown.value > 0) return
  if (action === 'bind' && (!wechatBindEmail.value.trim() || !wechatBindPassword.value)) {
    wechatChoiceError.value = t('login.wechatBindRequired')
    return
  }

  wechatCompleting.value = true
  wechatChoiceError.value = ''
  try {
    const result: any = await authAPI.completeWechatMiniappLogin({
      state: wechatState.value,
      action,
      email: action === 'bind' ? wechatBindEmail.value : undefined,
      password: action === 'bind' ? wechatBindPassword.value : undefined
    })
    if (result.code !== 0 || !result.data?.access_token) {
      if (action === 'bind') startWechatPasswordCooldown(getPasswordRetryAfter(result))
      wechatChoiceError.value = result.message || t('login.wechatLoginFailed')
      return
    }

    const loginResult = await userStore.completeLogin(result.data.access_token, 'wechat')
    if (!loginResult.success) {
      wechatChoiceError.value = loginResult.error || t('login.wechatLoginFailed')
      return
    }

    if (action === 'bind') clearWechatPasswordCooldown()
    closeWechatChoice()
    const redirectPath = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
      ? route.query.redirect
      : '/user'
    router.push(redirectPath)
  } catch (err: any) {
    if (action === 'bind') startWechatPasswordCooldown(getPasswordRetryAfter(err))
    wechatChoiceError.value = err.response?.data?.message || t('login.wechatLoginFailed')
  } finally {
    wechatCompleting.value = false
  }
}

const loginWithWechat = async () => {
  if (wechatLoading.value) return

  error.value = ''
  wechatLoading.value = true
  try {
    const result: any = await authAPI.getWechatMiniappLoginQr()
    if (result.code !== 0 || !result.data?.qr_code || !result.data?.state) {
      stopWechatLogin()
      error.value = result.message || t('login.wechatNotConfigured')
      return
    }

    wechatQrUrl.value = result.data.qr_code
    wechatQrVisible.value = true
    const state = result.data.state
    activeWechatState = state
    const startedAt = Date.now()
    checkWechatStatus = async () => {
      if (activeWechatState !== state) return
      if (wechatCheckInFlight) return false
      if (Date.now() - startedAt > 5 * 60 * 1000) {
        stopWechatLogin()
        error.value = t('login.wechatLoginFailed')
        return
      }

      wechatCheckInFlight = true
      checkingWechatStatus.value = true
      try {
        const pollResult: any = await authAPI.pollWechatMiniappLogin(state)
        if (activeWechatState !== state) return
        if (pollResult.code !== 0) {
          stopWechatLogin()
          error.value = pollResult.message || t('login.wechatLoginFailed')
          return
        }

        if (pollResult.data?.status === 'choose') {
          stopWechatLogin()
          wechatState.value = state
          wechatChoiceError.value = ''
          wechatBindMode.value = false
          wechatChoiceVisible.value = true
          return
        }

        if (pollResult.data?.status !== 'success') {
          wechatStatusMessage.value = t('login.wechatWaitingConfirmation')
          return
        }

        const accessToken = pollResult.data.access_token
        stopWechatLogin()
        const loginResult = await userStore.completeLogin(accessToken, 'wechat')
        if (loginResult.success) {
          const redirectPath = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
            ? route.query.redirect
            : '/user'
          router.push(redirectPath)
        } else {
          error.value = loginResult.error || t('login.wechatLoginFailed')
        }
      } catch (err: any) {
        if (activeWechatState !== state) return
        error.value = err.response?.data?.message || t('login.wechatLoginFailed')
        return false
      } finally {
        wechatCheckInFlight = false
        checkingWechatStatus.value = false
      }
    }

    wechatExpiryTimer = window.setTimeout(() => {
      stopWechatLogin()
      error.value = t('login.wechatLoginFailed')
    }, 5 * 60 * 1000)
  } catch (err: any) {
    stopWechatLogin()
    error.value = err.response?.data?.message || t('login.wechatLoginFailed')
  }
}

const copySupportWechat = async () => {
  try {
    await navigator.clipboard.writeText(supportWechat)
    showMessage(t('login.supportWechatCopied'), 'success')
  } catch (err) {
    showMessage(t('login.copyFailed'), 'error')
  }
}

// 页面加载时检查URL参数
onMounted(() => {
  // 如果URL包含 mode=register 参数，切换到注册模式
  if (route.query.mode === 'register') {
    isLoginMode.value = false
  }

  if (typeof route.query.error === 'string' && route.query.error) {
    error.value = route.query.error
  }

  const storedLoginError = sessionStorage.getItem('login_error_message')
  if (storedLoginError) {
    error.value = storedLoginError
    sessionStorage.removeItem('login_error_message')
  }
})

watch(() => route.query.error, (queryError) => {
  if (typeof queryError === 'string') {
    error.value = queryError
  }
})

onBeforeUnmount(stopWechatLogin)
</script>
