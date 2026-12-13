import { useMemo, useState } from 'react'
import { useApp } from '../state'
import { isBanned } from '../db'
import { Modal, Sheet, Avatar } from '../components/ui'
import { IconBack, IconChevronRight, IconLock, IconUsers } from '../icons'
import { LANGUAGES, THEMES, setPrefs, usePrefs } from '../prefs'
import { useT } from '../i18n'
import { LEGAL_DATE, LEGAL_VERSION, PRIVACY_POLICY, STUDIO, USER_AGREEMENT } from '../legal'
import { banRemainingText } from '../moderation'
import { formatJoinDate } from '../utils'
import { notify } from '../toast'

type Pane = 'root' | 'general' | 'privacy' | 'legal' | 'admin' | 'about'

const BAN_OPTIONS = [
  { label: '12 小时', ms: 12 * 60 * 60 * 1000 },
  { label: '24 小时', ms: 24 * 60 * 60 * 1000 },
  { label: '7 天', ms: 7 * 24 * 60 * 60 * 1000 },
  { label: '永久', ms: 100 * 365 * 24 * 60 * 60 * 1000 },
]

export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const { me } = useApp()
  const [pane, setPane] = useState<Pane>('root')
  const t = useT()

  if (!me) return null

  const titles: Record<Pane, string> = {
    root: t('set.title'),
    general: t('set.general'),
    privacy: t('set.privacy'),
    legal: t('set.legal'),
    admin: t('set.admin'),
    about: t('set.about'),
  }

  return (
    <section className="screen">
      <header className="screen-head">
        <button
          type="button"
          className="round-btn"
          onClick={() => (pane === 'root' ? onBack() : setPane('root'))}
          aria-label={t('common.back')}
        >
          <IconBack size={18} />
        </button>
        <h1 className="screen-title">{titles[pane]}</h1>
      </header>

      <div className="scroll">
        {pane === 'root' && <RootPane go={setPane} />}
        {pane === 'general' && <GeneralPane />}
        {pane === 'privacy' && <PrivacyPane />}
        {pane === 'legal' && <LegalPane />}
        {pane === 'admin' && <AdminPane />}
        {pane === 'about' && <AboutPane />}
      </div>
    </section>
  )
}

function Row({
  icon,
  label,
  value,
  onClick,
  danger,
}: {
  icon?: React.ReactNode
  label: string
  value?: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button type="button" className={`menu-row${danger ? ' danger' : ''}`} onClick={onClick}>
      {icon && <span className="menu-icon">{icon}</span>}
      <span>{label}</span>
      {value && <span className="menu-value">{value}</span>}
      <span className="chev">
        <IconChevronRight size={15} />
      </span>
    </button>
  )
}

function RootPane({ go }: { go: (p: Pane) => void }) {
  const { me, remembered } = useApp()
  const t = useT()
  const prefs = usePrefs()
  const themeName = THEMES.find((x) => x.id === prefs.theme)?.name ?? '墨黑'
  const langName = LANGUAGES.find((x) => x.id === prefs.lang)?.label ?? '简体中文'

  return (
    <>
      <p className="lai-section-title">{t('set.general')}</p>
      <div className="menu">
        <Row
          icon={<IconChevronRight size={19} />}
          label={t('set.theme')}
          value={themeName}
          onClick={() => go('general')}
        />
        <Row label={t('set.language')} value={langName} onClick={() => go('general')} />
        <Row
          label={t('set.remember')}
          value={`${remembered.length} 个账号`}
          onClick={() => go('privacy')}
        />
      </div>

      <p className="lai-section-title">{t('set.privacy')}</p>
      <div className="menu">
        <Row icon={<IconLock size={19} />} label={t('set.changePwd')} onClick={() => go('privacy')} />
        <Row label={t('set.legal')} onClick={() => go('legal')} />
      </div>

      {me?.isAdmin && (
        <>
          <p className="lai-section-title">{t('set.admin')}</p>
          <div className="menu">
            <Row icon={<IconUsers size={19} />} label={t('set.admin')} onClick={() => go('admin')} />
          </div>
        </>
      )}

      <p className="lai-section-title">{t('set.about')}</p>
      <div className="menu">
        <Row label={t('me.about')} value={`v${LEGAL_VERSION}`} onClick={() => go('about')} />
      </div>

      <p className="app-foot">
        GEOSOCIA · v{LEGAL_VERSION} · {STUDIO}
      </p>
    </>
  )
}

