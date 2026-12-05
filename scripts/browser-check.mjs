// 浏览器端验收脚本：用系统 Edge 跑真实页面，检查
//   1) 数据来源徽标是否按预期显示（本地静态 / 云端 Mock 占位样例）
//   2) 云端失败时是否回退静态数据并显示失败原因
//   3) 截图与数据导出是否真的产出文件
//
// 用法：node scripts/browser-check.mjs [baseUrl]
// 不属于产品代码，只用于交付前的本地验收。
// playwright-core 没有写进 package.json（它只用于本地验收，不该给上游仓库加依赖）：
//   npm i --no-save playwright-core
// 脚本用系统已安装的 Edge/Chrome，不额外下载浏览器。
import { chromium } from 'playwright-core'
import { statSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const baseUrl = process.argv[2] ?? 'http://localhost:4173'
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const outDir = join(tmpdir(), 'flowviz-browser-check')
await mkdir(outDir, { recursive: true })

// 路由形态要跟部署一致，否则测不到真实行为：
//   - GitHub Pages 用哈希路由（/#/visualization?...），查询参数在 hash 里
//   - 本地 preview 默认 history 路由（/visualization?...）
// 哈希模式下换 ?source=mock 是同页路由切换，不重新取数就会继续显示上一份静态数据；
// history 模式是整页刷新，天然会重新取数。两种都要验。
//
// 本地要跑哈希模式时用：VITE_ROUTER_MODE=hash npm run build && npm run preview
const browser = await chromium.launch({ executablePath: edge, headless: true })

// 用真实浏览器探测：带 # 的地址在 history 模式下打不开案例页，
// 在 hash 模式下能打开。直接从产物里找标识符不可靠。
async function detectHashRoute(base) {
  const probe = await browser.newPage()
  try {
    await probe.goto(`${base}/#/cases`, { waitUntil: 'networkidle' })
    await probe.waitForSelector('h1', { timeout: 15_000 })
    const heading = await probe.$eval('h1', (el) => el.textContent.trim())
    return heading.includes('案例库')
  } catch {
    return false
  } finally {
    await probe.close()
  }
}

const hashRoute = await detectHashRoute(baseUrl)
console.log(`目标 ${baseUrl} 路由形态：${hashRoute ? 'hash' : 'history'}`)
function pageUrl(path, query = '') {
  return hashRoute
    ? `${baseUrl}/#${path}${query ? `?${query}` : ''}`
    : `${baseUrl}${path}${query ? `?${query}` : ''}`
}

const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1600, height: 1000 } })
const page = await context.newPage()

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

async function sourceBadge() {
  await page.waitForSelector('.source-badge', { timeout: 20_000 })
  return page.$eval('.source-badge', (el) => ({
    text: el.textContent.replace(/\s+/g, ' ').trim(),
    cls: el.className,
  }))
}

// --- 1. 默认走本地静态 JSON ---
await page.goto(pageUrl('/visualization', 'case=0415&field=surfacePressure'), { waitUntil: 'networkidle' })
let badge = await sourceBadge()
check('默认来源标记为本地静态 JSON', badge.text.includes('本地静态 JSON'), badge.text)
check('静态来源无回退警告', !badge.text.includes('回退'), badge.text)

const staticNotice = await page.$eval('.cfd-notice', (el) => el.textContent.replace(/\s+/g, ' ').trim())
check('静态点云点数为真实量级', /1,024 点/.test(staticNotice), staticNotice)

// --- 2. ?source=mock 命中云端，占位样例要被标注 ---
await page.goto(pageUrl('/visualization', 'case=0415&field=surfacePressure&source=mock'), { waitUntil: 'networkidle' })
badge = await sourceBadge()
check('source=mock 时来源标记为云端 Mock', badge.text.includes('云端 Mock'), badge.text)
check('云端占位样例被明确标注', badge.text.includes('占位样例'), badge.text)

// --- 2b. 哈希路由下切换来源必须重新取数 ---
// 同页路由切换不会整页刷新。若不重新请求，页面会继续显示上一份静态数据，
// 把「根本没请求云端」显示成「本地静态 JSON」，验收就会假通过。
// history 路由下换地址是整页刷新，这里用模拟地址跳转来验证重新取数。
const switchContext = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
const switchPage = await switchContext.newPage()
await switchPage.goto(pageUrl('/visualization', 'case=0415&field=surfacePressure'), { waitUntil: 'networkidle' })
await switchPage.waitForSelector('.source-badge', { timeout: 20_000 })
const beforeSwitch = await switchPage.$eval('.source-badge', (el) => el.textContent.replace(/\s+/g, ' ').trim())
await switchPage.goto(pageUrl('/visualization', 'case=0415&field=surfacePressure&source=mock'), { waitUntil: 'networkidle' })
await switchPage.waitForFunction(
  () => document.querySelector('.source-badge')?.textContent.includes('云端 Mock'),
  null,
  { timeout: 20_000 }
).catch(() => {})
const afterSwitch = await switchPage.$eval('.source-badge', (el) => el.textContent.replace(/\s+/g, ' ').trim())
check('切换来源后重新取数并更新来源标记', afterSwitch.includes('云端 Mock'), `切换前 ${beforeSwitch} → 切换后 ${afterSwitch}`)
await switchContext.close()

