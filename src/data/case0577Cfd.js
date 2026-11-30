import { FIELD_DATA_TYPES, getPipeData } from '../services/flowApi.js'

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

// 静态优先：默认用 public/cfd 静态 JSON（案例数据本就在 page 上，1024/2048 点）。
// 显式加 ?source=mock 时才切到云端 Mock 做联调，失败仍回退静态。
// volumePressure 与 ux/uy/uz 无对应 Mock dataType，始终走静态 JSON。
export function loadReferenceField(caseId, field) {
  if (!referenceCaseIds.includes(caseId)) return null
  const dataType = FIELD_DATA_TYPES[field]
  const useMock = typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('source') === 'mock'
  if (useMock && dataType) {
    return loadMockPointField(caseId, field, dataType).catch((error) => {
      console.warn(`[flowApi] Mock 获取 ${caseId}/${field} 失败，回退静态数据：`, error)
      return loadPointField(caseId, `case-${caseId}`, 'reference', field)
    })
  }
  return loadPointField(caseId, `case-${caseId}`, 'reference', field)
}

async function loadMockPointField(caseId, field, dataType) {
  const raw = await getPipeData(caseId, dataType)
  return normalizePointData(caseId, 'reference', field, raw, sources[field][1])
}

export const syntheticCaseId = 'synthetic-pipe-000'

export function isSyntheticDemo(query) {
  return !query?.case || (query.demo === syntheticCaseId && query.case !== '0577')
}

export function loadSyntheticField(field) {
  return loadPointField(syntheticCaseId, syntheticCaseId, 'synthetic', field)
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

async function loadPointField(caseId, directory, layer, field) {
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
  return normalizePointData(caseId, layer, field, data, unit)
}
