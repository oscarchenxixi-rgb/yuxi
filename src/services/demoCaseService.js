import { CASES } from '../data/cases'
import { MockRequestError, submitTask } from './flowApi'

// 页面适配层：案例列表仍读本地，仿真提交走 Apifox 云端 Mock 的 POST /submit-task。
export async function getCases() {
  return CASES
}

export async function getCase(caseId) {
  const item = CASES.find((entry) => entry.caseId === String(caseId))
  if (!item) throw new Error('CASE_NOT_FOUND')
  return item
}

function describeError(error) {
  if (error instanceof MockRequestError) {
    const label = {
      network: '网络不可达',
      timeout: '请求超时',
      http: '服务端返回错误状态',
      business: '云端业务失败',
      shape: '响应格式不符',
    }[error.kind] ?? '云端请求失败'
    return `${label}：${error.message}`
  }
  return error?.message || String(error)
}

export async function submitSimulationPreview(payload) {
  try {
    const result = await submitTask(payload)
    const taskId = result?.taskId
    if (!taskId) throw new MockRequestError('Mock 响应缺少 taskId', { kind: 'shape' })
    return { demoOnly: false, taskId, msg: result.msg || '', payload, error: null }
  } catch (error) {
    // 云端不可用时回退到前端演示，保证流程可用，并显式标注非真实任务。
    // failureReason 会带到界面上，避免测试者把本地演示误认为云端成功。
    console.warn('[flowApi] Mock 提交失败，回退前端演示：', error)
    const failureReason = describeError(error)
    await new Promise((resolve) => setTimeout(resolve, 750))
    return { demoOnly: true, taskId: '', msg: '', payload, error: failureReason }
  }
}
