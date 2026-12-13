/**
 * 登录记忆（免密登录）。
 *
 * 只在本机保存「登录过的账号」与一个设备凭证，不上传服务器。
 * - 本地模式：凭证存在即视为本机可信，可直接进入。
 * - 云端模式：Supabase 会话本身持久化；若会话仍有效则一键进入，
 *   会话失效时回退到输入密码（用户名已预填）。
 */

export interface RememberedAccount {
  userId: string
  username: string
  name: string
  /** 最近一次登录时间 */
  at: number
  /** 云端会话恢复用的 refresh token（本地模式为空） */
  refreshToken?: string
}

const LIST_KEY = 'geosocia.remember.list.v1'
const TOKEN_KEY = 'geosocia.remember.token.v1'
const MAX_ACCOUNTS = 5

function readList(): RememberedAccount[] {
  try {
    const raw = localStorage.getItem(LIST_KEY)
    const parsed = raw ? (JSON.parse(raw) as RememberedAccount[]) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && typeof item.userId === 'string').slice(0, MAX_ACCOUNTS)
  } catch {
    return []
  }
}

function writeList(list: RememberedAccount[]): void {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(list.slice(0, MAX_ACCOUNTS)))
  } catch {
    /* 隐私模式下写入失败时降级为不记忆 */
  }
}

export function listRemembered(): RememberedAccount[] {
  return readList().sort((a, b) => b.at - a.at)
}

export function rememberAccount(
  account: {
    id: string
    username: string
    name: string
  },
  refreshToken?: string | null,
): void {
  const list = readList().filter((item) => item.userId !== account.id)
  const prev = readList().find((item) => item.userId === account.id)
  list.unshift({
    userId: account.id,
    username: account.username,
    name: account.name,
    at: Date.now(),
    refreshToken: refreshToken ?? prev?.refreshToken,
  })
  writeList(list)
  ensureToken(account.id)
}

/** 读取用于免密恢复的 refresh token */
export function getRememberToken(userId: string): string {
  return readList().find((item) => item.userId === userId)?.refreshToken ?? ''
}

export function forgetAccount(userId: string): void {
  writeList(readList().filter((item) => item.userId !== userId))
  dropToken(userId)
}

export function clearRemembered(): void {
  writeList([])
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 忽略 */
  }
}

/* ---------------- 设备凭证 ---------------- */

function readTokens(): Record<string, string> {
  try {
    const raw = localStorage.getItem(TOKEN_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeTokens(tokens: Record<string, string>): void {
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens))
  } catch {
    /* 忽略 */
  }
}

function newToken(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function ensureToken(userId: string): string {
  const tokens = readTokens()
  if (!tokens[userId]) {
    tokens[userId] = newToken()
    writeTokens(tokens)
  }
  return tokens[userId]
}

function dropToken(userId: string): void {
  const tokens = readTokens()
  if (tokens[userId]) {
    delete tokens[userId]
    writeTokens(tokens)
  }
}

/** 本机是否保存了该账号的免密凭证 */
export function hasRememberToken(userId: string): boolean {
  return Boolean(readTokens()[userId])
}
