import { describe, expect, it } from 'vitest'
import { workflowHistory } from '@/components/UnifiedAssistant/workflowHistory'

const goal = { role: 'user', content: '将订单邮件归档', request_id: 'start', created_at_ms: 1, canvas_session_id: 'a' }
const question = { role: 'assistant', content: '请选择收件箱', request_id: 'start', created_at_ms: 2, clarification: true }
const choice = { role: 'user', content: '工作邮箱', request_id: 'reply', created_at_ms: 3, canvas_session_id: 'a' }

describe('workflow conversation context', () => {
  it.each([
    [{ ...goal, canvas_session_id: 'b' }, question, choice],
    [{ ...goal, attachments: [{}] }, question, choice],
    [goal, { ...question, cards: [{}] }, choice],
    [goal, { ...question, action: { type: 'workflow' } }, choice],
    [goal, { ...question, role: 'human' }, choice],
    [goal, { ...question, request_id: 'different' }, choice],
    [goal, { ...question, clarification: false, content: '已完成。' }, choice],
    [goal, question, { ...choice, created_at_ms: 31 * 60_000 }],
  ])('keeps unrelated data out of the new workflow', (a, b, c) => {
    expect(workflowHistory([a, b, c], [], 'reply')).toEqual([])
  })

  it('keeps the last four consecutive clarifications and excludes the current message and tool logs', () => {
    const items = Array.from({ length: 5 }, (_, i) => [
      { ...goal, request_id: String(i), content: '条件' + i, created_at_ms: i * 2 },
      { ...question, request_id: String(i), created_at_ms: i * 2 + 1 },
    ]).flat()
    const previous = [{ role: 'assistant', text: '上一次编排', tools: [] }]
    const history = workflowHistory([...items, { ...choice, created_at_ms: 10 }], previous, choice.request_id)
    expect(history).toHaveLength(9)
    expect(history[0]).toEqual({ role: 'assistant', text: '上一次编排' })
    expect(history.filter(item => item.role === 'user').map(item => item.text)).toEqual(['条件1', '条件2', '条件3', '条件4'])
  })
})
