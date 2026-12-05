// 数据来源标记与回退行为的测试。
//
// 验收清单要求「Mock 成功与失败能从页面或 Network 明确区分；不能把静态回退误认为云端成功」。
// 这里从数据层验证：加载结果必须带上 origin，且回退时必须带上 fallbackError。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'

const publicRoot = new URL('../public/', import.meta.url)

// 静态文件在 Node 下是相对路径（import.meta.env.BASE_URL 为 '/'），
// fetch 需要绝对 URL，所以把 /cfd/... 映射回仓库里的 public/cfd/...。
function readStatic(url) {
  const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '')
  return readFile(new URL(path, publicRoot))
}

// 模拟浏览器环境，让 case0577Cfd.js 的 ?source=mock 分支生效。
// GitHub Pages 用哈希路由，查询参数在 hash 里；本地用 history 路由，参数在 search 里。
function installBrowser(search, hash = '') {
  globalThis.window = { location: { search, hash } }
}
function uninstallBrowser() {
  delete globalThis.window
}

test('static loading is labelled as local static JSON', async () => {
  installBrowser('')
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => new Response(await readStatic(url))
  try {
    const { loadReferenceField } = await import('../src/data/case0577Cfd.js')
    const data = await loadReferenceField('0415', 'surfacePressure')
    assert.ok(data, '静态数据应能加载')
    assert.equal(data.origin, 'static')
    assert.equal(data.originLabel, '本地静态 JSON')
    assert.equal(data.fallbackError, null, '非回退场景不应有 fallbackError')
    assert.equal(data.isPlaceholder, false)
    assert.ok(data.pointCount >= 1024, `静态数据点数应不少于 1024，实际 ${data.pointCount}`)
  } finally {
    globalThis.fetch = originalFetch
    uninstallBrowser()
  }
})

test('mock success is labelled as cloud Mock and flagged when it is a placeholder', async () => {
  installBrowser('?source=mock')
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).includes('/pipe/data')) {
      return new Response(
        JSON.stringify({
          caseId: '0415', layer: 'reference', coordinateUnit: 'm', source: 'Mock模拟流场数据',
          positions: [0, 0, 0, 0.5, 0, 0, 1, 0, 0],
          fields: { surfacePressure: { unit: 'kPa', values: [101.3, 100.2, 99.1] } },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    return new Response(await readStatic(url))
  }
  try {
    const { loadReferenceField } = await import('../src/data/case0577Cfd.js')
    const data = await loadReferenceField('0415', 'surfacePressure')
    assert.equal(data.origin, 'mock')
    assert.equal(data.originLabel, '云端 Mock')
    assert.equal(data.isPlaceholder, true, '3 点的云端响应必须标记为占位样例')
    assert.equal(data.pointCount, 3)
    assert.equal(data.fallbackError, null)
  } finally {
    globalThis.fetch = originalFetch
    uninstallBrowser()
  }
})

test('mock failure falls back to static data but records the failure', async () => {
  installBrowser('?source=mock')
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).includes('/pipe/data')) {
      return new Response(
        JSON.stringify({ msg: '参数错误，请检查caseId,data Type' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    return new Response(await readStatic(url))
  }
  try {
    const { loadReferenceField } = await import('../src/data/case0577Cfd.js')
    const data = await loadReferenceField('0415', 'surfacePressure')
    // 回退后是静态数据，但必须带上失败原因，不能冒充云端成功。
    assert.equal(data.origin, 'static')
    assert.ok(data.fallbackError, '回退时必须记录失败原因')
    assert.match(data.fallbackError, /business|参数错误/)
  } finally {
    globalThis.fetch = originalFetch
    uninstallBrowser()
  }
})

test('mock source is detected in the hash route used by GitHub Pages', async () => {
  // Pages 是 /#/visualization?source=mock，参数不在 search 里，早期实现只看 search，
  // 结果线上页面永远走静态数据，联调看起来"通过"其实没打云端。
  installBrowser('', '#/visualization?case=0415&field=surfacePressure&source=mock')
  const originalFetch = globalThis.fetch
  let mockCalled = false
  globalThis.fetch = async (url) => {
    if (String(url).includes('/pipe/data')) {
      mockCalled = true
      return new Response(
        JSON.stringify({
          caseId: '0415', layer: 'reference', coordinateUnit: 'm', source: 'Mock模拟流场数据',
          positions: [0, 0, 0, 0.5, 0, 0, 1, 0, 0],
          fields: { surfacePressure: { unit: 'kPa', values: [101.3, 100.2, 99.1] } },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    return new Response(await readStatic(url))
  }
  try {
    const { loadReferenceField, isMockSourceEnabled } = await import('../src/data/case0577Cfd.js')
    assert.equal(isMockSourceEnabled(), true, '哈希路由下的 source=mock 必须被识别')
    const data = await loadReferenceField('0415', 'surfacePressure')
    assert.ok(mockCalled, '应当请求云端 Mock')
    assert.equal(data.origin, 'mock')
    assert.equal(data.originLabel, '云端 Mock')
  } finally {
    globalThis.fetch = originalFetch
    uninstallBrowser()
  }
})

test('fields without a Mock dataType always come from static JSON', async () => {  installBrowser('?source=mock')
  const originalFetch = globalThis.fetch
  let staticFetchUsed = false
  globalThis.fetch = async (url) => {
    staticFetchUsed = true
    return new Response(await readStatic(url))
  }
  try {
    const { loadReferenceField } = await import('../src/data/case0577Cfd.js')
    // volumePressure / ux / uy / uz 在 Mock 上没有对应 dataType。
    for (const field of ['volumePressure', 'ux', 'uy', 'uz']) {
      const data = await loadReferenceField('0415', field)
      assert.ok(data, `${field} 应能加载`)
      assert.equal(data.origin, 'static', `${field} 必须走静态 JSON`)
    }
    assert.ok(staticFetchUsed, '应命中 public/cfd 的静态文件')
  } finally {
    globalThis.fetch = originalFetch
    uninstallBrowser()
  }
})
