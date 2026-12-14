import { useState } from 'react'
import { useApp } from '../state'
import {
  OFFICIAL_CHAT_ID,
  countUnread,
  getChatTitle,
  getDirectPartner,
  getLastMessage,
  getMyChats,
  getUnreadMentions,
  type Chat,
  type Message,
} from '../db'
import { Avatar, GroupAvatar, Modal, Sheet } from '../components/ui'
import { notify } from '../toast'
import { IconChat, IconGroupPlus, IconPlus, IconSearch, IconUserPlus } from '../icons'
import { cx, formatListTime } from '../utils'

export function ChatsScreen({
  onOpenChat,
  onGoContacts,
}: {
  onOpenChat: (chatId: string) => void
  onGoContacts: () => void
}) {
  const { db, me, friends, startChat, createGroup } = useApp()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [groupName, setGroupName] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [dismissedMentions, setDismissedMentions] = useState<string[]>([])

  if (!me) return null

  const chats = getMyChats(db, me.id)
  const onlyOfficial = chats.length <= 1
  const mentionNotices = getUnreadMentions(db, me.id)
  const activeMention = mentionNotices.find(
    (item) => !dismissedMentions.includes(item.message.id),
  )
  const activeSender = activeMention
    ? db.users.find((u) => u.id === activeMention.message.senderId)
    : undefined

  function dismissMention() {
    if (!activeMention) return
    setDismissedMentions((prev) => [...prev, activeMention.message.id])
  }

  const keyword = query.trim().toLowerCase()
  const filteredFriends = friends.filter((f) => {
    if (!keyword) return true
    return (
      f.name.toLowerCase().includes(keyword) ||
      f.username.toLowerCase().includes(keyword) ||
      f.code.includes(keyword)
    )
  })

  async function openChatWithFriend(friendId: string) {
    try {
      const chatId = await startChat(friendId)
      setPickerOpen(false)
      setQuery('')
      onOpenChat(chatId)
    } catch (err) {
      notify((err as Error).message)
    }
  }

  function toggleSelected(id: string) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  async function submitGroup() {
    if (creating) return
    if (!groupName.trim()) {
      notify('请填写群名称')
      return
    }
    if (selected.length === 0) {
      notify('至少选择一位好友')
      return
    }
    setCreating(true)
    try {
      const chatId = await createGroup(groupName.trim(), selected)
      setGroupOpen(false)
      setGroupName('')
      setSelected([])
      onOpenChat(chatId)
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setCreating(false)
    }
  }

  return (
    <section className="screen">
      <header className="screen-head">
        <h1 className="screen-title">聊天</h1>
        <button
          type="button"
          className="round-btn"
          onClick={() => setPickerOpen(true)}
          aria-label="发起聊天"
        >
          <IconPlus size={20} />
        </button>
      </header>

      <div className="scroll">
        <div className="list">
          {chats.map((chat) => (
            <ChatRow
              key={chat.id}
              chat={chat}
              hasMention={mentionNotices.some((item) => item.chat.id === chat.id)}
              onOpen={() => onOpenChat(chat.id)}
            />
          ))}
        </div>

        {onlyOfficial && (
          <div className="empty">
            <div className="empty-icon">
              <IconChat size={26} />
            </div>
            <p className="empty-title">还没有好友对话</p>
            <p className="empty-desc">
              点击右上角 +，从通讯录选择好友
              <br />
              开始一段纯粹的对话，或创建群聊。
            </p>
            <button type="button" className="btn btn-sm" onClick={() => setPickerOpen(true)}>
              发起聊天
            </button>
          </div>
        )}
      </div>

      <Sheet open={pickerOpen} title="发起聊天" onClose={() => setPickerOpen(false)}>
        <button
          type="button"
          className="create-group-row"
          onClick={() => {
            setPickerOpen(false)
            setGroupOpen(true)
          }}
          disabled={friends.length === 0}
        >
          <span className="menu-icon">
            <IconGroupPlus size={20} />
          </span>
          <span>
            <b>创建群聊</b>
            <em>{friends.length === 0 ? '先添加好友才能建群' : '选择好友，一起聊天'}</em>
          </span>
        </button>

        <div className="search-box">
          <IconSearch size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索好友名称或用户码"
            aria-label="搜索好友"
          />
        </div>

        {friends.length === 0 ? (
          <div className="empty compact">
            <div className="empty-icon">
              <IconUserPlus size={26} />
            </div>
            <p className="empty-title">通讯录还是空的</p>
            <p className="empty-desc">先通过用户码添加好友，才能开始对话。</p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setPickerOpen(false)
                onGoContacts()
              }}
            >
              前往通讯录
            </button>
          </div>
        ) : (
          <div className="picker-list">
            {filteredFriends.map((friend) => (
              <button
                key={friend.id}
                type="button"
                className="picker-row"
                onClick={() => void openChatWithFriend(friend.id)}
              >
                <Avatar name={friend.name} src={friend.avatar} size={42} />
                <div className="friend-info">
                  <div className="friend-name">
                    {friend.name}
                    {friend.isAdmin && <span className="tag-admin">管理员</span>}
                  </div>
                  <div className="friend-sub">
                    {friend.bio || `用户码 ${friend.code}`}
                  </div>
                </div>
                <span className="picker-add">发消息</span>
              </button>
            ))}
            {filteredFriends.length === 0 && (
              <p className="sheet-empty">没有匹配的好友</p>
            )}
          </div>
        )}
        <p className="sheet-tip">只能与通讯录中的好友发起对话</p>
      </Sheet>

      <Sheet open={groupOpen} title="创建群聊" onClose={() => setGroupOpen(false)}>
        <div className="form-field">
          <label htmlFor="group-name">
            <span>群名称</span>
            <span>{groupName.length}/20</span>
          </label>
          <input
            id="group-name"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            maxLength={20}
            placeholder="给群聊起个名字"
          />
        </div>
        <p className="sheet-tip">选择要邀请的好友（{selected.length} 已选）</p>
        <div className="picker-list">
          {friends.map((friend) => {
            const checked = selected.includes(friend.id)
            return (
              <button
                key={friend.id}
                type="button"
                className={cx('picker-row', checked && 'selected')}
                onClick={() => toggleSelected(friend.id)}
              >
                <Avatar name={friend.name} src={friend.avatar} size={40} />
                <div className="friend-info">
                  <div className="friend-name">{friend.name}</div>
                  <div className="friend-sub">用户码 {friend.code}</div>
                </div>
                <span className={cx('pick-check', checked && 'on')} aria-hidden="true">
                  {checked ? '✓' : ''}
                </span>
              </button>
            )
          })}
        </div>
        <div className="sheet-actions">
          <button
            type="button"
            className="btn"
            disabled={creating || !groupName.trim() || selected.length === 0}
            onClick={() => void submitGroup()}
          >
            {creating ? '创建中…' : '创建群聊'}
          </button>
        </div>
      </Sheet>

      <Modal
        open={Boolean(activeMention)}
        title="有人 @ 你"
        description={
          activeMention
            ? `${activeSender?.name ?? '群成员'} 在「${getChatTitle(db, activeMention.chat, me.id)}」中提到了你`
            : undefined
        }
        onClose={dismissMention}
        actions={
          <>
            <button type="button" className="btn ghost" onClick={dismissMention}>
              知道了
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (!activeMention) return
                const chatId = activeMention.chat.id
                dismissMention()
                onOpenChat(chatId)
              }}
            >
              查看群聊
            </button>
          </>
        }
      >
        {activeMention && (
          <div className="mention-pop">
            <span>{activeMention.message.text}</span>
          </div>
        )}
      </Modal>
    </section>
  )
}

