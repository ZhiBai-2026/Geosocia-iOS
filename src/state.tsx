import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { getFriends, isBanned, type DB, type MessageKind, type User } from './db'
import { backend, backendMode, type BackendMode } from './api'
import { assertDeviceCanRegister, recordDeviceAccount } from './deviceLimit'
import { notify } from './toast'
import { banRemainingText, detectViolation } from './moderation'
import {
  getRememberToken,
  listRemembered,
  rememberAccount,
  forgetAccount,
  type RememberedAccount,
} from './remember'

interface AppContextValue {
  db: DB
  me: User | null
  friends: User[]
  loading: boolean
  backendMode: BackendMode
  login: (username: string, password: string) => Promise<User>
  createAccount: (username: string, password: string) => Promise<User>
  enter: (userId: string) => void
  logout: () => void
  addFriend: (code: string) => Promise<User>
  requestFriend: (code: string) => Promise<{ target: User; accepted: boolean }>
  respondRequest: (requestId: string, accept: boolean) => Promise<void>
  dropFriend: (friendId: string) => Promise<void>
  blockUser: (targetId: string) => Promise<void>
  unblockUser: (targetId: string) => Promise<void>
  startChat: (friendId: string) => Promise<string>
  createGroup: (name: string, memberIds: string[]) => Promise<string>
  /** 修改群昵称（仅管理员） */
  setGroupName: (chatId: string, name: string) => Promise<void>
  /** 设置群头像（仅管理员） */
  setGroupAvatar: (chatId: string, avatar: string) => Promise<void>
  send: (
    chatId: string,
    payload: {
      kind: MessageKind
      text?: string
      image?: string
      audio?: string
      duration?: number
      replyToId?: string
      mentions?: string[]
    },
  ) => Promise<void>
  recall: (messageId: string) => Promise<void>
  saveProfile: (name: string, bio: string, avatar?: string) => Promise<void>
  markRead: (chatId: string) => Promise<void>
  setChatMuted: (chatId: string, targetId: string, muted: boolean) => Promise<void>
  setAllMuted: (chatId: string, allMuted: boolean) => Promise<void>
  removeGroupMember: (chatId: string, targetId: string) => Promise<void>
  setUserAdmin: (targetId: string, makeAdmin: boolean) => Promise<void>
  /** 管理员封禁 / 解封账号 */
  setUserBanned: (targetId: string, bannedUntil: number) => Promise<void>
  /** 修改密码 */
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>
  /** 本机登录记忆 */
  remembered: RememberedAccount[]
  quickLogin: (userId: string) => Promise<void>
  forgetRemembered: (userId: string) => void
  /** 当前账号是否被封禁 */
  banned: boolean
}

