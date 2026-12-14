import { createClient } from '@supabase/supabase-js'
import { isForcedGroup, type Chat, type DB, type MessageKind, type User } from '../db'
import type { Backend } from './types'

const IMAGE_BUCKET = 'chat-images'
/** 违禁词累计违规的封禁时长 */
const BAN_MS = 12 * 60 * 60 * 1000

interface ProfileRow {
  id: string
  username: string
  code: string
  name: string
  bio: string
  avatar_url: string | null
  is_admin: boolean
  violation_count: number | null
  banned_until: string | null
  created_at: string
}

interface FriendshipRow {
  a: string
  b: string
}

interface ChatRow {
  id: string
  kind: 'direct' | 'group'
  member_ids: string[]
  muted_ids: string[]
  name: string | null
  owner_id: string | null
  all_muted: boolean | null
  avatar_url: string | null
  created_at: string
}

interface MessageRow {
  id: string
  chat_id: string
  sender_id: string
  kind: MessageKind
  text: string | null
  image_url: string | null
  audio_url: string | null
  duration: number | null
  reply_to_id: string | null
  mentions: string[] | null
  recalled: boolean | null
  created_at: string
}

interface ReadRow {
  user_id: string
  chat_id: string
  read_at: string
}

interface FriendRequestRow {
  id: string
  from_id: string
  to_id: string
  created_at: string
}

interface BlockRow {
  blocker_id: string
  blocked_id: string
  created_at: string
}

function toUser(row: ProfileRow): User {
  return {
    id: row.id,
    username: row.username,
    salt: '',
    passHash: '',
    code: row.code,
    name: row.name,
    bio: row.bio,
    avatar: row.avatar_url ?? undefined,
    isAdmin: row.is_admin,
    violationCount: row.violation_count ?? 0,
    bannedUntil: row.banned_until ? Date.parse(row.banned_until) : 0,
    createdAt: Date.parse(row.created_at),
  }
}

function toChat(row: ChatRow): Chat {
  return {
    id: row.id,
    kind: row.kind,
    memberIds: row.member_ids ?? [],
    mutedIds: row.muted_ids ?? [],
    name: row.name ?? undefined,
    ownerId: row.owner_id ?? undefined,
    allMuted: row.all_muted === true,
    avatar: row.avatar_url ?? undefined,
    forced: isForcedGroup(row.id),
    createdAt: Date.parse(row.created_at),
  }
}

/** 把用户名编码为安全的合成邮箱，避免中文/特殊字符无法注册 */
function authEmail(username: string): string {
  const normalized = username.trim().toLowerCase()
  const hex = Array.from(new TextEncoder().encode(normalized))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  return `u${hex}@geosocia.local`
}

function randomCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000))
}

function mapAuthError(message: string): string {
  const text = message.toLowerCase()
  if (
    text.includes('already registered') ||
    text.includes('already exists') ||
    text.includes('already been registered')
  ) {
    return '该用户名已被注册'
  }
  if (text.includes('invalid login') || text.includes('invalid credentials')) {
    return '用户名或密码错误'
  }
  if (text.includes('password')) return '密码不符合要求（至少 4 位）'
  return message
}

function validateAccount(username: string, password: string): void {
  if (username.length < 2 || username.length > 16) {
    throw new Error('用户名需为 2 - 16 个字符')
  }
  if (/\s/.test(username)) throw new Error('用户名不能包含空格')
  if (password.length < 4) throw new Error('密码至少需要 4 位')
  if (password.length > 64) throw new Error('密码最长 64 位')
}

/**
 * Supabase 后端适配器。
 *
 * 表结构与 RLS 见 `supabase/schema.sql`；图片会上传到 `chat-images` 公共桶，
 * 消息里保存公开 URL。任何写操作完成后都会重新拉取一次快照。
 */
