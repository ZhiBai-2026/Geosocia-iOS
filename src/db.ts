export interface User {
  id: string
  username: string
  salt: string
  passHash: string
  /** 六位纯数字用户码，全局唯一 */
  code: string
  /** 展示名称，可在「我的」中修改 */
  name: string
  bio: string
  /** 头像：本地模式为 dataURL，云端为公开 URL */
  avatar?: string
  isAdmin: boolean
  /** 违规次数（命中违禁词累计） */
  violationCount?: number
  /** 封禁截止时间戳，0 或未设置为未封禁 */
  bannedUntil?: number
  createdAt: number
}

export interface Friendship {
  a: string
  b: string
}

/** 待处理的好友申请 */
export interface FriendRequest {
  id: string
  fromId: string
  toId: string
  createdAt: number
}

/** 拉黑关系（blocker 拉黑了 blocked） */
export interface Block {
  blockerId: string
  blockedId: string
  createdAt: number
}

export type ChatKind = 'direct' | 'group'

export interface Chat {
  id: string
  kind: ChatKind
  memberIds: string[]
  /** 被管理员禁言的成员（群聊生效） */
  mutedIds: string[]
  /** 群名称（自定义群） */
  name?: string
  /** 群主（自定义群） */
  ownerId?: string
  /** 全体禁言（群聊） */
  allMuted?: boolean
  /** 群头像：本地模式为 dataURL，云端为公开 URL */
  avatar?: string
  /** 全员强制加入且无法退出的官方群 */
  forced?: boolean
  createdAt: number
}

export type MessageKind = 'text' | 'image' | 'voice'

export interface Message {
  id: string
  chatId: string
  senderId: string
  kind: MessageKind
  text?: string
  image?: string
  /** 语音消息的音频 URL / dataURL */
  audio?: string
  /** 语音时长（秒） */
  duration?: number
  /** 引用的消息 id */
  replyToId?: string
  /** 被 @ 的用户 id 列表；'all' 表示全体成员 */
  mentions?: string[]
  /** 是否已撤回 */
  recalled?: boolean
  createdAt: number
}

/** 消息可撤回的时间窗口 */
export const RECALL_WINDOW_MS = 3 * 60 * 1000

export interface DB {
  version: 1
  users: User[]
  friendships: Friendship[]
  requests: FriendRequest[]
  blocks: Block[]
  chats: Chat[]
  messages: Message[]
  /** userId -> chatId -> 最后已读时间 */
  reads: Record<string, Record<string, number>>
}

const DB_KEY = 'geosocia.db.v1'
const SESSION_KEY = 'geosocia.session.v1'
/** v1（墨聊）使用的旧键，首次读取时自动迁移 */
const LEGACY_DB_KEY = 'mochat.db.v1'
const LEGACY_SESSION_KEY = 'mochat.session.v1'

export const OFFICIAL_CHAT_ID = 'official'
export const OFFICIAL_CHAT_NAME = '官方交流群'

/** 全员强制加入、无法退出的群聊 */
export const FORCED_GROUPS = [
  { id: 'grp:youan', name: '幽暗市模拟人生' },
  { id: 'grp:gongchuang', name: '共创市模拟人生' },
  { id: 'grp:youchuang', name: '幽创市模拟人生' },
] as const

export function isForcedGroup(chatId: string): boolean {
  return FORCED_GROUPS.some((g) => g.id === chatId)
}

let cache: DB | null = null

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

export function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

async function digestPassword(raw: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(raw)
    const digest = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }
  // 非安全上下文下的兜底哈希（仅用于本地演示）
  let h1 = 0x811c9dc5
  let h2 = 0x1000193
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 ^ c, 0x85ebca6b)
  }
  return `fnv_${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}`
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  return digestPassword(`geosocia::${salt}::${password}`)
}

/** 兼容 v1 旧账号的密码校验 */
async function matchLegacyHash(password: string, salt: string, passHash: string): Promise<boolean> {
  return (await digestPassword(`mochat::${salt}::${password}`)) === passHash
}

/** 生成一个未被使用的六位数字用户码 */
export function generateUserCode(users: User[]): string {
  const used = new Set(users.map((u) => u.code))
  for (let i = 0; i < 20000; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000))
    if (!used.has(code)) return code
  }
  for (let n = 100000; n <= 999999; n++) {
    const code = String(n)
    if (!used.has(code)) return code
  }
  throw new Error('用户码已用尽，无法注册新用户')
}

