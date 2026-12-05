// 统一封装 Apifox 云端 Mock 请求：集中管理地址、参数与错误处理。
// 浏览器直接请求云端 Mock，GitHub Pages 只托管前端，无需后端代理。
const BASE_URL = 'https://m1.apifoxmock.com/m1/9057171-8870590-default'

export const MOCK_CASE_IDS = ['0415', '0577', '0072']

// case0577Cfd.js 中的字段名 -> Mock 的 dataType（volume-pressure 与 ux/uy/uz 无对应 Mock）
export const FIELD_DATA_TYPES = {
  surfacePressure: 'surface-pressure',
  speed: 'volume-speed',
}

// Apifox Mock 用 HTTP 200 + { msg } 承载业务错误（例如参数错误），
// 这里显式识别，避免把错误体当成正常数据往下传。
const BUSINESS_ERROR_PATTERN = /参数错误|错误|失败|不存在|无效|error|invalid/i

export class MockRequestError extends Error {
  constructor(message, { kind = 'network', status = 0, payload = null } = {}) {
    super(message)
    this.name = 'MockRequestError'
    // kind: 'network' | 'timeout' | 'http' | 'business' | 'shape'
    this.kind = kind
    this.status = status
    this.payload = payload
  }
}

async function requestJson(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response
  try {
    response = await fetch(url, { ...options, signal: controller.signal })
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new MockRequestError(`请求超时（${timeoutMs / 1000}s）`, { kind: 'timeout' })
    }
    throw new MockRequestError(`网络请求失败：${error.message}`, { kind: 'network' })
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    throw new MockRequestError(`HTTP ${response.status}`, { kind: 'http', status: response.status })
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new MockRequestError('响应不是合法 JSON', { kind: 'shape', status: response.status })
  }
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const message = typeof payload.msg === 'string' ? payload.msg : ''
    // 正常数据响应必须带 positions/fields；只带 msg 的是业务错误占位。
    const looksLikeError = message && BUSINESS_ERROR_PATTERN.test(message) && !payload.positions
    if (looksLikeError) {
      throw new MockRequestError(message, { kind: 'business', status: response.status, payload })
    }
  }
  return payload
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
