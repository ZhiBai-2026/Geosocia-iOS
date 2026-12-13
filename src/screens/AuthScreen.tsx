import { useState, type FormEvent } from 'react'
import { useApp } from '../state'
import {
  IconBack,
  IconChat,
  IconCheck,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconLock,
} from '../icons'
import { copyText } from '../utils'
import { notify } from '../toast'
import { useT } from '../i18n'
import { Avatar, LegalDocSheet } from '../components/ui'
import { acceptLegal, hasAcceptedLegal } from '../legal'
import { MAX_DEVICE_ACCOUNTS, remainingDeviceSlots } from '../deviceLimit'
import type { User } from '../db'

type Step = 'welcome' | 'login' | 'register'

export function AuthScreen() {
  const [step, setStep] = useState<Step>('welcome')
  const [created, setCreated] = useState<User | null>(null)

  if (created) {
    return <CodeReveal user={created} />
  }

  if (step === 'login') {
    return <LoginForm onBack={() => setStep('welcome')} onRegister={() => setStep('register')} />
  }

  if (step === 'register') {
    return (
      <RegisterForm
        onBack={() => setStep('welcome')}
        onLogin={() => setStep('login')}
        onCreated={(user) => setCreated(user)}
      />
    )
  }

  return <Welcome onLogin={() => setStep('login')} onRegister={() => setStep('register')} />
}

function Brand() {
  return (
    <div className="auth-brand">
      <span className="brand-mark">
        <IconChat size={18} />
      </span>
      <span>GEOSOCIA</span>
    </div>
  )
}

function ConsentBox({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (value: boolean) => void
}) {
  const [doc, setDoc] = useState<'privacy' | 'agreement' | null>(null)
  return (
    <>
      <label className="consent-row">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>
          我已阅读并同意
          <button
            type="button"
            className="link-inline"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setDoc('privacy')
            }}
          >
            《隐私政策》
          </button>
          与
          <button
            type="button"
            className="link-inline"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setDoc('agreement')
            }}
          >
            《用户使用协议》
          </button>
        </span>
      </label>
      <LegalDocSheet open={doc !== null} kind={doc} onClose={() => setDoc(null)} />
    </>
  )
}