export function createSupabaseBackend(url: string, anonKey: string): Backend {
  const client = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  })

  let sessionUserId: string | null = null

  client.auth.onAuthStateChange((_event, session) => {
    sessionUserId = session?.user.id ?? null
  })

  async function loadDB(): Promise<DB> {
    const [
      profilesRes,
      friendshipsRes,
      requestsRes,
      blocksRes,
      chatsRes,
      messagesRes,
      readsRes,
    ] = await Promise.all([
      client.from('profiles').select('*').order('created_at', { ascending: true }),
      client.from('friendships').select('*'),
      client.from('friend_requests').select('*').order('created_at', { ascending: true }),
      client.from('blocks').select('*'),
      client.from('chats').select('*'),
      client.from('messages').select('*').order('created_at', { ascending: true }).limit(2000),
      client.from('chat_reads').select('*'),
    ])

    const failure = [
      profilesRes,
      friendshipsRes,
      requestsRes,
      blocksRes,
      chatsRes,
      messagesRes,
      readsRes,
    ].find((res) => res.error)
    if (failure?.error) {
      throw new Error(`读取 Supabase 数据失败：${failure.error.message}`)
    }

    const profiles = (profilesRes.data ?? []) as unknown as ProfileRow[]
    const friendships = (friendshipsRes.data ?? []) as unknown as FriendshipRow[]
    const requests = (requestsRes.data ?? []) as unknown as FriendRequestRow[]
    const blocks = (blocksRes.data ?? []) as unknown as BlockRow[]
    const chats = (chatsRes.data ?? []) as unknown as ChatRow[]
    const messages = (messagesRes.data ?? []) as unknown as MessageRow[]
    const reads = (readsRes.data ?? []) as unknown as ReadRow[]

    const readsMap: DB['reads'] = {}
    if (sessionUserId) {
      const own: Record<string, number> = {}
      for (const row of reads) {
        own[row.chat_id] = Date.parse(row.read_at)
      }
      readsMap[sessionUserId] = own
    }

    return {
      version: 1,
      users: profiles.map(toUser),
      friendships: friendships.map((row) => ({ a: row.a, b: row.b })),
      requests: requests.map((row) => ({
        id: row.id,
        fromId: row.from_id,
        toId: row.to_id,
        createdAt: Date.parse(row.created_at),
      })),
      blocks: blocks.map((row) => ({
        blockerId: row.blocker_id,
        blockedId: row.blocked_id,
        createdAt: Date.parse(row.created_at),
      })),
      chats: chats.map(toChat),
      messages: messages.map((row) => ({
        id: row.id,
        chatId: row.chat_id,
        senderId: row.sender_id,
        kind: row.kind,
        text: row.text ?? undefined,
        image: row.image_url ?? undefined,
        audio: row.audio_url ?? undefined,
        duration: row.duration ?? undefined,
        replyToId: row.reply_to_id ?? undefined,
        mentions: row.mentions ?? undefined,
        recalled: row.recalled === true,
        createdAt: Date.parse(row.created_at),
      })),
      reads: readsMap,
    }
  }

  async function uploadImage(dataUrl: string): Promise<string> {
    const blob = await (await fetch(dataUrl)).blob()
    const ext = blob.type === 'image/png' ? 'png' : 'jpg'
    const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const { error } = await client.storage.from(IMAGE_BUCKET).upload(path, blob, {
      contentType: blob.type || 'image/jpeg',
      upsert: false,
    })
    if (error) throw new Error(`图片上传失败：${error.message}`)
    return client.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl
  }

  async function uploadAudio(dataUrl: string): Promise<string> {
    const blob = await (await fetch(dataUrl)).blob()
    const type = blob.type || 'audio/webm'
    const ext = type.includes('mp4')
      ? 'm4a'
      : type.includes('mpeg')
        ? 'mp3'
        : type.includes('ogg')
          ? 'ogg'
          : 'webm'
    const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const { error } = await client.storage.from(IMAGE_BUCKET).upload(path, blob, {
      contentType: type,
      upsert: false,
    })
    if (error) throw new Error(`语音上传失败：${error.message}`)
    return client.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl
  }

  async function findFriendship(a: string, b: string): Promise<boolean> {
    const [x, y] = [a, b].sort()
    const { data, error } = await client
      .from('friendships')
      .select('a')
      .eq('a', x)
      .eq('b', y)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return Boolean(data)
  }

  const backend: Backend = {
    mode: 'supabase',

    async bootstrap() {
      const { data } = await client.auth.getSession()
      sessionUserId = data.session?.user.id ?? null
    },

    getSessionUserId() {
      return sessionUserId
    },

    async setSessionUserId(id) {
      if (id) {
        sessionUserId = id
        return
      }
      sessionUserId = null
      await client.auth.signOut()
    },

    loadDB,

    async register(usernameInput, password) {
      const username = usernameInput.trim()
      validateAccount(username, password)
      if (username.toLowerCase() === 'admin' && password !== 'nan-admin') {
        throw new Error('管理员账号密码必须为 nan-admin')
      }

      const email = authEmail(username)
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { data: { username } },
      })
      if (error) throw new Error(mapAuthError(error.message))

      const authUser = data.user
      if (!authUser) throw new Error('注册失败，请稍后重试')
      if (authUser.identities && authUser.identities.length === 0) {
        throw new Error('该用户名已被注册')
      }
      if (!data.session) {
        throw new Error('注册成功但未登录：请在 Supabase 后台关闭邮箱验证（Confirm email）后重试')
      }

      let inserted = false
      let lastError: string | null = null
      for (let attempt = 0; attempt < 12 && !inserted; attempt++) {
        const { error: profileError } = await client.from('profiles').insert({
          id: authUser.id,
          username,
          code: randomCode(),
          name: username,
          bio: '',
          is_admin: false,
        })
        if (!profileError) {
          inserted = true
          break
        }
        lastError = profileError.message
        if (profileError.code === '23505' && /username/i.test(profileError.message)) {
          await client.auth.signOut()
          throw new Error('该用户名已被注册')
        }
      }
      if (!inserted) {
        await client.auth.signOut()
        throw new Error(lastError ? `注册资料写入失败：${lastError}` : '用户码生成失败，请重试')
      }

      sessionUserId = authUser.id
      const db = await loadDB()
      const user = db.users.find((u) => u.id === authUser.id)
      if (!user) throw new Error('注册资料写入失败，请稍后重试')
      return { db, user }
    },

    async login(usernameInput, password) {
      const username = usernameInput.trim()
      const { data, error } = await client.auth.signInWithPassword({
        email: authEmail(username),
        password,
      })
      if (error || !data.user) throw new Error('用户名或密码错误')

      sessionUserId = data.user.id
      const db = await loadDB()
      const user = db.users.find((u) => u.id === data.user.id)
      if (!user) {
        await client.auth.signOut()
        throw new Error('账号资料缺失，请重新注册')
      }
      return { db, user }
    },

    async addFriend(userId, codeInput) {
      const code = codeInput.trim()
      if (!/^\d{6}$/.test(code)) throw new Error('请输入 6 位数字用户码')

      const { data: row, error } = await client
        .from('profiles')
        .select('*')
        .eq('code', code)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!row) throw new Error('未找到该用户，请检查用户码')

      const friendRow = row as unknown as ProfileRow
      if (friendRow.id === userId) throw new Error('不能添加自己为好友')
      if (await findFriendship(userId, friendRow.id)) throw new Error('你们已经是好友了')

      const [a, b] = [userId, friendRow.id].sort()
      const { error: insertError } = await client.from('friendships').insert({ a, b })
      if (insertError) throw new Error(insertError.message)

      return { db: await loadDB(), friend: toUser(friendRow) }
    },

    async requestFriend(userId, codeInput) {
      const code = codeInput.trim()
      const { error } = await client.rpc('send_friend_request', { target_code: code })
      if (error) throw new Error(error.message)

      const db = await loadDB()
      const target = db.users.find((u) => u.code === code)
      if (!target) throw new Error('未找到该用户，请检查用户码')
      const accepted = db.friendships.some(
        (f) =>
          (f.a === userId && f.b === target.id) || (f.b === userId && f.a === target.id),
      )
      return { db, target, accepted }
    },

    async respondFriendRequest(_userId, requestId, accept) {
      const { error } = await client.rpc('respond_friend_request', {
        request_id: requestId,
        p_accept: accept,
      })
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async removeFriend(userId, friendId) {
      const [a, b] = [userId, friendId].sort()
      const { error } = await client.from('friendships').delete().eq('a', a).eq('b', b)
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async blockUser(_userId, targetId) {
      const { error } = await client.rpc('block_user', { target_id: targetId })
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async unblockUser(_userId, targetId) {
      const { error } = await client.rpc('unblock_user', { target_id: targetId })
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async openDirectChat(userId, friendId) {
      const { data: blockRows, error: blockError } = await client
        .from('blocks')
        .select('blocker_id, blocked_id')
        .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`)
      if (blockError) throw new Error(blockError.message)
      const blocked = (blockRows ?? []).some(
        (row: { blocker_id: string; blocked_id: string }) =>
          (row.blocker_id === userId && row.blocked_id === friendId) ||
          (row.blocker_id === friendId && row.blocked_id === userId),
      )
      if (blocked) throw new Error('你们之间存在拉黑关系，无法发起对话')

      const id = `dm:${[userId, friendId].sort().join(':')}`
      const { data: existing, error: readError } = await client
        .from('chats')
        .select('*')
        .eq('id', id)
        .maybeSingle()
      if (readError) throw new Error(readError.message)
      if (existing) return { db: await loadDB(), chat: toChat(existing as unknown as ChatRow) }

      if (!(await findFriendship(userId, friendId))) throw new Error('请先添加对方为好友')

      const [a, b] = [userId, friendId].sort()
      const { error: insertError } = await client.from('chats').upsert(
        { id, kind: 'direct', member_ids: [a, b] },
        { onConflict: 'id', ignoreDuplicates: true },
      )
      if (insertError) throw new Error(insertError.message)

      const { data: created, error: getError } = await client
        .from('chats')
        .select('*')
        .eq('id', id)
        .single()
      if (getError || !created) throw new Error(getError?.message ?? '创建会话失败')

      return { db: await loadDB(), chat: toChat(created as unknown as ChatRow) }
    },

    async createGroup(ownerId, name, memberIds) {
      const trimmed = name.trim()
      if (trimmed.length < 1) throw new Error('请填写群名称')
      if (trimmed.length > 20) throw new Error('群名称最多 20 个字符')
      const unique = Array.from(new Set([ownerId, ...memberIds]))
      if (unique.length < 2) throw new Error('至少选择一位好友')

      const id = `grp:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
      const { error } = await client.from('chats').insert({
        id,
        kind: 'group',
        name: trimmed,
        owner_id: ownerId,
        member_ids: unique,
        muted_ids: [],
        all_muted: false,
      })
      if (error) throw new Error(error.message)

      return { db: await loadDB(), chat: { id, kind: 'group', memberIds: unique, mutedIds: [], name: trimmed, ownerId, allMuted: false, createdAt: Date.now() } }
    },

    async setGroupName(actorId, chatId, nameInput) {
      const name = nameInput.trim()
      if (name.length < 1) throw new Error('群昵称不能为空')
      if (name.length > 20) throw new Error('群昵称最多 20 个字符')
      const [{ data: actor }, { data: chatRow, error: chatError }] = await Promise.all([
        client.from('profiles').select('is_admin').eq('id', actorId).single(),
        client.from('chats').select('kind, owner_id').eq('id', chatId).single(),
      ])
      const chat = chatRow as unknown as { kind: string; owner_id: string | null } | null
      if (chatError || !chat || chat.kind !== 'group') throw new Error('会话不存在')
      if (!actor?.is_admin && chat.owner_id !== actorId) {
        throw new Error('只有管理员或群主可以修改群昵称')
      }
      const { error } = await client.from('chats').update({ name }).eq('id', chatId)
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async setGroupAvatar(actorId, chatId, avatar) {
      const [{ data: actor }, { data: chatRow, error: chatError }] = await Promise.all([
        client.from('profiles').select('is_admin').eq('id', actorId).single(),
        client.from('chats').select('kind, owner_id').eq('id', chatId).single(),
      ])
      const chat = chatRow as unknown as { kind: string; owner_id: string | null } | null
      if (chatError || !chat || chat.kind !== 'group') throw new Error('会话不存在')
      if (!actor?.is_admin && chat.owner_id !== actorId) {
        throw new Error('只有管理员或群主可以修改群头像')
      }
      const avatarUrl = await uploadImage(avatar)
      const { error } = await client.from('chats').update({ avatar_url: avatarUrl }).eq('id', chatId)
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async sendMessage(payload) {
      let imageUrl: string | null = null
      let audioUrl: string | null = null
      if (payload.kind === 'image' && payload.image) {
        imageUrl = await uploadImage(payload.image)
      }
      if (payload.kind === 'voice' && payload.audio) {
        audioUrl = await uploadAudio(payload.audio)
      }

      const { data: inserted, error } = await client
        .from('messages')
        .insert({
          chat_id: payload.chatId,
          sender_id: payload.senderId,
          kind: payload.kind,
          text: payload.kind === 'text' ? payload.text ?? '' : null,
          image_url: imageUrl,
          audio_url: audioUrl,
          duration: payload.kind === 'voice' ? payload.duration ?? null : null,
          reply_to_id: payload.replyToId ?? null,
          mentions: payload.mentions ?? [],
          recalled: false,
        })
        .select('created_at')
        .single()
      if (error) throw new Error(error.message)

      const createdAt =
        (inserted as unknown as { created_at?: string } | null)?.created_at ??
        new Date().toISOString()
      await client
        .from('chat_reads')
        .upsert(
          { user_id: payload.senderId, chat_id: payload.chatId, read_at: createdAt },
          { onConflict: 'user_id,chat_id' },
        )

      return loadDB()
    },

    async recallMessage(actorId, messageId) {
      // 优先走服务端 RPC：时间窗口由数据库 now() 判定，避免手机时钟偏差；
      // 同时绕开 messages 表的列级 UPDATE 授权与 RLS 细节。
      const { error: rpcError } = await client.rpc('recall_message', { p_message_id: messageId })
      if (!rpcError) return loadDB()

      const missingFn =
        rpcError.code === 'PGRST202' ||
        /could not find the function|does not exist|schema cache/i.test(rpcError.message)
      if (!missingFn) throw new Error(rpcError.message)

      // 兼容尚未执行 v1.3.0 迁移的旧项目：退回直接 update，并校验实际影响行数，
      // 否则被 RLS 拦下时会「静默失败」——点了撤回但什么都没发生。
      const { data: row, error: readError } = await client
        .from('messages')
        .select('sender_id, created_at, recalled')
        .eq('id', messageId)
        .maybeSingle()
      if (readError) throw new Error(readError.message)
      if (!row) throw new Error('消息不存在')
      const msg = row as unknown as { sender_id: string; created_at: string; recalled: boolean }
      if (msg.sender_id !== actorId) throw new Error('只能撤回自己的消息')
      if (msg.recalled) return loadDB()
      if (Date.now() - Date.parse(msg.created_at) > 3 * 60 * 1000) {
        throw new Error('超过 3 分钟，无法撤回')
      }
      const { data: updated, error } = await client
        .from('messages')
        .update({ recalled: true, text: null, image_url: null, audio_url: null, duration: null })
        .eq('id', messageId)
        .select('id')
      if (error) throw new Error(error.message)
      if (!updated || updated.length === 0) {
        throw new Error('撤回失败：数据库未执行 v1.3.0 迁移，或当前账号无权更新该消息')
      }
      return loadDB()
    },

    async updateProfile(userId, patch) {
      const update: Record<string, string> = {}
      if (patch.name !== undefined) {
        const name = patch.name.trim()
        if (name.length < 1) throw new Error('名称不能为空')
        if (name.length > 20) throw new Error('名称最多 20 个字符')
        update.name = name
      }
      if (patch.bio !== undefined) {
        const bio = patch.bio.trim()
        if (bio.length > 60) throw new Error('简介最多 60 个字符')
        update.bio = bio
      }
      if (patch.avatar !== undefined) {
        update.avatar_url = patch.avatar ? await uploadImage(patch.avatar) : ''
      }
      if (Object.keys(update).length === 0) return loadDB()

      const { error } = await client.from('profiles').update(update).eq('id', userId)
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async markRead(userId, chatId) {
      const { error } = await client
        .from('chat_reads')
        .upsert(
          { user_id: userId, chat_id: chatId, read_at: new Date().toISOString() },
          { onConflict: 'user_id,chat_id' },
        )
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async setChatMuted(actorId, chatId, targetId, muted) {
      const { data: actor } = await client
        .from('profiles')
        .select('is_admin')
        .eq('id', actorId)
        .single()

      const { data: chatRow, error: chatError } = await client
        .from('chats')
        .select('kind, muted_ids, owner_id')
        .eq('id', chatId)
        .single()
      if (chatError || !chatRow) throw new Error('会话不存在')
      const chat = chatRow as unknown as {
        kind: string
        muted_ids: string[] | null
        owner_id: string | null
      }
      if (chat.kind !== 'group') throw new Error('该会话不支持禁言')
      if (!actor?.is_admin && chat.owner_id !== actorId) {
        throw new Error('只有群管理员可以操作禁言')
      }

      const { data: target, error: targetError } = await client
        .from('profiles')
        .select('is_admin')
        .eq('id', targetId)
        .single()
      if (targetError || !target) throw new Error('用户不存在')
      if (target.is_admin) throw new Error('不能禁言管理员')
      if (chat.owner_id === targetId) throw new Error('不能禁言群主')

      const mutedIds = new Set<string>(chat.muted_ids ?? [])
      if (muted) mutedIds.add(targetId)
      else mutedIds.delete(targetId)

      const { error } = await client
        .from('chats')
        .update({ muted_ids: Array.from(mutedIds) })
        .eq('id', chatId)
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async setAllMuted(_actorId, chatId, allMuted) {
      const { error } = await client
        .from('chats')
        .update({ all_muted: allMuted })
        .eq('id', chatId)
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async removeGroupMember(_actorId, chatId, targetId) {
      const { data: chatRow, error: chatError } = await client
        .from('chats')
        .select('kind, member_ids, muted_ids')
        .eq('id', chatId)
        .single()
      if (chatError || !chatRow) throw new Error('会话不存在')
      const chat = chatRow as unknown as {
        kind: string
        member_ids: string[] | null
        muted_ids: string[] | null
      }
      if (chat.kind !== 'group') throw new Error('该会话不支持群管理')
      const memberIds = (chat.member_ids ?? []).filter((id) => id !== targetId)
      const mutedIds = (chat.muted_ids ?? []).filter((id) => id !== targetId)
      const { error } = await client
        .from('chats')
        .update({ member_ids: memberIds, muted_ids: mutedIds })
        .eq('id', chatId)
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async setUserAdmin(_actorId, targetId, makeAdmin) {
      const { error } = await client.rpc('set_user_admin', {
        target_id: targetId,
        make_admin: makeAdmin,
      })
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async setUserBanned(actorId, targetId, bannedUntil) {
      const { error } = await client.rpc('admin_ban_user', {
        actor_id: actorId,
        target_id: targetId,
        until_ms: bannedUntil,
      })
      if (error) {
        const missing = error.code === 'PGRST202' || /could not find the function|schema cache/i.test(error.message)
        if (!missing) throw new Error(error.message)
        // 迁移未执行时退回直连更新（依赖 RLS 中的管理员策略）
        const { error: updateError } = await client
          .from('profiles')
          .update({ banned_until: bannedUntil > 0 ? new Date(bannedUntil).toISOString() : null })
          .eq('id', targetId)
        if (updateError) throw new Error(updateError.message)
      }
      return loadDB()
    },

    async registerViolation(userId, detail) {
      const { data, error } = await client.rpc('register_violation', {
        p_word: detail.word,
        p_category: detail.category,
      })
      if (!error) {
        const row = (Array.isArray(data) ? data[0] : data) as
          | { violation_count?: number; banned_until?: string | null }
          | null
        const db = await loadDB()
        return {
          db,
          count: row?.violation_count ?? db.users.find((u) => u.id === userId)?.violationCount ?? 1,
          bannedUntil: row?.banned_until ? Date.parse(row.banned_until) : 0,
        }
      }

      const missing = error.code === 'PGRST202' || /could not find the function|schema cache/i.test(error.message)
      if (!missing) throw new Error(error.message)

      // 兜底：客户端累加，服务端仍以 profiles 字段为准
      const target = await client
        .from('profiles')
        .select('violation_count, banned_until')
        .eq('id', userId)
        .single()
      if (target.error || !target.data) throw new Error('违规记录失败，请稍后重试')
      const row = target.data as { violation_count: number | null; banned_until: string | null }
      const count = (row.violation_count ?? 0) + 1
      const bannedUntil = count >= 2 ? Date.now() + BAN_MS : 0
      const { error: writeError } = await client
        .from('profiles')
        .update({
          violation_count: count,
          banned_until: bannedUntil > 0 ? new Date(bannedUntil).toISOString() : null,
        })
        .eq('id', userId)
      if (writeError) throw new Error(writeError.message)
      return { db: await loadDB(), count, bannedUntil }
    },

    async changePassword(userId, oldPassword, newPassword) {
      if (newPassword.length < 4) throw new Error('新密码至少需要 4 位')
      if (newPassword.length > 64) throw new Error('新密码最长 64 位')
      if (newPassword === oldPassword) throw new Error('新密码不能与旧密码相同')

      const { data: profile, error: profileError } = await client
        .from('profiles')
        .select('username')
        .eq('id', userId)
        .single()
      if (profileError || !profile) throw new Error('账号资料缺失')

      // 先用旧密码重新登录，验证身份
      const email = authEmail((profile as { username: string }).username)
      const { error: verifyError } = await client.auth.signInWithPassword({
        email,
        password: oldPassword,
      })
      if (verifyError) throw new Error('旧密码不正确')

      const { error } = await client.auth.updateUser({ password: newPassword })
      if (error) throw new Error(error.message)
      return loadDB()
    },

    async getRefreshToken() {
      const { data } = await client.auth.getSession()
      return data.session?.refresh_token ?? null
    },

    async restoreSession(refreshToken) {
      const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken })
      if (error || !data.session) throw new Error('登录状态已过期，请重新输入密码')
      sessionUserId = data.session.user.id
      return loadDB()
    },

    subscribe(onChange) {
      const channel = client
        .channel('geosocia-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () =>
          onChange(),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () =>
          onChange(),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friend_requests' }, () =>
          onChange(),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'blocks' }, () =>
          onChange(),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chats' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () =>
          onChange(),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reads' }, () =>
          onChange(),
        )
        .subscribe()

      return () => {
        void client.removeChannel(channel)
      }
    },
  }

  return backend
}
