// 云端 Mock 契约验收测试。
//
// 这些用例对着真实 Apifox Mock 跑，用来把「Mock 组交付是否达标」变成可复跑的判定，
// 而不是靠人肉在 Network 面板里看。默认跳过，用 FLOWVIZ_MOCK_BASE_URL=... 开启：
//
//   FLOWVIZ_MOCK_BASE_URL=https://m1.apifoxmock.com/m1/9057171-8870590-default \
//     node --test test/mock-contract.test.js
//
// 另有离线用例（不依赖网络）验证业务错误识别与数据来源标记。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MockRequestError, getPipeData, submitTask } from '../src/services/flowApi.js'

const baseUrl = process.env.FLOWVIZ_MOCK_BASE_URL
const enabled = Boolean(baseUrl)
const timeout = 20_000

function withBase(path) {
  if (!baseUrl) return path
  return `${baseUrl.replace(/\/$/, '')}/${path.replace(/^\//, '')}`
}

const CASE_IDS = ['0415', '0577', '0072']
const DATA_TYPES = ['surface-pressure', 'volume-speed']

test('GET /pipe/data returns a renderable payload for every case and dataType', { skip: !enabled }, async (t) => {
  for (const caseId of CASE_IDS) {
    for (const dataType of DATA_TYPES) {
      await t.test(`case ${caseId} / ${dataType}`, async () => {
        const response = await fetch(
          withBase(`/pipe/data?caseId=${caseId}&dataType=${dataType}`),
          { signal: AbortSignal.timeout(timeout) }
        )
        assert.equal(response.status, 200)
        const data = await response.json()

        // 契约要求的元数据字段
        assert.equal(data.caseId, caseId)
        assert.equal(data.layer, 'reference')
        assert.equal(data.coordinateUnit, 'm')
        assert.ok(data.source, 'source must be present')

        // 坐标与数值必须对齐：每点 3 个坐标，数值条数 = 点数
        assert.ok(Array.isArray(data.positions) && data.positions.length > 0)
        assert.equal(data.positions.length % 3, 0)
        assert.ok(data.positions.every(Number.isFinite))

        const field = dataType === 'surface-pressure' ? 'surfacePressure' : 'speed'
        const series = data.fields?.[field]
        assert.ok(series, `fields.${field} must be present`)
        assert.equal(series.unit, dataType === 'surface-pressure' ? 'kPa' : 'm/s')
        assert.equal(series.values.length, data.positions.length / 3)
        assert.ok(series.values.every(Number.isFinite))
      })
    }
  }
})

test('GET /pipe/data point count is enough to render a point cloud', { skip: !enabled }, async (t) => {
  // 联调通过的最低要求：点云要能画出形状。少量占位点（如一条直线）不算通过。
  const MIN_RENDERABLE_POINTS = 100
  for (const caseId of CASE_IDS) {
    for (const dataType of DATA_TYPES) {
      await t.test(`case ${caseId} / ${dataType}`, async () => {
        const data = await getPipeData(caseId, dataType)
        const field = dataType === 'surface-pressure' ? 'surfacePressure' : 'speed'
        const count = data.fields[field].values.length
        assert.ok(
          count >= MIN_RENDERABLE_POINTS,
          `${caseId}/${dataType} 只有 ${count} 点，低于 ${MIN_RENDERABLE_POINTS} 点的可渲染下限，属于占位样例`
        )
      })
    }
  }
})

test('GET /pipe/data rejects unknown caseId and dataType', { skip: !enabled }, async (t) => {
  for (const query of ['caseId=9999&dataType=surface-pressure', 'caseId=0415&dataType=volume-pressure', '']) {
    await t.test(query || 'missing params', async () => {
      const response = await fetch(withBase(`/pipe/data${query ? `?${query}` : ''}`), {
        signal: AbortSignal.timeout(timeout),
      })
      const data = await response.json()
      // Apifox 用 200 + { msg } 承载业务错误；客户端必须能把它识别成失败。
      const isError = !data.positions && !data.fields
      assert.ok(isError, `非法参数必须返回错误体，实际返回：${JSON.stringify(data).slice(0, 200)}`)
    })
  }
})

test('POST /submit-task returns a taskId', { skip: !enabled }, async () => {
  const result = await submitTask({
    caseId: '0415',
    presetId: 'demo',
    parameters: { inletSpeed: 10 },
    view: { field: 'surfacePressure', layer: 'reference', quality: 'balanced', palette: 'viridis' },
  })
  assert.ok(result?.taskId, 'taskId must be present')
})

test('the Mock exposes no task-status endpoint', { skip: !enabled }, async () => {
  // 当前契约只有 POST /submit-task，没有状态轮询接口。轮询能力缺失时，
  // 前端不能假装支持进度查询；这个用例把现状钉住。
  const response = await fetch(withBase('/task-status?taskId=T20261121001'), {
    signal: AbortSignal.timeout(timeout),
  })
  assert.equal(response.status, 404, '若该接口变为可用，请同步更新前端轮询实现与本用例')
  const body = await response.json()
  assert.ok(body?.apifoxError, '404 响应应来自 Apifox 路由层')
})

test('business error payloads are raised as MockRequestError', () => {
  // 离线：模拟 Apifox 的 200 + { msg } 业务错误，确认会被判成失败而不是当成数据。
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(
    JSON.stringify({ msg: '参数错误，请检查caseId,data Type' }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
  return getPipeData('0415', 'surface-pressure').then(
    () => { globalThis.fetch = originalFetch; assert.fail('业务错误必须抛错') },
    (error) => {
      globalThis.fetch = originalFetch
      assert.ok(error instanceof MockRequestError)
      assert.equal(error.kind, 'business')
    }
  )
})

test('transient network failures are retried', async () => {
  // 云端 Mock 偶发 ERR_CONNECTION_CLOSED，属于瞬时故障，重试应当恢复。
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    if (calls < 3) throw new TypeError('Failed to fetch')
    return new Response(
      JSON.stringify({
        caseId: '0415', layer: 'reference', coordinateUnit: 'm', source: 'mock',
        positions: [0, 0, 0, 1, 0, 0],
        fields: { surfacePressure: { unit: 'kPa', values: [1, 2] } },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  }
  try {
    const data = await getPipeData('0415', 'surface-pressure')
    assert.equal(calls, 3, '应当重试到第 3 次才成功')
    assert.equal(data.caseId, '0415')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('persistent network failures surface as a network error', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw new TypeError('Failed to fetch')
  }
  try {
    await assert.rejects(
      () => getPipeData('0415', 'surface-pressure'),
      (error) => error instanceof MockRequestError && error.kind === 'network'
    )
    assert.equal(calls, 3, '重试次数应有上限')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('business errors are not retried', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Response(
      JSON.stringify({ msg: '参数错误，请检查caseId,data Type' }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  }
  try {
    await assert.rejects(
      () => getPipeData('0415', 'surface-pressure'),
      (error) => error instanceof MockRequestError && error.kind === 'business'
    )
    assert.equal(calls, 1, '业务错误要立即抛出，不重试')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('successful payloads are not mistaken for errors', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(
    JSON.stringify({
      caseId: '0415', layer: 'reference', coordinateUnit: 'm', source: 'mock',
      positions: [0, 0, 0, 1, 0, 0],
      fields: { surfacePressure: { unit: 'kPa', values: [1, 2] } },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
  try {
    const data = await getPipeData('0415', 'surface-pressure')
    assert.equal(data.caseId, '0415')
  } finally {
    globalThis.fetch = originalFetch
  }
})
