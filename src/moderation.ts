/**
 * 内容风控：违禁词识别 + 违规计数。
 *
 * 词库按「极端辱骂 / 人肉开盒 / 人身威胁」三类维护。
 * 判定规则：首次命中记一次警告，第二次命中封禁 12 小时。
 * 云端模式下计数与封禁由服务端 RPC 最终裁决，这里的本地实现
 * 用于本地模式以及发送前的即时提示。
 */

export type ViolationCategory = 'extreme' | 'doxx' | 'threat'

export const BAN_DURATION_MS = 12 * 60 * 60 * 1000

const WORDS: Record<ViolationCategory, string[]> = {
  // 极端辱骂、淫秽低俗
  extreme: [
    '傻逼', '煞笔', '沙比', '傻比', '傻屌', '草泥马', '操你妈', '草你妈', '日你妈',
    '你妈死了', '去你妈的', '你妈的', '他妈的', '妈卖批', '妈了个逼', '狗娘养的',
    '狗杂种', '杂种', '贱人', '贱货', '婊子', '臭婊', '骚货', '王八蛋', '龟儿子',
    '弱智', '脑残', '智障', '低能儿', '狗东西', '畜生', '禽兽不如', '不要脸',
    '撸管', '打飞机', '鸡巴', '阴茎', '阴道', '做爱', '约炮', '援交',
    'cnm', 'nmsl', 'nmd', 'tmd', 'sb',
  ],
  // 人肉搜索、曝光现实身份
  doxx: [
    '开盒', '开你盒', '盒武器', '开盒你', '把人开了', '人肉搜索', '人肉你', '人肉他',
    '出道你', '把你出道', '查你户籍', '查你户口', '扒你信息', '曝光你信息', '曝光你地址',
    '挂你身份证', '曝你身份证', '查你全家', '曝光你全家', '扒你现实', '找你地址',
  ],
  // 人身安全威胁
  threat: [
    '杀了你', '杀你', '弄死你', '砍死你', '砍你', '打死你', '宰了你', '灭你全家',
    '杀你全家', '死你全家', '死全家', '去死吧', '去死', '捅死你', '捅你', '揍死你',
    '打断你的腿', '卸你一条腿', '烧死你', '活埋你', '做掉你', '要你命', '取你狗命',
    '弄残你', '废了你', '让你死', '等着死', '弄你全家',
  ],
}

export const CATEGORY_LABEL: Record<ViolationCategory, string> = {
  extreme: '极端辱骂或淫秽低俗内容',
  doxx: '人肉搜索、曝光他人隐私信息',
  threat: '人身安全威胁',
}

/** 归一化：小写 + 仅保留字母数字与汉字，避免用空格、符号、谐音分隔绕过 */
export function normalizeText(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')
}

export interface ViolationHit {
  word: string
  category: ViolationCategory
}

export function detectViolation(text: string): ViolationHit | null {
  if (!text) return null
  const normalized = normalizeText(text)
  if (!normalized) return null

  for (const category of Object.keys(WORDS) as ViolationCategory[]) {
    for (const word of WORDS[category]) {
      const needle = normalizeText(word)
      if (!needle) continue
      let from = normalized.indexOf(needle)
      while (from !== -1) {
        // 纯字母缩写要求两侧不是字母数字，避免误伤 usb、has been 等正常文本
        if (/^[a-z0-9]+$/.test(needle)) {
          const before = from > 0 ? normalized[from - 1] : ''
          const after = normalized[from + needle.length] ?? ''
          if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) {
            from = normalized.indexOf(needle, from + 1)
            continue
          }
        }
        return { word, category }
      }
    }
  }
  return null
}

export type ModerationLevel = 'warn' | 'ban'

export interface ModerationVerdict {
  allowed: boolean
  level: ModerationLevel
  /** 累计违规次数 */
  count: number
  bannedUntil: number
  message: string
}

const STORE_KEY = 'geosocia.moderation.v1'

interface ModerationRecord {
  count: number
  bannedUntil: number
}

function readAll(): Record<string, ModerationRecord> {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, ModerationRecord>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(data: Record<string, ModerationRecord>): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data))
  } catch {
    /* 存储不可用时忽略 */
  }
}

export function banRemainingText(bannedUntil: number): string {
  const ms = bannedUntil - Date.now()
  if (ms <= 0) return ''
  const hours = Math.floor(ms / 3600000)
  const minutes = Math.ceil((ms % 3600000) / 60000)
  return hours > 0 ? `${hours} 小时 ${minutes} 分钟` : `${minutes} 分钟`
}

/** 本地模式下的封禁状态查询 */
export function getLocalBan(userId: string): number {
  const rec = readAll()[userId]
  if (!rec) return 0
  return rec.bannedUntil > Date.now() ? rec.bannedUntil : 0
}

export function setLocalBan(userId: string, until: number): void {
  const all = readAll()
  const prev = all[userId] ?? { count: 0, bannedUntil: 0 }
  all[userId] = { ...prev, bannedUntil: until }
  writeAll(all)
}

/** 本地模式下记录一次违规并返回裁决结果 */
export function recordLocalViolation(userId: string, hit: ViolationHit): ModerationVerdict {
  const all = readAll()
  const prev = all[userId] ?? { count: 0, bannedUntil: 0 }
  const count = prev.count + 1
  const level: ModerationLevel = count >= 2 ? 'ban' : 'warn'
  const bannedUntil = level === 'ban' ? Date.now() + BAN_DURATION_MS : 0
  all[userId] = { count, bannedUntil }
  writeAll(all)

  const reason = CATEGORY_LABEL[hit.category]
  return {
    allowed: false,
    level,
    count,
    bannedUntil,
    message:
      level === 'ban'
        ? `你再次发布${reason}（违禁词：${hit.word}），账号已被封禁 12 小时。`
        : `警告：消息包含${reason}（违禁词：${hit.word}），已被拦截。再次违规将封禁账号 12 小时。`,
  }
}