/* ------------------------------------------------------------------ */
/* 读取 / 写入                                                         */
/* ------------------------------------------------------------------ */

export function getDB(): DB {
  if (!cache) throw new Error('数据尚未初始化')
  return cache
}

export function saveDB(db: DB): void {
  cache = db
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db))
  } catch {
    throw new Error('本机存储空间不足，请删除部分图片后重试')
  }
}

export function getSessionUserId(): string | null {
  try {
    const current = localStorage.getItem(SESSION_KEY)
    if (current) return current
    const legacy = localStorage.getItem(LEGACY_SESSION_KEY)
    if (!legacy) return null
    localStorage.setItem(SESSION_KEY, legacy)
    localStorage.removeItem(LEGACY_SESSION_KEY)
    return legacy
  } catch {
    return null
  }
}

export function setSessionUserId(id: string | null): void {
  try {
    if (id) localStorage.setItem(SESSION_KEY, id)
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
}

function readStoredDB(): DB | null {
  try {
    let raw = localStorage.getItem(DB_KEY)
    if (!raw) {
      const legacy = localStorage.getItem(LEGACY_DB_KEY)
      if (legacy) {
        raw = legacy
        localStorage.setItem(DB_KEY, legacy)
        localStorage.removeItem(LEGACY_DB_KEY)
      }
    }
    if (!raw) return null
    const parsed = JSON.parse(raw) as DB
    if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.messages)) return null
    if (!Array.isArray(parsed.friendships)) parsed.friendships = []
    if (!Array.isArray(parsed.requests)) parsed.requests = []
    if (!Array.isArray(parsed.blocks)) parsed.blocks = []
    if (!Array.isArray(parsed.chats)) parsed.chats = []
    parsed.chats = parsed.chats.map((c) => ({
      ...c,
      mutedIds: Array.isArray(c.mutedIds) ? c.mutedIds : [],
      allMuted: c.allMuted === true,
      forced: isForcedGroup(c.id) || c.forced === true,
    }))
    if (!parsed.reads) parsed.reads = {}
    parsed.messages = parsed.messages.map((m) => ({
      ...(m.text?.includes('墨聊') ? { ...m, text: m.text.replace(/墨聊/g, 'Geosocia') } : m),
      recalled: m.recalled === true,
    }))
    return parsed
  } catch {
    return null
  }
}

async function buildAdmin(users: User[]): Promise<User> {
  const salt = randomId()
  return {
    id: randomId(),
    username: 'admin',
    salt,
    passHash: await hashPassword('nan-admin', salt),
    code: generateUserCode(users),
    name: '官方管理员',
    bio: '官方账号 · 社区管理员',
    isAdmin: true,
    createdAt: Date.now(),
  }
}

/** 确保管理员与所有账号互为好友 */
export function ensureAdminFriendships(db: DB): DB {
  const admins = db.users.filter((u) => u.isAdmin)
  if (admins.length === 0) return db
  const pairs = new Set(db.friendships.map((f) => `${f.a}|${f.b}`))
  const friendships = [...db.friendships]
  for (const user of db.users) {
    for (const admin of admins) {
      if (user.id === admin.id) continue
      const [a, b] = [user.id, admin.id].sort()
      const key = `${a}|${b}`
      if (pairs.has(key)) continue
      pairs.add(key)
      friendships.push({ a, b })
    }
  }
  return friendships.length === db.friendships.length ? db : { ...db, friendships }
}

/** 确保三个全员群存在 */
export function ensureForcedGroups(db: DB): DB {
  const missing = FORCED_GROUPS.filter((g) => !db.chats.some((c) => c.id === g.id))
  if (missing.length === 0) return db
  const now = Date.now()
  const chats: Chat[] = missing.map((g) => ({
    id: g.id,
    kind: 'group',
    memberIds: [],
    mutedIds: [],
    name: g.name,
    forced: true,
    createdAt: now,
  }))
  return { ...db, chats: [...db.chats, ...chats] }
}