function Welcome({ onLogin, onRegister }: { onLogin: () => void; onRegister: () => void }) {
  const { backendMode, remembered, quickLogin } = useApp()
  const t = useT()
  const [pending, setPending] = useState<string | null>(null)
  const [agreed, setAgreed] = useState(() => hasAcceptedLegal())
  const cloud = backendMode === 'supabase'

  async function enterAccount(userId: string) {
    if (pending) return
    if (!agreed) {
      notify('请先阅读并勾选同意隐私政策与用户使用协议')
      return
    }
    setPending(userId)
    try {
      await quickLogin(userId)
      acceptLegal()
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="auth">
      <Brand />
      <div className="auth-hero">
        <h1 className="auth-title">Geosocia</h1>
        <p className="auth-tagline">
          {t('auth.tagline')}
          <br />
          只留下文字与图片。
        </p>
        <div className="auth-rule" />
        <div className="auth-meta">
          <span>
            <i />
            文字与图片，极简对话
          </span>
          <span>
            <i />
            六位用户码，添加好友
          </span>
          <span>
            <i />
            {cloud ? '账号云端同步，多设备登录' : '账号仅保存在本机'}
          </span>
        </div>
      </div>

      {remembered.length > 0 && (
        <div className="remember-block">
          <p className="remember-title">
            {t('auth.remembered')}
            <span>{t('auth.rememberedTip')}</span>
          </p>
          <div className="remember-list">
            {remembered.map((item) => (
              <button
                key={item.userId}
                type="button"
                className="remember-row"
                disabled={pending === item.userId || !agreed}
                onClick={() => void enterAccount(item.userId)}
              >
                <Avatar name={item.name} size={40} />
                <span className="remember-info">
                  <b>{item.name}</b>
                  <span>@{item.username}</span>
                </span>
                <span className="remember-go">
                  {pending === item.userId ? '进入中…' : '免密登录'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {!hasAcceptedLegal() && (
        <ConsentBox checked={agreed} onChange={setAgreed} />
      )}

      <div className="auth-actions">
        <button type="button" className="btn" onClick={onLogin}>
          {t('auth.login')}
        </button>
        <button type="button" className="btn ghost" onClick={onRegister}>
          {t('auth.register')}
        </button>
        <p className="auth-note">
          {cloud
            ? '账号与聊天记录会同步到你的 Supabase 云服务器。'
            : '用户名与密码仅保存在本机浏览器，不会上传。'}
        </p>
      </div>
    </div>
  )
}

function FormHead({ title, sub, onBack }: { title: string; sub: string; onBack: () => void }) {
  return (
    <div className="form-head">
      <button type="button" className="back-btn" onClick={onBack} aria-label="返回">
        <IconBack size={19} />
      </button>
      <div>
        <h1 className="form-title">{title}</h1>
        <p className="form-sub">{sub}</p>
      </div>
    </div>
  )
}

function PasswordBox({
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  autoComplete: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="field-box">
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        maxLength={64}
      />
      <button
        type="button"
        className="eye-btn"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? '隐藏密码' : '显示密码'}
      >
        {visible ? <IconEyeOff size={18} /> : <IconEye size={18} />}
      </button>
    </div>
  )
}

function LoginForm({ onBack, onRegister }: { onBack: () => void; onRegister: () => void }) {
  const { login, backendMode } = useApp()
  const t = useT()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [agreed, setAgreed] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (loading) return
    setError('')
    if (!username.trim() || !password) {
      setError('请输入用户名与密码')
      return
    }
    if (!agreed) {
      setError('请先阅读并勾选同意隐私政策与用户使用协议')
      return
    }
    setLoading(true)
    try {
      await login(username, password)
      acceptLegal()
    } catch (err) {
      setError((err as Error).message)
      setLoading(false)
    }
  }

  return (
    <div className="auth">
      <Brand />
      <form className="form-body" onSubmit={submit}>
        <FormHead
          title="登录"
          sub={
            backendMode === 'supabase'
              ? '登录你的 Geosocia 账号。'
              : '使用本机已注册的账号继续。'
          }
          onBack={onBack}
        />

        <div className="field">
          <div className="field-label">
            <span>用户名</span>
          </div>
          <div className="field-box">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="输入用户名"
              autoComplete="username"
              maxLength={16}
            />
          </div>
        </div>

        <div className="field">
          <div className="field-label">
            <span>密码</span>
          </div>
          <PasswordBox
            value={password}
            onChange={setPassword}
            placeholder="输入密码"
            autoComplete="current-password"
          />
        </div>

        <ConsentBox checked={agreed} onChange={setAgreed} />

        {error && (
          <div className="form-error" role="alert">
            <IconLock size={14} />
            <span>{error}</span>
          </div>
        )}

        <button type="submit" className="btn submit" disabled={loading || !agreed}>
          {loading ? '登录中…' : '登录'}
        </button>

        <p className="form-foot">
          {t('auth.noAccount')}
          <button type="button" className="link-btn" onClick={onRegister}>
            {t('auth.registerShort')}
          </button>
        </p>
        <p className="form-foot">
          <button
            type="button"
            className="link-btn"
            onClick={() => notify('请联系管理员并提供用户码，由管理员协助重置密码')}
          >
            {t('auth.forget')}
          </button>
        </p>
      </form>
    </div>
  )
}

function RegisterForm({
  onBack,
  onLogin,
  onCreated,
}: {
  onBack: () => void
  onLogin: () => void
  onCreated: (user: User) => void
}) {
  const { createAccount, backendMode } = useApp()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const slots = remainingDeviceSlots()

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (loading) return
    setError('')
    if (!username.trim() || !password) {
      setError('请输入用户名与密码')
      return
    }
    if (!agreed) {
      setError('请先阅读并勾选同意隐私政策与用户使用协议')
      return
    }
    setLoading(true)
    try {
      const user = await createAccount(username, password)
      acceptLegal()
      onCreated(user)
    } catch (err) {
      setError((err as Error).message)
      setLoading(false)
    }
  }

  return (
    <div className="auth">
      <Brand />
      <form className="form-body" onSubmit={submit}>
        <FormHead
          title="创建账号"
          sub={
            backendMode === 'supabase'
              ? '只需用户名与密码，账号将同步到云端并分配专属用户码。'
              : '只需用户名与密码，注册后会分配专属用户码。'
          }
          onBack={onBack}
        />

        <div className="field">
          <div className="field-label">
            <span>用户名</span>
            <span>{username.length}/16</span>
          </div>
          <div className="field-box">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="2 - 16 个字符"
              autoComplete="username"
              maxLength={16}
            />
          </div>
        </div>

        <div className="field">
          <div className="field-label">
            <span>密码</span>
            <span>至少 4 位</span>
          </div>
          <PasswordBox
            value={password}
            onChange={setPassword}
            placeholder="设置密码"
            autoComplete="new-password"
          />
        </div>

        <div className="form-tip">
          <IconLock size={14} />
          <span>
            {backendMode === 'supabase'
              ? '密码由 Supabase Auth 加密存储，忘记后无法找回。'
              : '密码仅保存在本机，忘记后无法找回。'}
          </span>
        </div>

        {slots > 0 ? (
          <p className="auth-note">
            同一设备最多注册 {MAX_DEVICE_ACCOUNTS} 个账户 · 当前剩余 {slots} 个
          </p>
        ) : (
          <div className="form-error" role="alert">
            <IconLock size={14} />
            <span>当前设备已达到 {MAX_DEVICE_ACCOUNTS} 个账户上限，请直接登录已有账号。</span>
          </div>
        )}

        <ConsentBox checked={agreed} onChange={setAgreed} />

        {error && (
          <div className="form-error" role="alert">
            <IconLock size={14} />
            <span>{error}</span>
          </div>
        )}

        <button type="submit" className="btn submit" disabled={loading || slots === 0 || !agreed}>
          {loading ? '创建中…' : '注册并获取用户码'}
        </button>

        <p className="form-foot">
          已有账号？
          <button type="button" className="link-btn" onClick={onLogin}>
            返回登录
          </button>
        </p>
      </form>
    </div>
  )
}

function CodeReveal({ user }: { user: User }) {
  const { enter } = useApp()

  return (
    <div className="auth">
      <Brand />
      <div className="code-screen">
        <div className="code-check">
          <IconCheck size={22} />
        </div>
        <p className="eyebrow">ACCOUNT CREATED</p>
        <h1 className="form-title">注册成功</h1>
        <p className="form-sub">
          欢迎你，{user.name}。这是你的专属用户码，好友通过它添加你。
        </p>

        <div className="code-card">
          <span className="code-label">我的用户码</span>
          <div className="code-digits">{user.code}</div>
          <button
            type="button"
            className="copy-mini"
            onClick={async () => {
              const ok = await copyText(user.code)
              notify(ok ? '用户码已复制' : '复制失败')
            }}
          >
            <IconCopy size={13} />
            复制用户码
          </button>
        </div>

        <p className="auth-note">用户码为六位纯数字，且全站唯一，请妥善保存。</p>
      </div>
      <button type="button" className="btn" onClick={() => enter(user.id)}>
        进入 Geosocia
      </button>
    </div>
  )
}
