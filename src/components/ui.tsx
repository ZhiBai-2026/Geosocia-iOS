import { useEffect, useState, type ReactNode } from 'react'
import { IconChat, IconClose, IconCopy } from '../icons'
import { copyText, cx, initialOf } from '../utils'
import { notify, subscribeToast } from '../toast'
import { PRIVACY_POLICY, USER_AGREEMENT } from '../legal'

export function Avatar({
  name,
  src,
  size = 48,
  variant = 'light',
  className,
}: {
  name: string
  /** 自定义头像（图片 URL / dataURL） */
  src?: string
  size?: number
  variant?: 'light' | 'dark'
  className?: string
}) {
  if (src) {
    return (
      <img
        className={cx('avatar', 'avatar-img', variant === 'dark' && 'dark', className)}
        src={src}
        alt=""
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    )
  }
  return (
    <div
      className={cx('avatar', variant === 'dark' && 'dark', className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden="true"
    >
      {initialOf(name)}
    </div>
  )
}

export function GroupAvatar({ size = 48, src }: { size?: number; src?: string }) {
  const radius = Math.round(size * 0.3)
  if (src) {
    return (
      <img
        className="group-avatar-img"
        src={src}
        alt=""
        style={{ width: size, height: size, borderRadius: radius }}
        aria-hidden="true"
      />
    )
  }
  return (
    <div
      className="group-avatar"
      style={{ width: size, height: size, borderRadius: radius }}
      aria-hidden="true"
    >
      <IconChat size={Math.round(size * 0.46)} />
    </div>
  )
}

/** 隐私政策 / 用户协议弹层，登录与注册前的强制同意入口 */
export function LegalDocSheet({
  open,
  kind,
  onClose,
}: {
  open: boolean
  kind: 'privacy' | 'agreement' | null
  onClose: () => void
}) {
  const sections = kind === 'agreement' ? USER_AGREEMENT : PRIVACY_POLICY
  return (
    <Sheet
      open={open}
      title={kind === 'agreement' ? '用户使用协议' : '隐私政策'}
      onClose={onClose}
    >
      <div className="legal-body">
        {sections.map((section) => (
          <section key={section.title} className="legal-section">
            <h3>{section.title}</h3>
            {section.paragraphs.map((p, index) => (
              <p key={index} className="legal-p">
                {p}
              </p>
            ))}
          </section>
        ))}
        <p className="legal-sign">由知白 Knowwhite 制作</p>
      </div>
    </Sheet>
  )
}

export function Toaster() {
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let timer: number | undefined
    const unsubscribe = subscribeToast((msg) => {
      setMessage(msg)
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => setMessage(null), 2200)
    })
    return () => {
      unsubscribe()
      if (timer) window.clearTimeout(timer)
    }
  }, [])

  if (!message) return null
  return (
    <div className="toast" role="status" aria-live="polite">
      {message}
    </div>
  )
}

export function Sheet({
  open,
  title,
  onClose,
  children,
  className,
}: {
  open: boolean
  title?: string
  onClose: () => void
  children: ReactNode
  className?: string
}) {
  if (!open) return null
  return (
    <div className="overlay" onClick={onClose}>
      <div
        className={cx('sheet', className)}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? '弹层'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        {title && (
          <div className="sheet-head">
            <h2>{title}</h2>
            <button type="button" className="icon-btn round-ghost" onClick={onClose} aria-label="关闭">
              <IconClose size={17} />
            </button>
          </div>
        )}
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  actions,
}: {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children?: ReactNode
  actions?: ReactNode
}) {
  if (!open) return null
  return (
    <div className="overlay center" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{title}</h2>
        {description && <p>{description}</p>}
        {children}
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  )
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmText = '确认',
  danger,
  onCancel,
  onConfirm,
}: {
  open: boolean
  title: string
  description?: string
  confirmText?: string
  danger?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Modal
      open={open}
      title={title}
      description={description}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="btn ghost" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className={cx('btn', danger && 'danger-solid')}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </>
      }
    />
  )
}

export function CodeChip({ code }: { code: string }) {
  return (
    <button
      type="button"
      className="copy-mini"
      onClick={async () => {
        const ok = await copyText(code)
        notify(ok ? '用户码已复制' : '复制失败，请手动选择')
      }}
      aria-label={`复制用户码 ${code}`}
    >
      <IconCopy size={13} />
      {code}
    </button>
  )
}
