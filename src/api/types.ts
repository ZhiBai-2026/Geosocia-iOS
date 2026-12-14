import type { Chat, DB, MessageKind, User } from '../db'

export type BackendMode = 'local' | 'supabase'

export interface SendMessagePayload {
  chatId: string
  senderId: string
  kind: MessageKind
  text?: string
  image?: string
  /** 语音消息的音频 dataURL */
  audio?: string
  /** 语音时长（秒） */
  duration?: number
  /** 引用的消息 id */
  replyToId?: string
  /** 被 @ 的用户 id；'all' 表示全体成员 */
  mentions?: string[]
}

export interface ProfilePatch {
  name?: string
  bio?: string
  /** 头像 dataURL（云端会先上传） */
  avatar?: string
}

export interface RequestFriendResult {
  db: DB
  target: User
  /** 对方此前已申请过，本次直接成为好友 */
  accepted: boolean
}

/**
 * 统一的数据后端接口。
 *
 * 本地模式（local.ts）与 Supabase 模式（supabase.ts）都实现该接口，
 * 上层通过 `src/api/index.ts` 选择具体实现，页面与状态层无需感知差异。
 *
 * 约定：除登录态相关方法外，所有写操作都会返回写入后的完整数据库快照，
 * 便于前端直接替换状态。
 */
export interface Backend {
  readonly mode: BackendMode
  /** 首次启动：注入本地种子数据 / 恢复 Supabase 会话 */
  bootstrap(): Promise<void>
  /** 当前登录用户 id（未登录返回 null） */
  getSessionUserId(): string | null
  /** 写入或清除登录态（Supabase 模式下清除会执行 signOut） */
  setSessionUserId(id: string | null): Promise<void>
  /** 拉取当前用户可见的完整数据快照 */
  loadDB(): Promise<DB>
  register(username: string, password: string): Promise<{ db: DB; user: User }>
  login(username: string, password: string): Promise<{ db: DB; user: User }>
  addFriend(userId: string, code: string): Promise<{ db: DB; friend: User }>
  requestFriend(userId: string, code: string): Promise<RequestFriendResult>
  respondFriendRequest(userId: string, requestId: string, accept: boolean): Promise<DB>
  removeFriend(userId: string, friendId: string): Promise<DB>
  blockUser(userId: string, targetId: string): Promise<DB>
  unblockUser(userId: string, targetId: string): Promise<DB>
  openDirectChat(userId: string, friendId: string): Promise<{ db: DB; chat: Chat }>
  /** 创建群聊（群主邀请自己的好友） */
  createGroup(ownerId: string, name: string, memberIds: string[]): Promise<{ db: DB; chat: Chat }>
  /** 修改群昵称（仅管理员） */
  setGroupName(actorId: string, chatId: string, name: string): Promise<DB>
  /** 设置群头像（仅管理员） */
  setGroupAvatar(actorId: string, chatId: string, avatar: string): Promise<DB>
  sendMessage(payload: SendMessagePayload): Promise<DB>
  /** 撤回消息（发送者 3 分钟内） */
  recallMessage(actorId: string, messageId: string): Promise<DB>
  updateProfile(userId: string, patch: ProfilePatch): Promise<DB>
  markRead(userId: string, chatId: string): Promise<DB>
  /** 管理员禁言 / 解除禁言群成员 */
  setChatMuted(
    actorId: string,
    chatId: string,
    targetId: string,
    muted: boolean,
  ): Promise<DB>
  /** 群全体禁言开关（管理员 / 群主） */
  setAllMuted(actorId: string, chatId: string, allMuted: boolean): Promise<DB>
  /** 移出群成员（管理员 / 群主，自定义群） */
  removeGroupMember(actorId: string, chatId: string, targetId: string): Promise<DB>
  /** 设为 / 取消站点管理员（仅管理员） */
  setUserAdmin(actorId: string, targetId: string, makeAdmin: boolean): Promise<DB>
  /** 管理员封禁 / 解封账号；bannedUntil 为 0 表示解封 */
  setUserBanned(actorId: string, targetId: string, bannedUntil: number): Promise<DB>
  /** 记录一次违禁词命中，返回累计次数与封禁截止时间 */
  registerViolation(
    userId: string,
    detail: { word: string; category: string },
  ): Promise<{ db: DB; count: number; bannedUntil: number }>
  /** 修改密码（需校验旧密码） */
  changePassword(userId: string, oldPassword: string, newPassword: string): Promise<DB>
  /** 当前会话的 refresh token（本地模式返回 null） */
  getRefreshToken(): Promise<string | null>
  /** 用本机保存的 refresh token 免密恢复会话 */
  restoreSession(refreshToken: string): Promise<DB>
  /** 订阅远端变更（本地模式为空实现），返回取消订阅函数 */
  subscribe(onChange: () => void): () => void
}