/** 首次启动时注入管理员账号与官方群 */
export async function bootstrap(): Promise<void> {
  const stored = readStoredDB()
  if (stored) {
    let next = stored
    if (!stored.users.some((u) => u.isAdmin)) {
      const admin = await buildAdmin(stored.users)
      next = { ...stored, users: [...stored.users, admin] }
    }
    next = ensureAdminFriendships(ensureForcedGroups(next))
    cache = next
    if (next !== stored) saveDB(next)
    return
  }

  const now = Date.now()
  const admin = await buildAdmin([])
  const db: DB = {
    version: 1,
    users: [admin],
    friendships: [],
    requests: [],
    blocks: [],
    chats: [
      { id: OFFICIAL_CHAT_ID, kind: 'group', memberIds: [], mutedIds: [], createdAt: now },
      ...FORCED_GROUPS.map((g) => ({
        id: g.id,
        kind: 'group' as const,
        memberIds: [],
        mutedIds: [],
        name: g.name,
        forced: true,
        createdAt: now,
      })),
    ],
    messages: [
      {
        id: randomId(),
        chatId: OFFICIAL_CHAT_ID,
        senderId: admin.id,
        kind: 'text',
        text: '欢迎来到 Geosocia 官方交流群。',
        createdAt: now - 1000 * 60 * 2,
      },
      {
        id: randomId(),
        chatId: OFFICIAL_CHAT_ID,
        senderId: admin.id,
        kind: 'text',
        text: '所有注册用户会自动加入本群，请友善交流，勿发布广告与违规内容。',
        createdAt: now - 1000 * 60,
      },
    ],
    reads: {},
  }
  saveDB(db)
}

/* ------------------------------------------------------------------ */
/* 账号                                                                */
/* ------------------------------------------------------------------ */

export async function registerAccount(
  db: DB,
  usernameInput: string,
  password: string,
): Promise<{ db: DB; user: User }> {
  const username = usernameInput.trim()
  if (username.length < 2 || username.length > 16) {
    throw new Error('用户名需为 2 - 16 个字符')
  }
  if (/\s/.test(username)) {
    throw new Error('用户名不能包含空格')
  }
  if (password.length < 4) {
    throw new Error('密码至少需要 4 位')
  }
  if (password.length > 64) {
    throw new Error('密码最长 64 位')
  }
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw new Error('该用户名已被注册')
  }

  const salt = randomId()
  const user: User = {
    id: randomId(),
    username,
    salt,
    passHash: await hashPassword(password, salt),
    code: generateUserCode(db.users),
    name: username,
    bio: '',
    isAdmin: false,
    createdAt: Date.now(),
  }
  const next: DB = {
    ...db,
    users: [...db.users, user],
    reads: { ...db.reads, [user.id]: {} },
  }
  // 管理员自动拥有所有注册者的好友
  return { db: ensureAdminFriendships(next), user }
}

export async function verifyLogin(db: DB, usernameInput: string, password: string): Promise<User> {
  const username = usernameInput.trim().toLowerCase()
  const user = db.users.find((u) => u.username.toLowerCase() === username)
  const fail = new Error('用户名或密码错误')
  if (!user) throw fail
  const hashed = await hashPassword(password, user.salt)
  if (hashed !== user.passHash && !(await matchLegacyHash(password, user.salt, user.passHash))) {
    throw fail
  }
  return user
}

export function updateProfile(
  db: DB,
  userId: string,
  patch: { name?: string; bio?: string; avatar?: string },
): DB {
  const name = patch.name?.trim()
  const bio = patch.bio?.trim()
  if (name !== undefined) {
    if (name.length < 1) throw new Error('名称不能为空')
    if (name.length > 20) throw new Error('名称最多 20 个字符')
  }
  if (bio !== undefined && bio.length > 60) throw new Error('简介最多 60 个字符')
  return {
    ...db,
    users: db.users.map((u) => {
      if (u.id !== userId) return u
      const next = { ...u }
      if (name !== undefined) next.name = name
      if (bio !== undefined) next.bio = bio
      if (patch.avatar !== undefined) next.avatar = patch.avatar || undefined
      return next
    }),
  }
}

/* ------------------------------------------------------------------ */
/* 好友                                                                */
/* ------------------------------------------------------------------ */

export function areFriends(db: DB, a: string, b: string): boolean {
  return db.friendships.some((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a))
}