function GeneralPane() {
  const prefs = usePrefs()
  const t = useT()

  return (
    <>
      <p className="lai-section-title">{t('set.theme')}</p>
      <div className="theme-grid">
        {THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            className={`theme-card${prefs.theme === theme.id ? ' active' : ''}`}
            onClick={() => {
              setPrefs({ theme: theme.id })
              notify(`主题已切换为${theme.name}`)
            }}
          >
            <span className="theme-dot" style={{ background: theme.swatch }} />
            <span>{theme.name}</span>
          </button>
        ))}
      </div>

      <p className="lai-section-title">{t('set.language')}</p>
      <div className="menu">
        {LANGUAGES.map((lang) => (
          <button
            key={lang.id}
            type="button"
            className="menu-row"
            onClick={() => {
              setPrefs({ lang: lang.id })
              notify(`语言已切换为 ${lang.label}`)
            }}
          >
            <span>{lang.label}</span>
            {prefs.lang === lang.id && <span className="menu-value">已选</span>}
          </button>
        ))}
      </div>
      <p className="sheet-tip" style={{ padding: '14px 4px' }}>
        目前界面主要文案已支持切换，聊天内容与公告保持原文。
      </p>
    </>
  )
}

function PrivacyPane() {
  const { remembered, forgetRemembered } = useApp()
  const t = useT()
  const [pwdOpen, setPwdOpen] = useState(false)
  const [forgotOpen, setForgotOpen] = useState(false)

  return (
    <>
      <div className="menu">
        <Row icon={<IconLock size={19} />} label={t('set.changePwd')} onClick={() => setPwdOpen(true)} />
        <Row label={t('set.forgotPwd')} onClick={() => setForgotOpen(true)} />
      </div>

      <p className="lai-section-title">{t('set.remember')}</p>
      {remembered.length === 0 ? (
        <p className="sheet-tip" style={{ padding: '6px 4px' }}>
          还没有登录记录。登录后会在这里出现，下次可一键免密进入。
        </p>
      ) : (
        <div className="member-list">
          {remembered.map((item) => (
            <div key={item.userId} className="member-row">
              <Avatar name={item.name} size={40} />
              <div className="member-info">
                <div className="member-name">{item.name}</div>
                <div className="member-sub">@{item.username} · {formatJoinDate(item.at)}</div>
              </div>
              <button
                type="button"
                className="btn ghost member-action"
                onClick={() => {
                  forgetRemembered(item.userId)
                  notify('已移除该账号的登录记忆')
                }}
              >
                移除
              </button>
            </div>
          ))}
        </div>
      )}

      {pwdOpen && <ChangePasswordDialog onClose={() => setPwdOpen(false)} />}

      <Modal
        open={forgotOpen}
        title="忘记密码"
        description="出于安全考虑，密码无法自助找回，需要管理员协助重置。"
        onClose={() => setForgotOpen(false)}
        actions={
          <button type="button" className="btn" onClick={() => setForgotOpen(false)}>
            我知道了
          </button>
        }
      >
        <p className="legal-p">
          请联系管理员并提供你的用户码，管理员核实身份后会为你重置密码。重置后请尽快登录并在「隐私设置 -
          修改密码」中设置新密码。
        </p>
      </Modal>
    </>
  )
}

function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const { changePassword } = useApp()
  const [oldPwd, setOldPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [forgot, setForgot] = useState(false)

  async function submit() {
    if (saving) return
    setError('')
    if (!oldPwd || !newPwd) {
      setError('请填写旧密码与新密码')
      return
    }
    if (newPwd !== confirmPwd) {
      setError('两次输入的新密码不一致')
      return
    }
    setSaving(true)
    try {
      await changePassword(oldPwd, newPwd)
      notify('密码已更新')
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
      title="修改密码"
      description="需要先验证当前密码。"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn" onClick={submit} disabled={saving}>
            {saving ? '提交中…' : '确认修改'}
          </button>
        </>
      }
    >
      <div className="edit-form">
        <div className="form-field">
          <label htmlFor="old-pwd">
            <span>旧密码</span>
          </label>
          <input
            id="old-pwd"
            type="password"
            value={oldPwd}
            onChange={(e) => setOldPwd(e.target.value)}
            maxLength={64}
            placeholder="当前密码"
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-pwd">
            <span>新密码</span>
            <span>至少 4 位</span>
          </label>
          <input
            id="new-pwd"
            type="password"
            value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
            maxLength={64}
            placeholder="新密码"
          />
        </div>
        <div className="form-field">
          <label htmlFor="confirm-pwd">
            <span>确认新密码</span>
          </label>
          <input
            id="confirm-pwd"
            type="password"
            value={confirmPwd}
            onChange={(e) => setConfirmPwd(e.target.value)}
            maxLength={64}
            placeholder="再次输入新密码"
          />
        </div>
        {error && <p className="form-error">{error}</p>}
        <button type="button" className="link-btn" onClick={() => setForgot(true)}>
          忘记密码？联系管理员修改
        </button>
        {forgot && (
          <p className="sheet-tip">
            请联系管理员并提供用户码，核实身份后由管理员重置。
          </p>
        )}
      </div>
    </Modal>
  )
}