// --- 3. 截图导出 ---
const png = await page.evaluate(async () => {
  const canvas = document.querySelector('canvas')
  if (!canvas) return null
  return canvas.toDataURL('image/png').slice(0, 32)
})
check('画布可导出 PNG 数据', Boolean(png && png.startsWith('data:image/png')), String(png).slice(0, 40))

const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 15_000 }),
  page.getByRole('button', { name: '截图 PNG' }).click(),
])
const pngPath = join(outDir, download.suggestedFilename())
await download.saveAs(pngPath)
check('截图按钮产出 PNG 文件', statSync(pngPath).size > 1000, pngPath)

// --- 4. 数据导出 ---
const [dataDownload] = await Promise.all([
  page.waitForEvent('download', { timeout: 15_000 }),
  page.getByRole('button', { name: '数据 JSON' }).click(),
])
const jsonPath = join(outDir, dataDownload.suggestedFilename())
await dataDownload.saveAs(jsonPath)
const exported = JSON.parse(await readFile(jsonPath, 'utf8'))
check('数据导出为合法 JSON', exported.format === 'flowviz-point-cloud/v1', exported.format)
check('导出含坐标与数值', Array.isArray(exported.points) && exported.points.length === exported.pointCount,
  `${exported.points?.length} 点`)
check('导出标注数据来源', Boolean(exported.originLabel), exported.originLabel)

// --- 5. 云端不可用时必须明确提示回退，不能假装成功 ---
// 断网或 Mock 报错时，页面应显示「已回退本地静态数据」和失败原因。
const offlineContext = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
await offlineContext.route('**://m1.apifoxmock.com/**', (route) => route.abort('connectionfailed'))
const offlinePage = await offlineContext.newPage()
await offlinePage.goto(pageUrl('/visualization', 'case=0415&field=surfacePressure&source=mock'), { waitUntil: 'networkidle' })
await offlinePage.waitForSelector('.source-badge', { timeout: 20_000 })
const fallbackBadge = await offlinePage.$eval('.source-badge', (el) => el.textContent.replace(/\s+/g, ' ').trim())
check('云端不可用时明确提示已回退', fallbackBadge.includes('回退'), fallbackBadge)
check('回退提示包含失败原因', /network|timeout|http|business|shape/.test(fallbackBadge), fallbackBadge)
await offlinePage.screenshot({ path: join(outDir, 'mock-fallback.png'), fullPage: false })
await offlineContext.close()

// --- 6. 仿真页提交：成功与失败两条路径都要能分辨 ---
await page.goto(pageUrl('/simulation', 'case=0415'), { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /验证并模拟提交/ }).click()
await page.waitForSelector('.modal-card', { timeout: 20_000 }).catch(() => {})
const modalText = await page.$eval('body', (el) => el.textContent.replace(/\s+/g, ' '))
check('提交结果弹窗出现', modalText.includes('任务编号') || modalText.includes('云端提交失败'), modalText.slice(0, 120))
check('提交成功时显示任务编号', modalText.includes('任务编号'), modalText.slice(0, 120))
check('提交成功时不出现失败文案', !modalText.includes('云端提交失败'), modalText.slice(0, 120))

await page.screenshot({ path: join(outDir, 'simulation-result.png'), fullPage: false })

// 云端不可达时，提交应明确说"未创建真实任务"并给出原因，不能出现任务编号。
const submitOfflineContext = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
await submitOfflineContext.route('**://m1.apifoxmock.com/**', (route) => route.abort('connectionfailed'))
const submitOfflinePage = await submitOfflineContext.newPage()
await submitOfflinePage.goto(pageUrl('/simulation', 'case=0415'), { waitUntil: 'networkidle' })
await submitOfflinePage.getByRole('button', { name: /验证并模拟提交/ }).click()
await submitOfflinePage.waitForSelector('.modal-card', { timeout: 20_000 }).catch(() => {})
const offlineModalText = await submitOfflinePage.$eval('body', (el) => el.textContent.replace(/\s+/g, ' '))
check('云端不可达时提示未创建真实任务', offlineModalText.includes('云端提交失败'), offlineModalText.slice(0, 120))
check('云端不可达时不出现任务编号', !offlineModalText.includes('任务编号'), offlineModalText.slice(0, 120))
await submitOfflinePage.screenshot({ path: join(outDir, 'simulation-submit-failed.png'), fullPage: false })
await submitOfflineContext.close()

await page.goto(pageUrl('/visualization', 'case=0415&field=surfacePressure&source=mock'), { waitUntil: 'networkidle' })
await page.screenshot({ path: join(outDir, 'mock-placeholder.png'), fullPage: false })

await browser.close()

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 通过  输出目录：${outDir}`)
if (failed.length) {
  console.log('失败项：')
  for (const f of failed) console.log(`  - ${f.name} ${f.detail}`)
  process.exitCode = 1
}
