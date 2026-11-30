// 统一封装 Apifox 云端 Mock 请求：集中管理地址、参数与错误处理。
// 浏览器直接请求云端 Mock，GitHub Pages 只托管前端，无需后端代理。
const BASE_URL = 'https://m1.apifoxmock.com/m1/9057171-8870590-default'

export const MOCK_CASE_IDS = ['0415', '0577', '0072']

// case0577Cfd.js 中的字段名 -> Mock 的 dataType（volume-pressure 与 ux/uy/uz 无对应 Mock）
export const FIELD_DATA_TYPES = {
  surfacePressure: 'surface-pressure',
  speed: 'volume-speed',
}

async function requestJson(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json()
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('请求超时')
    throw error
  } finally {
    clearTimeout(timer)
  }
}

// GET /pipe/data?caseId=...&dataType=...
export function getPipeData(caseId, dataType) {
  const params = new URLSearchParams({ caseId: String(caseId), dataType })
  return requestJson(`${BASE_URL}/pipe/data?${params.toString()}`)
}

// POST /submit-task，返回 { msg, taskId }
export function submitTask(payload) {
  return requestJson(`${BASE_URL}/submit-task`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}
