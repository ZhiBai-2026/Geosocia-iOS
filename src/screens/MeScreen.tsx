import { useRef, useState } from 'react'
import { useApp } from '../state'
import { getBlockedUsers, isBanned, type User } from '../db'
import { Avatar, ConfirmDialog, Modal, Sheet } from '../components/ui'
import {
  IconChevronRight,
  IconCopy,
  IconEdit,
  IconInfo,
  IconLogout,
  IconSettings,
  IconSpark,
  IconUsers,
} from '../icons'
import { copyText, formatJoinDate, compressImage } from '../utils'
import { notify } from '../toast'
import { banRemainingText } from '../moderation'
import { LEGAL_VERSION, STUDIO } from '../legal'
import { useT } from '../i18n'

export function MeScreen({
  onOpenLocalAi,
  onOpenSettings,
}: {
  onOpenLocalAi: () => void
  onOpenSettings: () => void
}) {
  const { db, me, friends, saveProfile, logout, backendMode, unblockUser } = useApp()
  const t = useT()
  const [editOpen, setEditOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [blacklistOpen, setBlacklistOpen] = useState(false)
  const [unblockingId, setUnblockingId] = useState<string | null>(null)

  if (!me) return null

  const blocked = getBlockedUsers(db, me.id)
  const banned = isBanned(me)

  async function unblock(user: User) {
    if (unblockingId) return
    setUnblockingId(user.id)
    try {
      await unblockUser(user.id)
      notify(`已解除对 ${user.name} 的拉黑`)
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setUnblockingId(null)
    }
  }

  return (
    <section className="screen">
      <header className="screen-head">
        <h1 className="screen-title">{t('nav.me')}</h1>
        <div className="head-actions">
          <button type="button" className="round-btn" onClick={onOpenSettings} aria-label={t('set.title')}>
            <IconSettings size={18} />
          </button>
          <button
            type="button"
            className="round-btn"
            onClick={() => setEditOpen(true)}
            aria-label={t('me.edit')}
          >
            <IconEdit size={18} />
          </button>
        </div>
      </header>

      <div className="scroll">
        {banned && (
          <div className="ban-banner">
            <b>账号已被封禁</b>
            <span>剩余 {banRemainingText(me.bannedUntil ?? 0)}，期间无法发送消息。</span>
          </div>
        )}

        <div className="profile">
          <div className="profile-top">
            <Avatar name={me.name} src={me.avatar} size={66} variant="dark" />
            <div className="profile-main">
              <div className="profile-name">
                <span>{me.name}</span>
                {me.isAdmin && <span className="tag-admin">管理员</span>}
              </div>
              <button
                type="button"
                className="profile-code"
                onClick={async () => {
                  const ok = await copyText(me.code)
                  notify(ok ? '用户码已复制' : '复制失败')
                }}
              >
                <span>用户码</span>
                <b>{me.code}</b>
                <IconCopy size={12} />
              </button>
            </div>
          </div>
          <p className={`profile-bio${me.bio ? '' : ' empty'}`}>
            {me.bio || '还没有简介，写点什么吧。'}
          </p>
        </div>

        <div className="stats">
          <div className="stat">
            <b>{friends.length}</b>
            <span>好友</span>
          </div>
          <div className="stat">
            <b>1</b>
            <span>官方群聊</span>
          </div>
          <div className="stat">
            <b>{formatJoinDate(me.createdAt)}</b>
            <span>加入 Geosocia</span>
          </div>
        </div>

        <div className="menu">
          {me.isAdmin && (
            <button
              type="button"
              className="menu-row"
              onClick={() => notify(`当前共有 ${db.users.length} 位注册用户`)}
            >
              <span className="menu-icon">
                <IconUsers size={19} />
              </span>
              <span>注册用户总数</span>
              <span className="menu-value">{db.users.length}</span>
            </button>
          )}
          <button type="button" className="menu-row" onClick={() => setEditOpen(true)}>
            <span className="menu-icon">
              <IconEdit size={19} />
            </span>
            <span>编辑名称与简介</span>
            <span className="chev">
              <IconChevronRight size={15} />
            </span>
          </button>
          <button
            type="button"
            className="menu-row"
            onClick={async () => {
              const ok = await copyText(me.code)
              notify(ok ? '用户码已复制' : '复制失败')
            }}
          >
            <span className="menu-icon">
              <IconCopy size={19} />
            </span>
            <span>复制用户码</span>
            <span className="menu-value">{me.code}</span>
          </button>
          <button type="button" className="menu-row" onClick={onOpenLocalAi}>
            <span className="menu-icon">
              <IconSpark size={19} />
            </span>
            <span>本地 AI</span>
            <span className="menu-value">离线可用</span>
          </button>
          <button type="button" className="menu-row" onClick={() => setBlacklistOpen(true)}>
            <span className="menu-icon">
              <IconUsers size={19} />
            </span>
            <span>黑名单</span>
            <span className="menu-value">{blocked.length}</span>
          </button>
          <button type="button" className="menu-row" onClick={() => setAboutOpen(true)}>
            <span className="menu-icon">
              <IconInfo size={19} />
            </span>
            <span>{t('me.about')}</span>
            <span className="chev">
              <IconChevronRight size={15} />
            </span>
          </button>
          <button type="button" className="menu-row" onClick={onOpenSettings}>
            <span className="menu-icon">
              <IconSettings size={19} />
            </span>
            <span>{t('set.title')}</span>
            <span className="chev">
              <IconChevronRight size={15} />
            </span>
          </button>
          <button type="button" className="menu-row danger" onClick={() => setLogoutOpen(true)}>
            <span className="menu-icon">
              <IconLogout size={19} />
            </span>
            <span>退出登录</span>
          </button>
        </div>

        <p className="app-foot">GEOSOCIA · v{LEGAL_VERSION} · {STUDIO}</p>
      </div>

      {editOpen && (
        <EditProfileDialog
          initialName={me.name}
          initialBio={me.bio}
          initialAvatar={me.avatar}
          onClose={() => setEditOpen(false)}
          onSave={saveProfile}
        />
      )}

      <Modal
        open={aboutOpen}
        title="关于 Geosocia"
        description="黑白之间，纯粹聊天。"
        onClose={() => setAboutOpen(false)}
        actions={
          <button type="button" className="btn" onClick={() => setAboutOpen(false)}>
            知道了
          </button>
        }
      >
        <div className="about">
          <div className="about-row">
            <span>版本</span>
            <b>v{LEGAL_VERSION}</b>
          </div>
          <div className="about-row">
            <span>出品</span>
            <b>{STUDIO}</b>
          </div>
          <div className="about-row">
            <span>用户码</span>
            <b>六位纯数字 · 全站唯一</b>
          </div>
          <div className="about-row">
            <span>数据存储</span>
            <b>{backendMode === 'supabase' ? 'Supabase 云端' : '本机浏览器'}</b>
          </div>
          <p>
            Geosocia 坚持最小必要原则收集信息，不收集通讯录、位置与相册，不接入广告或画像 SDK。
            完整条款请前往「设置 - 协议与合规」阅读隐私政策与用户使用协议。
          </p>
          <p className="legal-sign">—— {STUDIO}</p>
        </div>
      </Modal>

      <Sheet
        open={blacklistOpen}
        title="黑名单"
        onClose={() => setBlacklistOpen(false)}
      >
        {blocked.length === 0 ? (
          <div className="empty compact">
            <p className="empty-title">黑名单为空</p>
            <p className="empty-desc">在好友信息里可以拉黑用户。</p>
          </div>
        ) : (
          <div className="member-list">
            {blocked.map((user) => (
              <div key={user.id} className="member-row">
                <Avatar name={user.name} src={user.avatar} size={40} />
                <div className="member-info">
                  <div className="member-name">{user.name}</div>
                  <div className="member-sub">用户码 {user.code}</div>
                </div>
                <button
                  type="button"
                  className="btn ghost member-action"
                  disabled={unblockingId === user.id}
                  onClick={() => void unblock(user)}
                >
                  {unblockingId === user.id ? '处理中…' : '解除'}
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="sheet-tip">解除后对方可以重新向你发送好友申请</p>
      </Sheet>

      <ConfirmDialog
        open={logoutOpen}
        title="退出登录"
        description="本机的账号数据会保留，下次可直接登录。"
        confirmText="退出登录"
        danger
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => {
          setLogoutOpen(false)
          logout()
        }}
      />
    </section>
  )
}

function EditProfileDialog({
  initialName,
  initialBio,
  initialAvatar,
  onClose,
  onSave,
}: {
  initialName: string
  initialBio: string
  initialAvatar?: string
  onClose: () => void
  onSave: (name: string, bio: string, avatar?: string) => Promise<void>
}) {
  const [name, setName] = useState(initialName)
  const [bio, setBio] = useState(initialBio)
  const [avatar, setAvatar] = useState<string | undefined>(initialAvatar)
  const [avatarChanged, setAvatarChanged] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function pickAvatar(file: File | undefined) {
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const data = await compressImage(file)
      setAvatar(data)
      setAvatarChanged(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function save() {
    if (saving) return
    setError('')
    setSaving(true)
    try {
      await onSave(name, bio, avatarChanged ? avatar ?? '' : undefined)
      notify('资料已更新')
      onClose()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title="编辑资料"
      description="头像、名称与简介会展示给你的好友。"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn" onClick={save} disabled={saving || uploading}>
            {saving ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <div className="edit-form">
        <div className="edit-avatar-row">
          <Avatar name={name || '我'} src={avatar} size={64} variant="dark" />
          <div className="edit-avatar-actions">
            <button
              type="button"
              className="btn btn-sm ghost"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? '处理中…' : '更换头像'}
            </button>
            {avatar && (
              <button
                type="button"
                className="btn btn-sm ghost"
                onClick={() => {
                  setAvatar(undefined)
                  setAvatarChanged(true)
                }}
              >
                恢复默认
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => void pickAvatar(e.target.files?.[0])}
          />
        </div>
        <div className="form-field">
          <label htmlFor="edit-name">
            <span>名称</span>
            <span>{name.length}/20</span>
          </label>
          <input
            id="edit-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
            placeholder="你的名称"
          />
        </div>
        <div className="form-field">
          <label htmlFor="edit-bio">
            <span>简介</span>
            <span>{bio.length}/60</span>
          </label>
          <textarea
            id="edit-bio"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={60}
            rows={3}
            placeholder="用一句话介绍自己"
          />
        </div>
        {error && <p className="form-error">{error}</p>}
      </div>
    </Modal>
  )
}
