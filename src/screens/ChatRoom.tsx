import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useApp } from '../state'
import {
  OFFICIAL_CHAT_ID,
  RECALL_WINDOW_MS,
  canManageGroup,
  canRecall,
  canSpeakInGroup,
  getChat,
  getChatMessages,
  getChatTitle,
  getDirectPartner,
  hasBlocked,
  isForcedGroup,
  type Message,
  type User,
} from '../db'
import { Avatar, GroupAvatar, Sheet } from '../components/ui'
import {
  IconBack,
  IconChat,
  IconClose,
  IconImage,
  IconMic,
  IconPlay,
  IconSend,
  IconStop,
  IconUsers,
} from '../icons'
import {
  cx,
  formatChatDivider,
  formatVoiceDuration,
  compressImage,
  blobToDataUrl,
} from '../utils'
import { notify } from '../toast'

const DIVIDER_GAP = 5 * 60 * 1000
const MAX_RECORD_SECONDS = 60

export function ChatRoom({ chatId, onBack }: { chatId: string; onBack: () => void }) {
  const {
    db,
    me,
    send,
    recall,
    markRead,
    setChatMuted,
    setAllMuted,
    removeGroupMember,
    setUserAdmin,
    setGroupName,
    setGroupAvatar,
  } = useApp()
  const [draft, setDraft] = useState('')
  const [viewer, setViewer] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)
  const [mutingId, setMutingId] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<Message | null>(null)
  const [nowTick, setNowTick] = useState(() => Date.now())
  /** 正在发送文本，防止延迟期间重复点击导致多发 */
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [replyTarget, setReplyTarget] = useState<Message | null>(null)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionIds, setMentionIds] = useState<string[]>([])

  useEffect(() => {
    if (!actionMsg) return
    setNowTick(Date.now())
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [actionMsg])
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [groupName, setGroupNameDraft] = useState('')
  const [avatarBusy, setAvatarBusy] = useState(false)
  const groupAvatarRef = useRef<HTMLInputElement>(null)

  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const secondsRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const cancelRef = useRef(false)

  const chat = getChat(db, chatId)
  const messages = chat ? getChatMessages(db, chatId) : []
  const title = chat && me ? getChatTitle(db, chat, me.id) : ''
  const isGroup = chat?.kind === 'group'
  const isOfficial = chatId === OFFICIAL_CHAT_ID
  const isForced = isForcedGroup(chatId)
  const partnerId = chat && me ? getDirectPartner(chat, me.id) : null
  const partner = partnerId ? db.users.find((u) => u.id === partnerId) : undefined
  const mutedByAdmin = !!(chat && me && chat.kind === 'group' && chat.mutedIds.includes(me.id))
  const allMuted = chat?.allMuted === true
  const speakingAllowed = !allMuted || (chat && me ? canSpeakInGroup(db, chat, me.id) : false)
  const muted = mutedByAdmin || !speakingAllowed
  const canManage = !!(chat && me && canManageGroup(db, chat, me.id))
  const blockedByMe = !!(chat?.kind === 'direct' && me && partnerId && hasBlocked(db, me.id, partnerId))
  const blockedMe = !!(chat?.kind === 'direct' && me && partnerId && hasBlocked(db, partnerId, me.id))
  const blocked = blockedByMe || blockedMe

  const groupMembers: User[] = (() => {
    if (!chat || chat.kind !== 'group') return []
    const ids = isOfficial || isForced ? db.users.map((u) => u.id) : chat.memberIds
    return ids
      .map((id) => db.users.find((u) => u.id === id))
      .filter((u): u is User => Boolean(u))
      .sort(
        (a, b) =>
          Number(b.isAdmin) - Number(a.isAdmin) ||
          a.name.localeCompare(b.name, 'zh-Hans-CN'),
      )
  })()

  useEffect(() => {
    void markRead(chatId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId])

  useEffect(() => {
    setGroupNameDraft(chat?.name ?? '')
  }, [chat?.name, chatId])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const frame = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [messages.length])

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      const rec = recorderRef.current
      if (rec && rec.state !== 'inactive') {
        cancelRef.current = true
        rec.stop()
      }
    }
  }, [])

  if (!chat || !me) {
    return (
      <section className="screen">
        <header className="chat-head">
          <button type="button" className="back-btn" onClick={onBack} aria-label="返回">
            <IconBack size={19} />
          </button>
          <div className="chat-head-main">
            <div className="chat-title">对话不存在</div>
          </div>
          <div className="chat-head-spacer" />
        </header>
      </section>
    )
  }

  async function submitText(e: FormEvent) {
    e.preventDefault()
    if (sendingRef.current || muted || blocked) return
    const text = draft.trim()
    if (!text) return
    sendingRef.current = true
    setSending(true)
    const activeMentions = mentionIds.filter((id) => {
      if (id === 'all') return text.includes('@全体成员')
      const target = db.users.find((u) => u.id === id)
      return target ? text.includes(`@${target.name}`) : false
    })
    try {
      await send(chatId, {
        kind: 'text',
        text,
        replyToId: replyTarget?.id,
        mentions: activeMentions.length > 0 ? activeMentions : undefined,
      })
      setDraft('')
      setReplyTarget(null)
      setMentionIds([])
    } catch (err) {
      // 违规内容被拦截时保留草稿，方便用户自行修改
      notify((err as Error).message)
    } finally {
      sendingRef.current = false
      setSending(false)
    }
    inputRef.current?.focus()
  }

  async function onPickImage(file: File | undefined) {
    if (!file || busy || sendingRef.current || muted || blocked) return
    setBusy(true)
    try {
      const image = await compressImage(file)
      await send(chatId, { kind: 'image', image, replyToId: replyTarget?.id })
      setReplyTarget(null)
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function startRecording() {
    if (busy || muted || blocked || recording) return
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      notify('当前环境不支持录音')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : ''
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      chunksRef.current = []
      cancelRef.current = false
      secondsRef.current = 0
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop())
        if (timerRef.current) {
          window.clearInterval(timerRef.current)
          timerRef.current = null
        }
        const duration = secondsRef.current
        const cancelled = cancelRef.current
        cancelRef.current = false
        recorderRef.current = null
        setRecording(false)
        if (cancelled) return
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        if (duration < 1 || blob.size === 0) {
          notify('录音太短，已取消')
          return
        }
        setBusy(true)
        try {
          const audio = await blobToDataUrl(blob)
          await send(chatId, { kind: 'voice', audio, duration, replyToId: replyTarget?.id })
          setReplyTarget(null)
        } catch (err) {
          notify((err as Error).message)
        } finally {
          setBusy(false)
        }
      }
      recorder.start()
      recorderRef.current = recorder
      setRecording(true)
      setRecordSeconds(0)
      timerRef.current = window.setInterval(() => {
        secondsRef.current += 1
        setRecordSeconds(secondsRef.current)
        if (secondsRef.current >= MAX_RECORD_SECONDS) {
          const active = recorderRef.current
          if (active && active.state !== 'inactive') active.stop()
        }
      }, 1000)
    } catch {
      notify('无法访问麦克风，请允许录音权限')
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
  }

  function cancelRecording() {
    const recorder = recorderRef.current
    cancelRef.current = true
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    else setRecording(false)
  }

  async function toggleMute(target: User, next: boolean) {
    if (mutingId) return
    setMutingId(target.id)
    try {
      await setChatMuted(chatId, target.id, next)
      notify(next ? `已禁言 ${target.name}` : `已解除 ${target.name} 的禁言`)
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setMutingId(null)
    }
  }

  async function toggleAllMuted(next: boolean) {
    try {
      await setAllMuted(chatId, next)
      notify(next ? '已开启全体禁言' : '已关闭全体禁言')
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function toggleAdmin(target: User, next: boolean) {
    try {
      await setUserAdmin(target.id, next)
      notify(next ? `已将 ${target.name} 设为管理员` : `已取消 ${target.name} 的管理员`)
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function kickMember(target: User) {
    try {
      await removeGroupMember(chatId, target.id)
      notify(`已将 ${target.name} 移出群聊`)
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function saveGroupName() {
    try {
      await setGroupName(chatId, groupName)
      notify('群昵称已更新')
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function pickGroupAvatar(file: File | undefined) {
    if (!file || avatarBusy) return
    setAvatarBusy(true)
    try {
      const avatar = await compressImage(file)
      await setGroupAvatar(chatId, avatar)
      notify('群头像已更新')
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setAvatarBusy(false)
      if (groupAvatarRef.current) groupAvatarRef.current.value = ''
    }
  }

  function onDraftChange(value: string) {
    const prev = draft
    setDraft(value)
    if (isGroup && value.length > prev.length && value.endsWith('@')) setMentionOpen(true)
  }

  function pickMention(target: User | 'all') {
    const label = target === 'all' ? '全体成员' : target.name
    setDraft((prev) => `${prev.replace(/@$/, '')}@${label} `)
    setMentionIds((prev) =>
      Array.from(new Set([...prev, target === 'all' ? 'all' : target.id])),
    )
    setMentionOpen(false)
    inputRef.current?.focus()
  }

  const subtitle = isOfficial || isForced
    ? `${db.users.length} 位成员 · 全员群`
    : isGroup
      ? `${chat.memberIds.length} 位成员`
      : `用户码 ${partner?.code ?? '——'}`

  return (
    <section className="chatroom">
      <header className="chat-head">
        <button type="button" className="back-btn" onClick={onBack} aria-label="返回">
          <IconBack size={19} />
        </button>
        <div className="chat-head-main">
          <div className="chat-title">
            {isGroup && <GroupAvatar size={20} src={chat.avatar} />}
            <span>{title}</span>
            {isOfficial && <span className="tag-official">官方</span>}
            {isForced && <span className="tag-official">全员</span>}
            {isGroup && allMuted && <span className="tag-muted">全员禁言</span>}
          </div>
          <div className="chat-sub">{subtitle}</div>
        </div>
        {isGroup && canManage ? (
          <button
            type="button"
            className="round-btn"
            onClick={() => setMembersOpen(true)}
            aria-label="群管理"
          >
            <IconUsers size={18} />
          </button>
        ) : (
          <div className="chat-head-spacer" />
        )}
      </header>

      <div className="messages" ref={listRef}>
        {messages.length === 0 && (
          <div className="chat-empty">
            <div className="empty-icon">
              <IconChat size={24} />
            </div>
            <p className="empty-title">还没有消息</p>
            <p className="empty-desc">
              和 {title} 打个招呼吧。
              <br />
              支持文字、图片与语音。
            </p>
          </div>
        )}

        {messages.map((msg, index) => {
          const prev = messages[index - 1]
          const showDivider = !prev || msg.createdAt - prev.createdAt > DIVIDER_GAP
          return (
            <div key={msg.id}>
              {showDivider && (
                <div className="day-divider">{formatChatDivider(msg.createdAt)}</div>
              )}
              <MessageItem
                message={msg}
                quoted={
                  msg.replyToId
                    ? messages.find((m) => m.id === msg.replyToId)
                    : undefined
                }
                isGroup={!!isGroup}
                mine={msg.senderId === me.id}
                muted={chat.kind === 'group' && chat.mutedIds.includes(msg.senderId)}
                onOpenImage={setViewer}
                onLongPress={() => setActionMsg(msg)}
              />
            </div>
          )
        })}
      </div>

      {muted && (
        <div className="mute-banner">
          {mutedByAdmin
            ? '你已被管理员禁言，暂时无法在群内发言。'
            : '群已开启全体禁言，暂时只有管理员可以发言。'}
        </div>
      )}
      {blocked && (
        <div className="mute-banner">
          {blockedByMe ? '你已将对方拉黑，无法发送消息。' : '对方已将你拉黑，无法发送消息。'}
        </div>
      )}

      {replyTarget && !recording && (
        <div className="reply-bar">
          <div className="reply-bar-main">
            <b>引用 {db.users.find((u) => u.id === replyTarget.senderId)?.name ?? '消息'}</b>
            <span>
              {replyTarget.kind === 'image'
                ? '[图片]'
                : replyTarget.kind === 'voice'
                  ? '[语音]'
                  : replyTarget.text ?? ''}
            </span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setReplyTarget(null)}
            aria-label="取消引用"
          >
            <IconClose size={16} />
          </button>
        </div>
      )}

      {recording ? (
        <div className="recorder">
          <span className="rec-dot" aria-hidden="true" />
          <span className="rec-time">{formatVoiceDuration(recordSeconds)}</span>
          <span className="rec-hint">正在录音…</span>
          <button type="button" className="btn ghost btn-sm" onClick={cancelRecording}>
            取消
          </button>
          <button type="button" className="btn btn-sm" onClick={stopRecording}>
            发送
          </button>
        </div>
      ) : (
        <form className="composer" onSubmit={submitText}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => fileRef.current?.click()}
            disabled={busy || sending || muted || blocked}
            aria-label="发送图片"
          >
            <IconImage size={21} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void startRecording()}
            disabled={busy || sending || muted || blocked}
            aria-label="发送语音"
          >
            <IconMic size={21} />
          </button>
          <input
            ref={inputRef}
            className="composer-input"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            disabled={muted || blocked}
            placeholder={
              blocked
                ? blockedByMe
                  ? '你已将对方拉黑'
                  : '对方已将你拉黑'
                : muted
                  ? mutedByAdmin
                    ? '你已被禁言，暂时无法发言'
                    : '全员禁言中'
                  : busy || sending
                    ? '正在处理…'
                    : isOfficial
                      ? '发送到官方交流群'
                      : isGroup
                        ? `发送到 ${title}`
                        : '发消息…'
            }
            maxLength={2000}
            aria-label="消息内容"
          />
          <button
            type="submit"
            className="send-btn"
            disabled={muted || blocked || sending || !draft.trim()}
            aria-label="发送消息"
          >
            <IconSend size={18} />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => onPickImage(e.target.files?.[0])}
          />
        </form>
      )}

      <Sheet open={membersOpen} title="群管理" onClose={() => setMembersOpen(false)}>
        {canManage && (
          <div className="group-edit">
            <p className="sheet-tip">群昵称与群头像（管理员 / 群主可修改）</p>
            <div className="group-name-row">
              <input
                className="sheet-input"
                value={groupName}
                onChange={(e) => setGroupNameDraft(e.target.value)}
                placeholder="群昵称"
                maxLength={20}
                aria-label="群昵称"
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={!groupName.trim() || groupName.trim() === (chat.name ?? '')}
                onClick={() => void saveGroupName()}
              >
                保存
              </button>
            </div>
            <div className="group-avatar-row">
              <GroupAvatar size={44} src={chat.avatar} />
              <button
                type="button"
                className="btn btn-sm ghost"
                disabled={avatarBusy}
                onClick={() => groupAvatarRef.current?.click()}
              >
                {avatarBusy ? '上传中…' : '更换群头像'}
              </button>
              <input
                ref={groupAvatarRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => void pickGroupAvatar(e.target.files?.[0])}
              />
            </div>
          </div>
        )}
        <label className="switch-row">
          <span>
            <b>全体禁言</b>
            <em>{allMuted ? '已开启，仅管理员可发言' : '关闭时成员正常发言'}</em>
          </span>
          <input
            type="checkbox"
            checked={allMuted}
            onChange={(e) => void toggleAllMuted(e.target.checked)}
          />
        </label>
        <p className="sheet-tip">成员管理</p>
        <div className="member-list">
          {groupMembers.map((member) => {
            const memberMuted = chat.mutedIds.includes(member.id)
            const isSelf = member.id === me.id
            const isOwner = chat.ownerId === member.id
            const locked = member.isAdmin || isSelf || isOwner
            return (
              <div key={member.id} className="member-row">
                <Avatar name={member.name} size={40} />
                <div className="member-info">
                  <div className="member-name">
                    <span>{member.name}</span>
                    {member.isAdmin && <span className="tag-admin">管理员</span>}
                    {isOwner && !isOfficial && <span className="tag-admin">群主</span>}
                    {isSelf && <span className="tag-admin">我</span>}
                    {memberMuted && <span className="tag-muted">已禁言</span>}
                  </div>
                  <div className="member-sub">用户码 {member.code}</div>
                </div>
                <div className="member-actions">
                  <button
                    type="button"
                    className={cx('btn', 'btn-sm', memberMuted ? 'danger-solid' : 'ghost')}
                    disabled={locked || mutingId === member.id}
                    onClick={() => void toggleMute(member, !memberMuted)}
                  >
                    {locked ? '—' : memberMuted ? '解除' : '禁言'}
                  </button>
                  {isOfficial && me.isAdmin && !isSelf && (
                    <button
                      type="button"
                      className="btn btn-sm ghost"
                      onClick={() => void toggleAdmin(member, !member.isAdmin)}
                    >
                      {member.isAdmin ? '取消管理' : '设管理员'}
                    </button>
                  )}
                  {!isOfficial && !isForced && canManage && !isSelf && !isOwner && (
                    <button
                      type="button"
                      className="btn btn-sm ghost"
                      onClick={() => void kickMember(member)}
                    >
                      移出
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        <p className="sheet-tip">
          {isOfficial
            ? '被禁言的成员暂时无法在官方交流群发言；管理员可设为/取消管理员。'
            : isForced
              ? '该群为全员群，所有用户自动加入且无法退出；被禁言的成员暂时无法发言。'
              : '被禁言的成员暂时无法在本群发言。'}
        </p>
      </Sheet>

      <Sheet
        open={Boolean(actionMsg)}
        title="消息操作"
        onClose={() => setActionMsg(null)}
      >
        <div className="action-list">
          <button
            type="button"
            className="btn ghost"
            disabled={!actionMsg || actionMsg.recalled}
            onClick={() => {
              if (actionMsg) setReplyTarget(actionMsg)
              setActionMsg(null)
              inputRef.current?.focus()
            }}
          >
            引用这条消息
          </button>
          <button
            type="button"
            className="btn danger-solid"
            disabled={!actionMsg || !canRecall(actionMsg, me.id)}
            onClick={() => {
              if (actionMsg) void recall(actionMsg.id)
              setActionMsg(null)
            }}
          >
            撤回这条消息
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => setActionMsg(null)}
          >
            取消
          </button>
        </div>
        <p className="sheet-tip">
          {actionMsg && canRecall(actionMsg, me.id)
            ? `发送后 3 分钟内可撤回，剩余 ${Math.ceil(
                (RECALL_WINDOW_MS - (nowTick - actionMsg.createdAt)) / 1000,
              )} 秒`
            : '只能撤回自己 3 分钟内发送的消息'}
        </p>
      </Sheet>

      <Sheet open={mentionOpen} title="选择要 @ 的人" onClose={() => setMentionOpen(false)}>
        {canManage && (
          <button
            type="button"
            className="mention-row all"
            onClick={() => pickMention('all')}
          >
            <span className="mention-badge">@</span>
            <div className="mention-info">
              <b>全体成员</b>
              <em>提醒群内所有人</em>
            </div>
          </button>
        )}
        <div className="mention-list">
          {groupMembers.map((member) => (
            <button
              key={member.id}
              type="button"
              className="mention-row"
              onClick={() => pickMention(member)}
            >
              <Avatar name={member.name} src={member.avatar} size={36} />
              <div className="mention-info">
                <b>{member.name}</b>
                <em>用户码 {member.code}</em>
              </div>
            </button>
          ))}
        </div>
        <p className="sheet-tip">选择后自动插入 @昵称，可继续输入内容</p>
      </Sheet>

      {viewer && (
        <div className="viewer" onClick={() => setViewer(null)}>
          <img src={viewer} alt="查看大图" onClick={(e) => e.stopPropagation()} />
          <button
            type="button"
            className="viewer-close"
            onClick={() => setViewer(null)}
            aria-label="关闭图片"
          >
            <IconClose size={20} />
          </button>
        </div>
      )}
    </section>
  )
}

function MessageItem({
  message,
  quoted,
  isGroup,
  mine,
  muted,
  onOpenImage,
  onLongPress,
}: {
  message: Message
  quoted?: Message
  isGroup: boolean
  mine: boolean
  muted: boolean
  onOpenImage: (src: string) => void
  onLongPress: () => void
}) {
  const { db } = useApp()
  const sender = db.users.find((u) => u.id === message.senderId)
  const quotedSender = quoted ? db.users.find((u) => u.id === quoted.senderId) : undefined
  const pressTimer = useRef<number | null>(null)

  if (message.recalled) {
    return (
      <div className="msg-system">
        {mine ? '你' : sender?.name ?? '对方'} 撤回了一条消息
      </div>
    )
  }

  function startPress() {
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null
      onLongPress()
    }, 450)
  }

  function clearPress() {
    if (pressTimer.current) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
  }

  const quotedText = quoted
    ? quoted.recalled
      ? '消息已撤回'
      : quoted.kind === 'image'
        ? '[图片]'
        : quoted.kind === 'voice'
          ? '[语音]'
          : quoted.text ?? ''
    : '引用的消息已删除'

  return (
    <div className={`msg${mine ? ' mine' : ''}`}>
      {isGroup && !mine && (
        <Avatar
          name={sender?.name ?? '?'}
          src={sender?.avatar}
          size={30}
          className="msg-avatar"
        />
      )}
      <div
        className="msg-col"
        onPointerDown={startPress}
        onPointerUp={clearPress}
        onPointerLeave={clearPress}
        onPointerCancel={clearPress}
        onContextMenu={(e) => e.preventDefault()}
      >
        {isGroup && !mine && (
          <div className="msg-sender">
            <span>{sender?.name ?? '未知用户'}</span>
            {sender?.isAdmin && <span className="tag-admin">管理员</span>}
            {muted && <span className="tag-muted">已禁言</span>}
          </div>
        )}
        {message.replyToId && (
          <div className="msg-quote">
            <b>{quoted ? quotedSender?.name ?? '未知用户' : ''}</b>
            <span>{quotedText}</span>
          </div>
        )}
        {message.kind === 'image' && message.image ? (
          <button
            type="button"
            className="img-btn"
            onClick={() => onOpenImage(message.image as string)}
            aria-label="查看图片"
          >
            <img src={message.image} alt="图片消息" />
          </button>
        ) : message.kind === 'voice' && message.audio ? (
          <VoiceBubble
            src={message.audio}
            duration={message.duration ?? 0}
            mine={mine}
          />
        ) : (
          <div className="bubble">{highlightMentions(message.text ?? '')}</div>
        )}
      </div>
    </div>
  )
}

/** 把 @昵称 渲染成高亮片段 */
function highlightMentions(text: string) {
  if (!text.includes('@')) return text
  return text.split(/(@[^\s@]+)/g).map((part, index) =>
    part.startsWith('@') ? (
      <span key={index} className="at">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

function VoiceBubble({ src, duration, mine }: { src: string; duration: number; mine: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)

  function toggle() {
    const el = audioRef.current
    if (!el) return
    if (playing) {
      el.pause()
      return
    }
    void el.play().catch(() => notify('语音播放失败'))
  }

  return (
    <button
      type="button"
      className={cx('voice-bubble', mine && 'mine')}
      onClick={toggle}
      aria-label="播放语音"
    >
      <span className="voice-icon">
        {playing ? <IconStop size={13} /> : <IconPlay size={13} />}
      </span>
      <span className="voice-wave" aria-hidden="true">
        {Array.from({ length: 12 }).map((_, i) => (
          <i key={i} className={progress * 12 > i ? 'on' : ''} />
        ))}
      </span>
      <span className="voice-dur">{formatVoiceDuration(duration)}</span>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setProgress(0)
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget
          if (el.duration && Number.isFinite(el.duration)) setProgress(el.currentTime / el.duration)
        }}
      />
    </button>
  )
}