const EMPTY_DB: DB = {
  version: 1,
  users: [],
  friendships: [],
  requests: [],
  blocks: [],
  chats: [],
  messages: [],
  reads: {},
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(EMPTY_DB)
  const [meId, setMeId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [remembered, setRemembered] = useState<RememberedAccount[]>(() => listRemembered())

  useEffect(() => {
    let alive = true
    const boot = async () => {
      try {
        await backend.bootstrap()
        const snapshot = await backend.loadDB()
        if (!alive) return
        setDb(snapshot)
        const sessionId = backend.getSessionUserId()
        setMeId(sessionId && snapshot.users.some((u) => u.id === sessionId) ? sessionId : null)
      } catch (err) {
        if (alive) notify((err as Error).message)
      } finally {
        if (alive) setLoading(false)
      }
    }
    void boot()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let timer: number | undefined
    const unsubscribe = backend.subscribe(() => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        backend
          .loadDB()
          .then(setDb)
          .catch(() => {})
      }, 120)
    })
    return () => {
      unsubscribe()
      if (timer) window.clearTimeout(timer)
    }
  }, [])

  const me = useMemo(
    () => (meId ? db.users.find((u) => u.id === meId) ?? null : null),
    [db, meId],
  )

  const friends = useMemo(() => (me ? getFriends(db, me.id) : []), [db, me])

  const login = useCallback(async (username: string, password: string) => {
    const result = await backend.login(username, password)
    await backend.setSessionUserId(result.user.id)
    setDb(result.db)
    setMeId(result.user.id)
    const refresh = await backend.getRefreshToken().catch(() => null)
    rememberAccount(result.user, refresh)
    setRemembered(listRemembered())
    return result.user
  }, [])

  /** 免密登录：用本机保存的会话凭证恢复 */
  const quickLogin = useCallback(async (userId: string) => {
    const account = listRemembered().find((item) => item.userId === userId)
    if (!account) throw new Error('该账号的登录记忆已失效，请使用密码登录')
    const db = await backend.restoreSession(getRememberToken(userId))
    setDb(db)
    setMeId(userId)
    const fresh = db.users.find((u) => u.id === userId) ?? {
      id: userId,
      username: account.username,
      name: account.name,
    }
    rememberAccount(fresh)
    setRemembered(listRemembered())
  }, [])

  const forgetRemembered = useCallback((userId: string) => {
    forgetAccount(userId)
    setRemembered(listRemembered())
  }, [])

  const createAccount = useCallback(async (username: string, password: string) => {
    assertDeviceCanRegister()
    const result = await backend.register(username, password)
    recordDeviceAccount(result.user.id)
    setDb(result.db)
    return result.user
  }, [])

  const enter = useCallback((userId: string) => {
    void backend.setSessionUserId(userId)
    setMeId(userId)
  }, [])

  const logout = useCallback(() => {
    setMeId(null)
    void (async () => {
      try {
        await backend.setSessionUserId(null)
        setDb(await backend.loadDB())
      } catch {
        /* 忽略退出时的网络错误 */
      }
    })()
  }, [])

  const addFriend = useCallback(
    async (code: string) => {
      if (!me) throw new Error('请先登录')
      const result = await backend.addFriend(me.id, code)
      setDb(result.db)
      return result.friend
    },
    [me],
  )

  const requestFriend = useCallback(
    async (code: string) => {
      if (!me) throw new Error('请先登录')
      const result = await backend.requestFriend(me.id, code)
      setDb(result.db)
      return { target: result.target, accepted: result.accepted }
    },
    [me],
  )

  const respondRequest = useCallback(
    async (requestId: string, accept: boolean) => {
      if (!me) return
      setDb(await backend.respondFriendRequest(me.id, requestId, accept))
    },
    [me],
  )

  const dropFriend = useCallback(
    async (friendId: string) => {
      if (!me) return
      setDb(await backend.removeFriend(me.id, friendId))
    },
    [me],
  )

  const blockUser = useCallback(
    async (targetId: string) => {
      if (!me) return
      setDb(await backend.blockUser(me.id, targetId))
    },
    [me],
  )

  const unblockUser = useCallback(
    async (targetId: string) => {
      if (!me) return
      setDb(await backend.unblockUser(me.id, targetId))
    },
    [me],
  )

  const startChat = useCallback(
    async (friendId: string) => {
      if (!me) throw new Error('请先登录')
      const result = await backend.openDirectChat(me.id, friendId)
      setDb(result.db)
      return result.chat.id
    },
    [me],
  )

  const send = useCallback(
    async (
      chatId: string,
      payload: {
        kind: MessageKind
        text?: string
        image?: string
        audio?: string
        duration?: number
        replyToId?: string
        mentions?: string[]
      },
    ) => {
      if (!me) return
      if (isBanned(me)) {
        throw new Error(`账号已被封禁，剩余 ${banRemainingText(me.bannedUntil ?? 0)}`)
      }
      if (payload.kind === 'text' && payload.text) {
        const hit = detectViolation(payload.text)
        if (hit) {
          const result = await backend.registerViolation(me.id, {
            word: hit.word,
            category: hit.category,
          })
          setDb(result.db)
          const banned = result.bannedUntil > Date.now()
          throw new Error(
            banned
              ? `再次发布违规内容，账号已被封禁 12 小时`
              : `警告：消息包含「${hit.word}」等违规内容，已被拦截。再次违规将封禁 12 小时。`,
          )
        }
      }
      const next = await backend.sendMessage({ chatId, senderId: me.id, ...payload })
      setDb(next)
    },
    [me],
  )

  const createGroup = useCallback(
    async (name: string, memberIds: string[]) => {
      if (!me) throw new Error('请先登录')
      const result = await backend.createGroup(me.id, name, memberIds)
      setDb(result.db)
      return result.chat.id
    },
    [me],
  )

  const setGroupName = useCallback(
    async (chatId: string, name: string) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.setGroupName(me.id, chatId, name))
    },
    [me],
  )

  const setGroupAvatar = useCallback(
    async (chatId: string, avatar: string) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.setGroupAvatar(me.id, chatId, avatar))
    },
    [me],
  )

  const recall = useCallback(
    async (messageId: string) => {
      if (!me) return
      try {
        setDb(await backend.recallMessage(me.id, messageId))
      } catch (err) {
        notify((err as Error).message)
      }
    },
    [me],
  )

  const saveProfile = useCallback(
    async (name: string, bio: string, avatar?: string) => {
      if (!me) return
      setDb(await backend.updateProfile(me.id, { name, bio, avatar }))
    },
    [me],
  )

  const markRead = useCallback(
    async (chatId: string) => {
      if (!me) return
      try {
        setDb(await backend.markRead(me.id, chatId))
      } catch {
        /* 已读状态失败不影响聊天 */
      }
    },
    [me],
  )

  const setChatMuted = useCallback(
    async (chatId: string, targetId: string, muted: boolean) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.setChatMuted(me.id, chatId, targetId, muted))
    },
    [me],
  )

  const setAllMuted = useCallback(
    async (chatId: string, allMuted: boolean) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.setAllMuted(me.id, chatId, allMuted))
    },
    [me],
  )

  const removeGroupMember = useCallback(
    async (chatId: string, targetId: string) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.removeGroupMember(me.id, chatId, targetId))
    },
    [me],
  )

  const setUserAdmin = useCallback(
    async (targetId: string, makeAdmin: boolean) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.setUserAdmin(me.id, targetId, makeAdmin))
    },
    [me],
  )

  const setUserBanned = useCallback(
    async (targetId: string, bannedUntil: number) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.setUserBanned(me.id, targetId, bannedUntil))
    },
    [me],
  )

  const changePassword = useCallback(
    async (oldPassword: string, newPassword: string) => {
      if (!me) throw new Error('请先登录')
      setDb(await backend.changePassword(me.id, oldPassword, newPassword))
    },
    [me],
  )

  const value: AppContextValue = {
    db,
    me,
    friends,
    loading,
    backendMode,
    login,
    createAccount,
    enter,
    logout,
    addFriend,
    requestFriend,
    respondRequest,
    dropFriend,
    blockUser,
    unblockUser,
    startChat,
    createGroup,
    setGroupName,
    setGroupAvatar,
    send,
    recall,
    saveProfile,
    markRead,
    setChatMuted,
    setAllMuted,
    removeGroupMember,
    setUserAdmin,
    setUserBanned,
    changePassword,
    remembered,
    quickLogin,
    forgetRemembered,
    banned: isBanned(me),
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}
