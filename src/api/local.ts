import {
  addFriendByCode,
  blockUser as blockUserStore,
  bootstrap as bootstrapStore,
  changePasswordLocal as changePasswordStore,
  createGroupChat,
  getDB,
  getSessionUserId,
  markChatRead,
  openDirectChat,
  recallMessage as recallMessageStore,
  registerAccount,
  registerViolation as registerViolationStore,
  removeFriend as removeFriendStore,
  renameGroupChat,
  setGroupAvatar as setGroupAvatarStore,
  removeGroupMember as removeGroupMemberStore,
  respondFriendRequest as respondFriendRequestStore,
  saveDB,
  sendFriendRequest,
  sendMessage as sendMessageStore,
  setAllMuted as setAllMutedStore,
  setChatMuted as setChatMutedStore,
  setSessionUserId,
  setUserAdmin as setUserAdminStore,
  setUserBanned as setUserBannedStore,
  unblockUser as unblockUserStore,
  updateProfile as updateProfileStore,
  verifyLogin,
} from '../db'
import { seedDeviceAccounts } from '../deviceLimit'
import type { Backend } from './types'

/** 基于 localStorage 的本地后端，默认模式，行为与 v1 完全一致 */
export const localBackend: Backend = {
  mode: 'local',

  async bootstrap() {
    await bootstrapStore()
    seedDeviceAccounts(
      getDB()
        .users.filter((u) => !u.isAdmin)
        .map((u) => u.id),
    )
  },

  getSessionUserId,

  async setSessionUserId(id) {
    setSessionUserId(id)
  },

  async loadDB() {
    return getDB()
  },

  async register(username, password) {
    const result = await registerAccount(getDB(), username, password)
    saveDB(result.db)
    return result
  },

  async login(username, password) {
    const user = await verifyLogin(getDB(), username, password)
    return { db: getDB(), user }
  },

  async addFriend(userId, code) {
    const result = addFriendByCode(getDB(), userId, code)
    saveDB(result.db)
    return result
  },

  async requestFriend(userId, code) {
    const result = sendFriendRequest(getDB(), userId, code)
    saveDB(result.db)
    return result
  },

  async respondFriendRequest(userId, requestId, accept) {
    const next = respondFriendRequestStore(getDB(), userId, requestId, accept)
    saveDB(next)
    return next
  },

  async removeFriend(userId, friendId) {
    const next = removeFriendStore(getDB(), userId, friendId)
    saveDB(next)
    return next
  },

  async blockUser(userId, targetId) {
    const next = blockUserStore(getDB(), userId, targetId)
    saveDB(next)
    return next
  },

  async unblockUser(userId, targetId) {
    const next = unblockUserStore(getDB(), userId, targetId)
    saveDB(next)
    return next
  },

  async openDirectChat(userId, friendId) {
    const result = openDirectChat(getDB(), userId, friendId)
    if (result.db !== getDB()) saveDB(result.db)
    return result
  },

  async createGroup(ownerId, name, memberIds) {
    const result = createGroupChat(getDB(), ownerId, name, memberIds)
    saveDB(result.db)
    return result
  },

  async setGroupName(actorId, chatId, name) {
    const next = renameGroupChat(getDB(), actorId, chatId, name)
    saveDB(next)
    return next
  },

  async setGroupAvatar(actorId, chatId, avatar) {
    const next = setGroupAvatarStore(getDB(), actorId, chatId, avatar)
    saveDB(next)
    return next
  },

  async sendMessage(payload) {
    const next = sendMessageStore(getDB(), payload)
    saveDB(next)
    return next
  },

  async recallMessage(actorId, messageId) {
    const next = recallMessageStore(getDB(), actorId, messageId)
    saveDB(next)
    return next
  },

  async updateProfile(userId, patch) {
    const next = updateProfileStore(getDB(), userId, patch)
    saveDB(next)
    return next
  },

  async markRead(userId, chatId) {
    const next = markChatRead(getDB(), userId, chatId)
    if (next !== getDB()) saveDB(next)
    return next
  },

  async setChatMuted(actorId, chatId, targetId, muted) {
    const next = setChatMutedStore(getDB(), actorId, chatId, targetId, muted)
    saveDB(next)
    return next
  },

  async setAllMuted(actorId, chatId, allMuted) {
    const next = setAllMutedStore(getDB(), actorId, chatId, allMuted)
    saveDB(next)
    return next
  },

  async removeGroupMember(actorId, chatId, targetId) {
    const next = removeGroupMemberStore(getDB(), actorId, chatId, targetId)
    saveDB(next)
    return next
  },

  async setUserAdmin(actorId, targetId, makeAdmin) {
    const next = setUserAdminStore(getDB(), actorId, targetId, makeAdmin)
    saveDB(next)
    return next
  },

  async setUserBanned(actorId, targetId, bannedUntil) {
    const next = setUserBannedStore(getDB(), actorId, targetId, bannedUntil)
    saveDB(next)
    return next
  },

  async registerViolation(userId) {
    const result = registerViolationStore(getDB(), userId)
    saveDB(result.db)
    return { db: result.db, count: result.count, bannedUntil: result.bannedUntil }
  },

  async changePassword(userId, oldPassword, newPassword) {
    const next = await changePasswordStore(getDB(), userId, oldPassword, newPassword)
    saveDB(next)
    return next
  },

  async getRefreshToken() {
    return null
  },

  async restoreSession() {
    return getDB()
  },

  subscribe() {
    return () => {}
  },
}
