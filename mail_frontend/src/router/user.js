import UserLayout from '@/layouts/UserLayout.vue'

// 用户中心路由配置
const userRoutes = [
  {
    path: '/user',
    component: UserLayout,
    redirect: '/user/purchases',
    meta: { requiresAuth: true },
    children: [
      // 交易记录
      {
        path: 'purchases',
        name: 'MyPurchases',
        component: () => import('@/views/user/purchases/index.vue'),
        meta: { title: '交易记录' }
      },
      // 财务中心
      {
        path: 'finance',
        name: 'FinanceCenter',
        component: () => import('@/views/user/finance/index.vue'),
        meta: { title: '财务中心' }
      },
      // 个人设置
      {
        path: 'settings',
        name: 'UserSettings',
        component: () => import('@/views/user/settings/index.vue'),
        meta: { title: '个人设置' }
      }
    ]
  },
]

export default userRoutes
