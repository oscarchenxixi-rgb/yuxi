import { CASES } from '../data/cases'
import { submitTask } from './flowApi'

// 页面适配层：案例列表仍读本地，仿真提交走 Apifox 云端 Mock 的 POST /submit-task。
export async function getCases() {
  return CASES
}

export async function getCase(caseId) {
  const item = CASES.find((entry) => entry.caseId === String(caseId))
  if (!item) throw new Error('CASE_NOT_FOUND')
  return item
}

export async function submitSimulationPreview(payload) {
  try {
    const result = await submitTask(payload)
    const taskId = result?.taskId
    if (!taskId) throw new Error('Mock 响应缺少 taskId')
    return { demoOnly: false, taskId, msg: result.msg || '', payload }
  } catch (error) {
    // 云端不可用时回退到前端演示，保证流程可用，并显式标注非真实任务
    console.warn('[flowApi] Mock 提交失败，回退前端演示：', error)
    await new Promise((resolve) => setTimeout(resolve, 750))
    return { demoOnly: true, taskId: '', msg: '', payload }
  }
}
