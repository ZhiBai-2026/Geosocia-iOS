#!/usr/bin/env node
/**
 * 组装官网发布目录：
 *   site/index.html        官网落地页
 *   site/app/              网页版（Vite 构建产物）
 *   site/version.json      版本 / 更新日志 / APK 信息（前端实时读取）
 *   site/*.apk             安装包
 *
 * 发版流程：改 package.json 版本 -> 放进新 APK -> npm run release
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const boardDist = join(root, 'board-dist')
const publicDir = join(root, 'public')
const downloadsDir = join(root, 'downloads')
const landing = join(root, 'landing')
const out = join(root, 'site')

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const webVersion = pkg.version

let changelog = []
try {
  changelog = JSON.parse(readFileSync(join(root, 'releases.json'), 'utf8'))
} catch {
  console.warn('! 未找到 releases.json，更新日志为空')
}

// 选出 public 目录下版本号最高的 APK
function pickApk() {
  if (!existsSync(publicDir)) return null
  const files = existsSync(downloadsDir) ? readdirSync(downloadsDir).filter((f) => /^Geosocia-v\d+\.\d+\.\d+\.apk$/.test(f)) : []
  if (!files.length) return null
  const parse = (f) => f.match(/v(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number)
  files.sort((a, b) => {
    const [a1, a2, a3] = parse(a)
    const [b1, b2, b3] = parse(b)
    return a1 - b1 || a2 - b2 || a3 - b3
  })
  const latest = files[files.length - 1]
  return { file: latest, version: latest.match(/v(\d+\.\d+\.\d+)/)[1] }
}

const apk = pickApk()
const apkSize = apk ? statSync(join(downloadsDir, apk.file)).size : 0
const sizeText = apkSize ? `${(apkSize / 1024 / 1024).toFixed(1)} MB` : '未知大小'

const versionJson = {
  web: { version: webVersion },
  apk: {
    version: apk ? apk.version : null,
    url: apk ? `/${apk.file}` : null,
    sizeText,
    sizeBytes: apkSize,
  },
  changelog,
  generatedAt: new Date().toISOString(),
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

// 1. 官网
cpSync(join(root, 'index.html'), join(out, 'index.html'))

// 2. 网页版
if (!existsSync(dist)) {
  console.error('× dist 不存在，请先执行 npm run build')
  process.exit(1)
}
cpSync(dist, join(out, 'app'), { recursive: true })

// 3. 独立公告板（npm run release 会先构建 board-dist）
if (existsSync(boardDist)) {
  cpSync(boardDist, join(out, 'board'), { recursive: true })
}

// 4. APK + 宣传片等静态资源（独立目录，不打进 App / APK）
if (existsSync(downloadsDir)) {
  for (const f of readdirSync(downloadsDir)) {
    if (f.endsWith('.apk') || f.endsWith('.mp4')) {
      cpSync(join(downloadsDir, f), join(out, f))
    }
  }
}

// 4. 版本信息（同时写回 landing，便于本地直接打开预览）
const json = JSON.stringify(versionJson, null, 2)
writeFileSync(join(out, 'version.json'), json)
writeFileSync(join(landing, 'version.json'), json)

console.log(`✓ 官网已生成：${out}`)
console.log(`  网页版 v${webVersion}`)
console.log(`  客户端 ${apk ? `v${apk.version}（${sizeText}）` : '未找到 APK'}`)
console.log(`  更新日志 ${changelog.length} 条`)