function ChatRow({
  chat,
  hasMention,
  onOpen,
}: {
  chat: Chat
  hasMention: boolean
  onOpen: () => void
}) {
  const { db, me } = useApp()
  if (!me) return null

  const isGroup = chat.kind === 'group'
  const isOfficial = chat.id === OFFICIAL_CHAT_ID
  const isForced = chat.forced === true && !isOfficial
  const partnerId = getDirectPartner(chat, me.id)
  const partner = partnerId ? db.users.find((u) => u.id === partnerId) : undefined
  const last = getLastMessage(db, chat.id)
  const unread = countUnread(db, me.id, chat.id)
  const title = getChatTitle(db, chat, me.id)
  const preview = buildPreview(db.users, last, me.id, isGroup)

  return (
    <button type="button" className="chat-row" onClick={onOpen}>
      {isGroup ? <GroupAvatar size={50} src={chat.avatar} /> : <Avatar name={title} src={partner?.avatar} size={50} />}
      <div className="chat-main">
        <div className="chat-top">
          <span className="chat-name">{title}</span>
          {hasMention && <span className="tag-mention">@</span>}
          {isOfficial && <span className="tag-official">官方</span>}
          {isForced && <span className="tag-official">全员</span>}
          {!isGroup && partner?.isAdmin && <span className="tag-admin">管理员</span>}
          <span className="chat-time">{last ? formatListTime(last.createdAt) : ''}</span>
        </div>
        <div className="chat-bottom">
          <span className="chat-preview">{preview}</span>
          {unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
        </div>
      </div>
    </button>
  )
}

function buildPreview(
  users: { id: string; name: string }[],
  last: Message | undefined,
  meId: string,
  isGroup: boolean,
): string {
  if (!last) return '还没有消息'
  if (last.recalled) return '撤回了一条消息'
  const body =
    last.kind === 'image' ? '[图片]' : last.kind === 'voice' ? '[语音]' : last.text ?? ''
  if (isGroup && last.senderId !== meId) {
    const sender = users.find((u) => u.id === last.senderId)
    if (sender) return `${sender.name}：${body}`
  }
  if (isGroup && last.senderId === meId) return `我：${body}`
  return body
}
