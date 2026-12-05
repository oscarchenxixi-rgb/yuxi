import { FIELD_DATA_TYPES, MockRequestError, getPipeData } from '../services/flowApi.js'

const sources = {
  surfacePressure: ['surface-pressure.json', 'kPa'],
  volumePressure: ['volume-pressure.json', 'kPa'],
  speed: ['volume-speed.json', 'm/s'],
  ux: ['volume-speed.json', 'm/s'],
  uy: ['volume-speed.json', 'm/s'],
  uz: ['volume-speed.json', 'm/s'],
}
const requests = new Map()

export const referenceCaseIds = ['0415', '0577', '0072']

// 云端 Mock 目前只返回少量占位点。低于该点数时在界面上标注为占位样例，
// 避免把「3 个点的一条直线」当成云端联调通过的证据。
export const MOCK_PLACEHOLDER_POINT_LIMIT = 100

// GitHub Pages 用哈希路由（/#/visualization?source=mock），查询参数在 hash 里；
// 本地预览和 Nginx 部署用 history 路由，查询参数在 search 里。两处都要认。
function hasMockSourceParam() {
  if (typeof window === 'undefined') return false
  if (new URLSearchParams(window.location.search).get('source') === 'mock') return true
  const hash = window.location.hash || ''
  const queryIndex = hash.indexOf('?')
  if (queryIndex === -1) return false
  return new URLSearchParams(hash.slice(queryIndex + 1)).get('source') === 'mock'
}

// 静态优先：默认用 public/cfd 静态 JSON（案例数据本就在 page 上，1024/2048 点）。
// 显式加 ?source=mock 时才切到云端 Mock 做联调，失败仍回退静态，但回退原因会随数据一起返回。
// volumePressure 与 ux/uy/uz 无对应 Mock dataType，始终走静态 JSON。
export function loadReferenceField(caseId, field) {
  if (!referenceCaseIds.includes(caseId)) return null
  const dataType = FIELD_DATA_TYPES[field]
  const useMock = hasMockSourceParam()
  if (useMock && dataType) {
    return loadMockPointField(caseId, field, dataType).catch((error) => {
      console.warn(`[flowApi] Mock 获取 ${caseId}/${field} 失败，回退静态数据：`, error)
      return loadPointField(caseId, `case-${caseId}`, 'reference', field, {
        origin: 'static',
        fallbackError: describeError(error),
      })
    })
  }
  return loadPointField(caseId, `case-${caseId}`, 'reference', field)
}

export function isMockSourceEnabled() {
  return hasMockSourceParam()
}

function describeError(error) {
  if (error instanceof MockRequestError) return `${error.kind}: ${error.message}`
  return error?.message || String(error)
}

async function loadMockPointField(caseId, field, dataType) {
  const raw = await getPipeData(caseId, dataType)
  const data = normalizePointData(caseId, 'reference', field, raw, sources[field][1])
  if (!data) return data
  const pointCount = data.values.length
  return {
    ...data,
    origin: 'mock',
    originLabel: '云端 Mock',
    isPlaceholder: pointCount < MOCK_PLACEHOLDER_POINT_LIMIT,
    pointCount,
    fallbackError: null,
  }
}

export const syntheticCaseId = 'synthetic-pipe-000'

// 线上仓库的 VisualizationPage.vue 依赖这两个导出，必须保留，否则构建报 MISSING_EXPORT。
export function supportsPointField(datasetId, field) {
  return Object.hasOwn(sources, field) && (datasetId !== syntheticCaseId || field !== 'volumePressure')
}

export function isSyntheticDemo(query) {
  return !query?.case || (query.demo === syntheticCaseId && !referenceCaseIds.includes(query.case))
}

export function loadSyntheticField(field) {
  if (!supportsPointField(syntheticCaseId, field)) return null
  return loadPointField(syntheticCaseId, syntheticCaseId, 'synthetic', field)
}

// 三个案例统一色标量程：线上页面的 scaleMode=shared 会调用。
export async function loadReferenceRange(field) {
  const datasets = await Promise.all(referenceCaseIds.map((caseId) => loadReferenceField(caseId, field)))
  if (datasets.some((data) => !data)) return null
  return {
    min: Math.min(...datasets.map((data) => data.min)),
    max: Math.max(...datasets.map((data) => data.max)),
    unit: datasets[0].unit,
  }
}

// Mock 与静态两种来源共用同一校验与可视化归一化
function normalizePointData(caseId, layer, field, data, unit) {
  if (data.caseId !== caseId || data.layer !== layer || data.coordinateUnit !== 'm' || !data.source) {
    throw new Error(`Invalid ${caseId} dataset metadata`)
  }
  const series = data.fields?.[field]
  if (!series && ['ux', 'uy', 'uz'].includes(field)) return null
  const positions = data.positions
  const values = series?.values
  if (series?.unit !== unit || !Array.isArray(values) || !values.length ||
      !Array.isArray(positions) || positions.length !== values.length * 3 ||
      !positions.every(Number.isFinite) || !values.every(Number.isFinite)) {
    throw new Error(`Invalid ${caseId} samples`)
  }

  const lower = [Infinity, Infinity, Infinity]
  const upper = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3
    lower[axis] = Math.min(lower[axis], positions[i])
    upper[axis] = Math.max(upper[axis], positions[i])
  }
  const center = lower.map((value, axis) => (value + upper[axis]) / 2)
  const span = Math.max(...upper.map((value, axis) => value - lower[axis])) || 1
  const displayPositions = Float32Array.from(positions, (value, i) => (value - center[i % 3]) * 7.4 / span)
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return { positions, displayPositions, values, unit, min, max }
}

async function loadPointField(caseId, directory, layer, field, meta = {}) {
  if (!Object.hasOwn(sources, field)) return null
  const [filename, unit] = sources[field]
  const base = import.meta.env?.BASE_URL ?? '/'
  const url = `${base}cfd/${directory}/${layer}/${filename}`
  if (!requests.has(url)) {
    // Publish only the exported JSON files under public/cfd. The archive stays outside the app.
    requests.set(url, fetch(url).then(async (response) => {
      if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) return null
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }).catch((error) => {
      requests.delete(url)
      throw error
    }))
  }
  const data = await requests.get(url)
  if (!data) {
    requests.delete(url)
    return null
  }
  const normalized = normalizePointData(caseId, layer, field, data, unit)
  if (!normalized) return null
  return {
    ...normalized,
    origin: meta.origin ?? 'static',
    originLabel: meta.originLabel ?? '本地静态 JSON',
    fallbackError: meta.fallbackError ?? null,
    isPlaceholder: false,
    pointCount: normalized.values.length,
  }
}