export function getFriends(db: DB, userId: string): User[] {
  const ids = new Set<string>()
  for (const f of db.friendships) {
    if (f.a === userId) ids.add(f.b)
    else if (f.b === userId) ids.add(f.a)
  }
  return db.users
    .filter((u) => ids.has(u.id))
    .sort((x, y) => x.name.localeCompare(y.name, 'zh-Hans-CN'))
}

export function findUserByCode(db: DB, code: string): User | undefined {
  return db.users.find((u) => u.code === code)
}

export function addFriendByCode(
  db: DB,
  userId: string,
  codeInput: string,
): { db: DB; friend: User } {
  const code = codeInput.trim()
  if (!/^\d{6}$/.test(code)) throw new Error('请输入 6 位数字用户码')
  const friend = Array.isArray(db.users) ? findUserByCode(db, code) : undefined
  if (!friend) throw new Error('未找到该用户，请检查用户码')
  if (friend.id === userId) throw new Error('不能添加自己为好友')
  if (isBlockedBetween(db, userId, friend.id)) throw new Error('无法添加该用户')
  if (areFriends(db, userId, friend.id)) throw new Error('你们已经是好友了')
  const [a, b] = [userId, friend.id].sort()
  return {
    db: { ...db, friendships: [...db.friendships, { a, b }] },
    friend,
  }
}

export function removeFriend(db: DB, userId: string, friendId: string): DB {
  return {
    ...db,
    friendships: db.friendships.filter(
      (f) => !((f.a === userId && f.b === friendId) || (f.a === friendId && f.b === userId)),
    ),
  }
}

export function isBlockedBetween(db: DB, a: string, b: string): boolean {
  return db.blocks.some(
    (x) =>
      (x.blockerId === a && x.blockedId === b) ||
      (x.blockerId === b && x.blockedId === a),
  )
}

export function hasBlocked(db: DB, blockerId: string, blockedId: string): boolean {
  return db.blocks.some((x) => x.blockerId === blockerId && x.blockedId === blockedId)
}