function LegalPane() {
  const [which, setWhich] = useState<'privacy' | 'terms' | null>(null)
  const t = useT()

  return (
    <>
      <div className="menu">
        <Row label={t('set.privacyPolicy')} onClick={() => setWhich('privacy')} />
        <Row label={t('set.userAgreement')} onClick={() => setWhich('terms')} />
      </div>
      <p className="sheet-tip" style={{ padding: '6px 4px' }}>
        当前版本 v{LEGAL_VERSION} · 更新于 {LEGAL_DATE}
      </p>

      <Sheet
        open={which !== null}
        title={which === 'privacy' ? t('set.privacyPolicy') : t('set.userAgreement')}
        onClose={() => setWhich(null)}
      >
        <div className="legal-body">
          {(which === 'privacy' ? PRIVACY_POLICY : USER_AGREEMENT).map((section) => (
            <div key={section.title} className="legal-section">
              <h3>{section.title}</h3>
              {section.paragraphs.map((p, i) => (
                <p key={i} className="legal-p">
                  {p}
                </p>
              ))}
            </div>
          ))}
        </div>
      </Sheet>
    </>
  )
}

function AdminPane() {
  const { db, me, setUserBanned } = useApp()
  const [keyword, setKeyword] = useState('')
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const users = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return db.users
      .filter((u) => u.id !== me?.id)
      .filter(
        (u) =>
          !kw ||
          u.name.toLowerCase().includes(kw) ||
          u.username.toLowerCase().includes(kw) ||
          u.code.includes(kw),
      )
      .sort((a, b) => {
        const ab = isBanned(a) ? 1 : 0
        const bb = isBanned(b) ? 1 : 0
        return bb - ab || b.createdAt - a.createdAt
      })
  }, [db.users, keyword, me?.id])

  async function apply(targetId: string, ms: number) {
    if (busy) return
    setBusy(true)
    try {
      await setUserBanned(targetId, ms > 0 ? Date.now() + ms : 0)
      notify(ms > 0 ? '已封禁该账号' : '已解除封禁')
      setTarget(null)
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="field-box" style={{ margin: '0 0 14px' }}>
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="按昵称、用户名或用户码搜索"
        />
      </div>

      {users.length === 0 ? (
        <p className="sheet-tip" style={{ padding: '6px 4px' }}>没有匹配的用户。</p>
      ) : (
        <div className="member-list">
          {users.map((u) => {
            const banned = isBanned(u)
            return (
              <div key={u.id} className="member-row">
                <Avatar name={u.name} size={40} />
                <div className="member-info">
                  <div className="member-name">
                    {u.name}
                    {u.isAdmin && <span className="tag-admin">管理员</span>}
                  </div>
                  <div className="member-sub">
                    {banned
                      ? `封禁中 · 剩余 ${banRemainingText(u.bannedUntil ?? 0)}`
                      : `用户码 ${u.code}${(u.violationCount ?? 0) > 0 ? ` · 违规 ${u.violationCount} 次` : ''}`}
                  </div>
                </div>
                <button
                  type="button"
                  className={`btn ghost member-action${banned ? '' : ' danger'}`}
                  disabled={busy || u.isAdmin}
                  onClick={() => setTarget({ id: u.id, name: u.name })}
                >
                  {banned ? '管理' : '封禁'}
                </button>
              </div>
            )
          })}
        </div>
      )}

      <Modal
        open={target !== null}
        title={`管理账号：${target?.name ?? ''}`}
        description="封禁后该账号将无法发送任何消息。"
        onClose={() => setTarget(null)}
        actions={
          <button type="button" className="btn ghost" onClick={() => setTarget(null)}>
            关闭
          </button>
        }
      >
        <div className="ban-options">
          {BAN_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => target && void apply(target.id, opt.ms)}
            >
              封禁 {opt.label}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => target && void apply(target.id, 0)}
          >
            解除封禁
          </button>
        </div>
      </Modal>
    </>
  )
}

function AboutPane() {
  const { backendMode, db, me } = useApp()
  const myViolations = me?.violationCount ?? 0

  return (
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
      <div className="about-row">
        <span>注册用户</span>
        <b>{db.users.length} 位</b>
      </div>
      <div className="about-row">
        <span>我的违规记录</span>
        <b>{myViolations} 次</b>
      </div>
      <p>
        Geosocia 坚持最小必要原则收集信息，不收集通讯录、位置与相册，不接入任何广告或画像 SDK。
        完整条款请阅读「隐私政策」与「用户使用协议」。
      </p>
      <p className="legal-sign">—— {STUDIO}</p>
    </div>
  )
}
