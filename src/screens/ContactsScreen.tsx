import { useRef, useState, type FormEvent } from 'react'
import { useApp } from '../state'
import { getIncomingRequests, type User } from '../db'
import { Avatar, ConfirmDialog, Sheet } from '../components/ui'
import { IconChevronRight, IconCopy, IconPlus, IconUserPlus } from '../icons'
import { copyText } from '../utils'
import { notify } from '../toast'

export function ContactsScreen({ onOpenChat }: { onOpenChat: (chatId: string) => void }) {
  const { db, me, friends, requestFriend, respondRequest, dropFriend, blockUser, startChat } =
    useApp()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [detail, setDetail] = useState<User | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmBlock, setConfirmBlock] = useState(false)
  const [requestBusy, setRequestBusy] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  if (!me) return null

  const incoming = getIncomingRequests(db, me.id)

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    if (adding) return
    setError('')
    setAdding(true)
    try {
      if (!code) throw new Error('请输入 6 位数字用户码')
      const result = await requestFriend(code)
      notify(result.accepted ? `已添加 ${result.target.name}` : '好友申请已发送')
      setCode('')
      inputRef.current?.blur()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setAdding(false)
    }
  }

  async function respond(requestId: string, accept: boolean, name: string) {
    if (requestBusy) return
    setRequestBusy(requestId)
    try {
      await respondRequest(requestId, accept)
      notify(accept ? `已添加 ${name}` : '已拒绝好友申请')
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setRequestBusy(null)
    }
  }

  async function openChat(friend: User) {
    try {
      const chatId = await startChat(friend.id)
      setDetail(null)
      onOpenChat(chatId)
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function removeFriend(friend: User) {
    try {
      await dropFriend(friend.id)
      setConfirmDelete(false)
      setDetail(null)
      notify('已删除好友')
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function blockFriend(friend: User) {
    try {
      await blockUser(friend.id)
      setConfirmBlock(false)
      setDetail(null)
      notify(`已拉黑 ${friend.name}`)
    } catch (err) {
      notify((err as Error).message)
    }
  }

  return (
    <section className="screen">
      <header className="screen-head">
        <h1 className="screen-title">通讯录</h1>
        <button
          type="button"
          className="round-btn"
          onClick={() => inputRef.current?.focus()}
          aria-label="添加好友"
        >
          <IconPlus size={20} />
        </button>
      </header>

      <div className="scroll">
        <form className="add-card" onSubmit={handleAdd}>
          <div className="add-card-head">
            <span className="add-card-title">
              <IconUserPlus size={16} />
              添加好友
            </span>
            <span className="add-hint">发送申请</span>
          </div>
          <div className="add-row">
            <input
              ref={inputRef}
              className="add-input"
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                setError('')
              }}
              placeholder="输入好友用户码"
              inputMode="numeric"
              autoComplete="off"
              aria-label="好友用户码"
            />
            <button type="submit" className="btn" disabled={code.length !== 6 || adding}>
              {adding ? '发送中…' : '申请'}
            </button>
          </div>
          {error && (
            <p className="add-error" role="alert">
              {error}
            </p>
          )}
          <div className="my-code">
            <span>
              我的用户码
              <b>{me.code}</b>
            </span>
            <button
              type="button"
              className="copy-mini"
              onClick={async () => {
                const ok = await copyText(me.code)
                notify(ok ? '用户码已复制' : '复制失败')
              }}
            >
              <IconCopy size={13} />
              复制
            </button>
          </div>
        </form>

        {incoming.length > 0 && (
          <>
            <div className="section-label">好友申请 · {incoming.length}</div>
            <div className="list request-list">
              {incoming.map((request) => {
                const from = db.users.find((u) => u.id === request.fromId)
                if (!from) return null
                const busy = requestBusy === request.id
                return (
                  <div key={request.id} className="request-row">
                    <Avatar name={from.name} src={from.avatar} size={44} />
                    <div className="friend-info">
                      <div className="friend-name">
                        {from.name}
                        {from.isAdmin && <span className="tag-admin">管理员</span>}
                      </div>
                      <div className="friend-sub">用户码 {from.code}</div>
                    </div>
                    <div className="request-actions">
                      <button
                        type="button"
                        className="btn member-action"
                        disabled={busy}
                        onClick={() => void respond(request.id, true, from.name)}
                      >
                        {busy ? '…' : '接受'}
                      </button>
                      <button
                        type="button"
                        className="btn ghost member-action"
                        disabled={busy}
                        onClick={() => void respond(request.id, false, from.name)}
                      >
                        拒绝
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}

        <div className="section-label">好友 · {friends.length}</div>

        {friends.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">
              <IconUserPlus size={26} />
            </div>
            <p className="empty-title">还没有好友</p>
            <p className="empty-desc">
              在上方输入对方的六位用户码，
              <br />
              对方同意申请后会出现在这里。
            </p>
          </div>
        ) : (
          <div className="list friends-list">
            {friends.map((friend) => (
              <button
                key={friend.id}
                type="button"
                className="friend-row"
                onClick={() => setDetail(friend)}
              >
                <Avatar name={friend.name} src={friend.avatar} size={44} />
                <div className="friend-info">
                  <div className="friend-name">
                    {friend.name}
                    {friend.isAdmin && <span className="tag-admin">管理员</span>}
                  </div>
                  <div className="friend-sub">
                    {friend.bio || `用户码 ${friend.code}`}
                  </div>
                </div>
                <IconChevronRight size={16} className="chev" />
              </button>
            ))}
          </div>
        )}
      </div>

      <Sheet
        open={detail !== null}
        title="好友信息"
        onClose={() => {
          setDetail(null)
          setConfirmDelete(false)
          setConfirmBlock(false)
        }}
      >
        {detail && (
          <div className="friend-detail">
            <Avatar name={detail.name} src={detail.avatar} size={76} variant="dark" />
            <div className="friend-detail-name">
              <span>{detail.name}</span>
              {detail.isAdmin && <span className="tag-admin">管理员</span>}
            </div>
            <div className="friend-detail-code">用户码 {detail.code}</div>
            <p className="friend-detail-bio">
              {detail.bio || '这个人很安静，还没有写下简介。'}
            </p>
            <div className="friend-detail-actions">
              <button type="button" className="btn" onClick={() => void openChat(detail)}>
                发消息
              </button>
              <button
                type="button"
                className="btn danger-ghost"
                onClick={() => setConfirmDelete(true)}
              >
                删除好友
              </button>
              <button
                type="button"
                className="btn danger-ghost"
                onClick={() => setConfirmBlock(true)}
              >
                拉黑
              </button>
            </div>
          </div>
        )}
      </Sheet>

      <ConfirmDialog
        open={confirmDelete}
        title="删除好友"
        description={detail ? `删除后，${detail.name} 将从你的通讯录中移除，已有聊天记录会保留。` : ''}
        confirmText="删除"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => detail && void removeFriend(detail)}
      />

      <ConfirmDialog
        open={confirmBlock}
        title="拉黑用户"
        description={
          detail
            ? `拉黑 ${detail.name} 后会解除好友关系，双方将无法再互发消息。可在「我的 · 黑名单」中解除。`
            : ''
        }
        confirmText="拉黑"
        danger
        onCancel={() => setConfirmBlock(false)}
        onConfirm={() => detail && void blockFriend(detail)}
      />
    </section>
  )
}