export function getIncomingRequests(db: DB, userId: string): FriendRequest[] {
  return db.requests
    .filter((r) => r.toId === userId)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function getBlockedUsers(db: DB, userId: string): User[] {
  const ids = new Set(
    db.blocks.filter((b) => b.blockerId === userId).map((b) => b.blockedId),
  )
  return db.users
    .filter((u) => ids.has(u.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

function addFriendship(db: DB, a: string, b: string): DB {
  if (areFriends(db, a, b)) return db
  const [x, y] = [a, b].sort()
  return { ...db, friendships: [...db.friendships, { a: x, b: y }] }
}

export function sendFriendRequest(
  db: DB,
  fromId: string,
  codeInput: string,
): { db: DB; target: User; accepted: boolean } {
  const code = codeInput.trim()
  if (!/^\d{6}$/.test(code)) throw new Error('请输入 6 位数字用户码')
  const target = findUserByCode(db, code)
  if (!target) throw new Error('未找到该用户，请检查用户码')
  if (target.id === fromId) throw new Error('不能添加自己为好友')
  if (areFriends(db, fromId, target.id)) throw new Error('你们已经是好友了')
  if (isBlockedBetween(db, fromId, target.id)) throw new Error('无法添加该用户')

  const reverse = db.requests.find((r) => r.fromId === target.id && r.toId === fromId)
  if (reverse) {
    const next = addFriendship(
      { ...db, requests: db.requests.filter((r) => r.id !== reverse.id) },
      fromId,
      target.id,
    )
    return { db: next, target, accepted: true }
  }

  if (db.requests.some((r) => r.fromId === fromId && r.toId === target.id)) {
    throw new Error('好友申请已发送，请等待对方同意')
  }

  const request: FriendRequest = {
    id: randomId(),
    fromId,
    toId: target.id,
    createdAt: Date.now(),
  }
  return { db: { ...db, requests: [...db.requests, request] }, target, accepted: false }
}

export function respondFriendRequest(
  db: DB,
  userId: string,
  requestId: string,
  accept: boolean,
): DB {
  const request = db.requests.find((r) => r.id === requestId && r.toId === userId)
  if (!request) throw new Error('申请不存在或已处理')
  if (accept && isBlockedBetween(db, userId, request.fromId)) {
    throw new Error('无法添加该用户')
  }

  const requests = db.requests.filter((r) => r.id !== requestId)
  if (!accept) return { ...db, requests }
  return addFriendship({ ...db, requests }, userId, request.fromId)
}

export function blockUser(db: DB, actorId: string, targetId: string): DB {
  if (!db.users.some((u) => u.id === targetId)) throw new Error('用户不存在')
  if (targetId === actorId) throw new Error('不能拉黑自己')

  const blocks = hasBlocked(db, actorId, targetId)
    ? db.blocks
    : [...db.blocks, { blockerId: actorId, blockedId: targetId, createdAt: Date.now() }]
  const [a, b] = [actorId, targetId].sort()
  return {
    ...db,
    blocks,
    friendships: db.friendships.filter((f) => !(f.a === a && f.b === b)),
    requests: db.requests.filter(
      (r) =>
        !(
          (r.fromId === actorId && r.toId === targetId) ||
          (r.fromId === targetId && r.toId === actorId)
        ),
    ),
  }
}

export function unblockUser(db: DB, actorId: string, targetId: string): DB {
  return {
    ...db,
    blocks: db.blocks.filter(
      (b) => !(b.blockerId === actorId && b.blockedId === targetId),
    ),
  }
}

/* ------------------------------------------------------------------ */
/* 会话与消息                                                          */
/* ------------------------------------------------------------------ */

export function directChatId(a: string, b: string): string {
  return `dm:${[a, b].sort().join(':')}`
}

export function openDirectChat(
  db: DB,
  userId: string,
  friendId: string,
): { db: DB; chat: Chat } {
  if (isBlockedBetween(db, userId, friendId)) {
    throw new Error('你们之间存在拉黑关系，无法发起对话')
  }
  const id = directChatId(userId, friendId)
  const existing = db.chats.find((c) => c.id === id)
  if (existing) return { db, chat: existing }
  if (!areFriends(db, userId, friendId)) throw new Error('请先添加对方为好友')
  const chat: Chat = {
    id,
    kind: 'direct',
    memberIds: [userId, friendId].sort(),
    mutedIds: [],
    createdAt: Date.now(),
  }
  return { db: { ...db, chats: [...db.chats, chat] }, chat }
}

export function isChatMuted(chat: Chat, userId: string): boolean {
  return chat.kind === 'group' && chat.mutedIds.includes(userId)
}

/** 是否为群管理员：站点管理员，或该群群主 */
export function canManageGroup(db: DB, chat: Chat, userId: string): boolean {
  if (chat.kind !== 'group') return false
  const user = db.users.find((u) => u.id === userId)
  if (user?.isAdmin) return true
  return chat.ownerId === userId
}

/** 在全体禁言状态下是否仍可发言（管理员 / 群主可以） */
export function canSpeakInGroup(db: DB, chat: Chat, userId: string): boolean {
  return canManageGroup(db, chat, userId)
}

export function setChatMuted(
  db: DB,
  actorId: string,
  chatId: string,
  targetId: string,
  muted: boolean,
): DB {
  const chat = db.chats.find((c) => c.id === chatId)
  if (!chat || chat.kind !== 'group') throw new Error('该会话不支持禁言')
  if (!canManageGroup(db, chat, actorId)) throw new Error('只有群管理员可以操作禁言')
  const target = db.users.find((u) => u.id === targetId)
  if (!target) throw new Error('用户不存在')
  if (target.isAdmin) throw new Error('不能禁言管理员')
  if (chat.ownerId === targetId) throw new Error('不能禁言群主')

  const mutedIds = new Set(chat.mutedIds)
  if (muted) mutedIds.add(targetId)
  else mutedIds.delete(targetId)
  return {
    ...db,
    chats: db.chats.map((c) =>
      c.id === chatId ? { ...c, mutedIds: Array.from(mutedIds) } : c,
    ),
  }
}

/** 创建群聊：群主可邀请自己的好友 */
export function createGroupChat(
  db: DB,
  ownerId: string,
  nameInput: string,
  memberIds: string[],
): { db: DB; chat: Chat } {
  const name = nameInput.trim()
  if (name.length < 1) throw new Error('请填写群名称')
  if (name.length > 20) throw new Error('群名称最多 20 个字符')
  const unique = Array.from(new Set([ownerId, ...memberIds]))
  if (unique.length < 2) throw new Error('至少选择一位好友')
  for (const id of unique) {
    if (id !== ownerId && !areFriends(db, ownerId, id)) {
      throw new Error('只能邀请好友加入群聊')
    }
  }
  const chat: Chat = {
    id: `grp:${randomId()}`,
    kind: 'group',
    memberIds: unique,
    mutedIds: [],
    name,
    ownerId,
    allMuted: false,
    createdAt: Date.now(),
  }
  return { db: { ...db, chats: [...db.chats, chat] }, chat }
}

/** 全体禁言开关 */
export function setAllMuted(db: DB, actorId: string, chatId: string, allMuted: boolean): DB {
  const chat = db.chats.find((c) => c.id === chatId)
  if (!chat || chat.kind !== 'group') throw new Error('该会话不支持群管理')
  if (!canManageGroup(db, chat, actorId)) throw new Error('没有管理该群的权限')
  return {
    ...db,
    chats: db.chats.map((c) => (c.id === chatId ? { ...c, allMuted } : c)),
  }
}

/** 修改群昵称（管理员 / 群主） */
export function renameGroupChat(
  db: DB,
  actorId: string,
  chatId: string,
  nameInput: string,
): DB {
  const chat = db.chats.find((c) => c.id === chatId)
  if (!chat || chat.kind !== 'group') throw new Error('该会话不支持修改群昵称')
  if (!canManageGroup(db, chat, actorId)) throw new Error('只有管理员或群主可以修改群昵称')
  const name = nameInput.trim()
  if (name.length < 1) throw new Error('群昵称不能为空')
  if (name.length > 20) throw new Error('群昵称最多 20 个字符')
  return {
    ...db,
    chats: db.chats.map((c) => (c.id === chatId ? { ...c, name } : c)),
  }
}

/** 设置群头像（管理员 / 群主） */
export function setGroupAvatar(
  db: DB,
  actorId: string,
  chatId: string,
  avatar: string,
): DB {
  const chat = db.chats.find((c) => c.id === chatId)
  if (!chat || chat.kind !== 'group') throw new Error('该会话不支持修改群头像')
  if (!canManageGroup(db, chat, actorId)) throw new Error('只有管理员或群主可以修改群头像')
  return {
    ...db,
    chats: db.chats.map((c) => (c.id === chatId ? { ...c, avatar } : c)),
  }
}

/** 移出群成员（自定义群） */
export function removeGroupMember(db: DB, actorId: string, chatId: string, targetId: string): DB {
  const chat = db.chats.find((c) => c.id === chatId)
  if (!chat || chat.kind !== 'group') throw new Error('该会话不支持群管理')
  if (chat.id === OFFICIAL_CHAT_ID || isForcedGroup(chat.id)) {
    throw new Error('全员群不支持移出成员')
  }
  if (targetId === actorId) throw new Error('不能移出自己')
  if (!chat.memberIds.includes(targetId)) throw new Error('该用户不在群内')
  if (!canManageGroup(db, chat, actorId)) throw new Error('没有管理该群的权限')
  return {
    ...db,
    chats: db.chats.map((c) =>
      c.id === chatId
        ? {
            ...c,
            memberIds: c.memberIds.filter((id) => id !== targetId),
            mutedIds: c.mutedIds.filter((id) => id !== targetId),
          }
        : c,
    ),
  }
}

/** 设为 / 取消站点管理员（仅管理员可操作） */
export function setUserAdmin(db: DB, actorId: string, targetId: string, makeAdmin: boolean): DB {
  const actor = db.users.find((u) => u.id === actorId)
  if (!actor?.isAdmin) throw new Error('只有管理员可以设置管理员')
  if (actorId === targetId) throw new Error('不能修改自己的管理员状态')
  if (!db.users.some((u) => u.id === targetId)) throw new Error('用户不存在')
  return {
    ...db,
    users: db.users.map((u) => (u.id === targetId ? { ...u, isAdmin: makeAdmin } : u)),
  }
}

/** 管理员封禁 / 解封账号（bannedUntil 为 0 表示解封） */
export function setUserBanned(
  db: DB,
  actorId: string,
  targetId: string,
  bannedUntil: number,
): DB {
  const actor = db.users.find((u) => u.id === actorId)
  if (!actor?.isAdmin) throw new Error('只有管理员可以封禁账号')
  if (actorId === targetId) throw new Error('不能封禁自己')
  const target = db.users.find((u) => u.id === targetId)
  if (!target) throw new Error('用户不存在')
  if (target.isAdmin) throw new Error('不能封禁管理员账号')
  return {
    ...db,
    users: db.users.map((u) => (u.id === targetId ? { ...u, bannedUntil } : u)),
  }
}

/** 记录一次违规：首次警告，第二次起封禁 12 小时 */
export function registerViolation(
  db: DB,
  userId: string,
  now = Date.now(),
  banMs = 12 * 60 * 60 * 1000,
): { db: DB; count: number; bannedUntil: number } {
  const user = db.users.find((u) => u.id === userId)
  if (!user) throw new Error('用户不存在')
  const count = (user.violationCount ?? 0) + 1
  const bannedUntil = count >= 2 ? now + banMs : user.bannedUntil ?? 0
  return {
    db: {
      ...db,
      users: db.users.map((u) => (u.id === userId ? { ...u, violationCount: count, bannedUntil } : u)),
    },
    count,
    bannedUntil,
  }
}

/** 校验旧密码并设置新密码（本地模式） */
export async function changePasswordLocal(
  db: DB,
  userId: string,
  oldPassword: string,
  newPassword: string,
): Promise<DB> {
  const user = db.users.find((u) => u.id === userId)
  if (!user) throw new Error('用户不存在')
  const hashed = await hashPassword(oldPassword, user.salt)
  if (hashed !== user.passHash && !(await matchLegacyHash(oldPassword, user.salt, user.passHash))) {
    throw new Error('旧密码不正确')
  }
  if (newPassword.length < 4) throw new Error('新密码至少需要 4 位')
  if (newPassword.length > 64) throw new Error('新密码最长 64 位')
  if (newPassword === oldPassword) throw new Error('新密码不能与旧密码相同')
  const salt = randomId().slice(0, 12)
  const passHash = await hashPassword(newPassword, salt)
  return {
    ...db,
    users: db.users.map((u) => (u.id === userId ? { ...u, salt, passHash } : u)),
  }
}

/** 是否处于封禁中 */
export function isBanned(user: User | null | undefined, now = Date.now()): boolean {
  return Boolean(user?.bannedUntil && user.bannedUntil > now)
}

/** 是否能撤回某条消息 */
export function canRecall(message: Message, userId: string, now = Date.now()): boolean {  return (
    !message.recalled &&
    message.senderId === userId &&
    now - message.createdAt <= RECALL_WINDOW_MS
  )
}

export function recallMessage(db: DB, actorId: string, messageId: string): DB {
  const message = db.messages.find((m) => m.id === messageId)
  if (!message) throw new Error('消息不存在')
  if (message.senderId !== actorId) throw new Error('只能撤回自己的消息')
  if (message.recalled) return db
  if (!canRecall(message, actorId)) throw new Error('超过 3 分钟，无法撤回')
  return {
    ...db,
    messages: db.messages.map((m) =>
      m.id === messageId
        ? {
            ...m,
            recalled: true,
            text: undefined,
            image: undefined,
            audio: undefined,
            duration: undefined,
          }
        : m,
    ),
  }
}

export function sendMessage(
  db: DB,
  payload: {
    chatId: string
    senderId: string
    kind: MessageKind
    text?: string
    image?: string
    audio?: string
    duration?: number
    replyToId?: string
    mentions?: string[]
  },
): DB {
  const chat = db.chats.find((c) => c.id === payload.chatId)
  if (chat && isChatMuted(chat, payload.senderId)) {
    throw new Error('你已被管理员禁言，暂时无法在群内发言')
  }
  if (chat && chat.kind === 'group' && chat.allMuted && !canSpeakInGroup(db, chat, payload.senderId)) {
    throw new Error('群已开启全体禁言，暂时无法发言')
  }
  if (chat && chat.kind === 'direct') {
    const partner = chat.memberIds.find((id) => id !== payload.senderId)
    if (partner && isBlockedBetween(db, payload.senderId, partner)) {
      throw new Error('你们之间存在拉黑关系，无法发送消息')
    }
  }
  const message: Message = {
    id: randomId(),
    chatId: payload.chatId,
    senderId: payload.senderId,
    kind: payload.kind,
    text: payload.text,
    image: payload.image,
    audio: payload.audio,
    duration: payload.duration,
    replyToId: payload.replyToId,
    mentions: payload.mentions && payload.mentions.length > 0 ? payload.mentions : undefined,
    recalled: false,
    createdAt: Date.now(),
  }
  const userReads = { ...(db.reads[payload.senderId] ?? {}) }
  userReads[payload.chatId] = message.createdAt
  return {
    ...db,
    messages: [...db.messages, message],
    reads: { ...db.reads, [payload.senderId]: userReads },
  }
}

export function markChatRead(db: DB, userId: string, chatId: string): DB {
  const userReads = { ...(db.reads[userId] ?? {}) }
  const prev = userReads[chatId] ?? 0
  const now = Date.now()
  if (prev >= now) return db
  userReads[chatId] = now
  return { ...db, reads: { ...db.reads, [userId]: userReads } }
}

/* ------------------------------------------------------------------ */
/* 选择器                                                              */
/* ------------------------------------------------------------------ */

export function getChat(db: DB, chatId: string): Chat | undefined {
  return db.chats.find((c) => c.id === chatId)
}

export function getChatMessages(db: DB, chatId: string): Message[] {
  return db.messages.filter((m) => m.chatId === chatId).sort((a, b) => a.createdAt - b.createdAt)
}

export function getLastMessage(db: DB, chatId: string): Message | undefined {
  let last: Message | undefined
  for (const m of db.messages) {
    if (m.chatId === chatId && (!last || m.createdAt > last.createdAt)) last = m
  }
  return last
}

export function countUnread(db: DB, userId: string, chatId: string): number {
  const readAt = db.reads[userId]?.[chatId] ?? 0
  let count = 0
  for (const m of db.messages) {
    if (m.chatId === chatId && m.senderId !== userId && m.createdAt > readAt) count++
  }
  return count
}

/** 未读的 @ 提醒（含 @全体成员），按时间倒序 */
export function getUnreadMentions(
  db: DB,
  userId: string,
): { message: Message; chat: Chat }[] {
  const result: { message: Message; chat: Chat }[] = []
  for (const chat of getMyChats(db, userId)) {
    if (chat.kind !== 'group') continue
    const readAt = db.reads[userId]?.[chat.id] ?? 0
    for (const m of db.messages) {
      if (m.chatId !== chat.id || m.recalled || m.senderId === userId) continue
      if (m.createdAt <= readAt) continue
      const hit = m.mentions?.includes(userId) || m.mentions?.includes('all')
      if (hit) result.push({ message: m, chat })
    }
  }
  return result.sort((a, b) => b.message.createdAt - a.message.createdAt)
}

export function getDirectPartner(chat: Chat, userId: string): string | null {
  if (chat.kind !== 'direct') return null
  return chat.memberIds.find((id) => id !== userId) ?? null
}

export function getChatTitle(db: DB, chat: Chat, userId: string): string {
  if (chat.kind === 'group') {
    if (chat.name?.trim()) return chat.name
    if (chat.id === OFFICIAL_CHAT_ID) return OFFICIAL_CHAT_NAME
    return FORCED_GROUPS.find((g) => g.id === chat.id)?.name ?? '群聊'
  }
  const partnerId = getDirectPartner(chat, userId)
  const partner = db.users.find((u) => u.id === partnerId)
  return partner?.name ?? '未知用户'
}

function pinnedRank(chatId: string): number {
  if (chatId === OFFICIAL_CHAT_ID) return 0
  const index = FORCED_GROUPS.findIndex((g) => g.id === chatId)
  return index === -1 ? 99 : index + 1
}

export function getMyChats(db: DB, userId: string): Chat[] {
  return db.chats
    .filter(
      (c) =>
        c.id === OFFICIAL_CHAT_ID ||
        isForcedGroup(c.id) ||
        ((c.kind === 'direct' || c.kind === 'group') && c.memberIds.includes(userId)),
    )
    .sort((a, b) => {
      const ar = pinnedRank(a.id)
      const br = pinnedRank(b.id)
      if (ar !== br) return ar - br
      const at = getLastMessage(db, a.id)?.createdAt ?? a.createdAt
      const bt = getLastMessage(db, b.id)?.createdAt ?? b.createdAt
      return bt - at
    })
}
