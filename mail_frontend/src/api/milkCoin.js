/**
 * 奶片系统 API
 */
import api from '@/services/api'


/**
 * 获取用户奶片余额 (从token自动获取user_id)
 */
export function getBalance(scope) {
  return scope ? api.get('/milk-coins/balance', { params: { scope } }) : api.get('/milk-coins/balance')
}

/**
 * 获取交易记录 (从token自动获取user_id)
 */
export function getTransactions(params) {
  return api.get('/milk-coins/transactions', { params })
}

/**
 * 获取充值记录 (从token自动获取user_id)
 */
export function getRechargeRecords(params) {
  return api.get('/milk-coins/recharge-records', { params })
}


/**
 * 获取奶片统计 (从token自动获取user_id)
 */
export function getMilkCoinStats() {
  return api.get('/milk-coins/stats')
}
