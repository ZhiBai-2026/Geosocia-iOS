import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  boardClient,
  currentViewer,
  listBoards,
  loadBoard,
  publishBoard,
  publishComment,
  signIn,
  signOut,
  type Board,
  type BoardComment,
  type Viewer,
} from './api'

const APP_URL = 'https://geosocia.us.ci/geosociaweb/'
const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dateFormatter.format(date)
}

export default function BoardApp() {
  const [viewer, setViewer] = useState<Viewer | null>(null)
  const [ready, setReady] = useState(false)
  const [authError, setAuthError] = useState('')
  const [loginOpen, setLoginOpen] = useState(false)
  const [boardId, setBoardId] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('id'),
  )

  useEffect(() => {
    if (!boardClient) {
      setReady(true)
      return
    }
    currentViewer()
      .then(setViewer)
      .catch((err: Error) => setAuthError(err.message))
      .finally(() => setReady(true))
  }, [])

  useEffect(() => {
    const onPopState = () => setBoardId(new URLSearchParams(window.location.search).get('id'))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((id: string | null) => {
    const url = id ? `${window.location.pathname}?id=${encodeURIComponent(id)}` : window.location.pathname
    window.history.pushState({}, '', url)
    setBoardId(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  async function logout() {
    setAuthError('')
    try {
      await signOut()
      setViewer(null)
    } catch (err) {
      setAuthError((err as Error).message)
    }
  }

  return (
    <div className="board-app">
      <header className="board-nav">
        <div className="board-nav-inner">
          <button className="board-brand" type="button" onClick={() => navigate(null)} aria-label="公告板首页">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="2.5" y="2.5" width="19" height="19" rx="5.6" fill="currentColor" />
              <path d="M7.4 7.9h9.2v6.4H10l-2.6 2.4v-2.4z" fill="none" stroke="white" strokeWidth="1.5" />
            </svg>
            <span>Geosocia</span>
            <i>公告板</i>
          </button>
          <nav className="board-nav-links" aria-label="页面导航">
            <a href="/">官网首页</a>
            <a href={APP_URL}>打开应用</a>
          </nav>
          <div className="board-account">
            {viewer ? (
              <>
                <span className="board-user" title={viewer.username}>
                  {viewer.name || viewer.username}
                  {viewer.isAdmin && <i>ADMIN</i>}
                </span>
                <button type="button" className="board-text-btn" onClick={() => void logout()}>
                  退出
                </button>
              </>
            ) : (
              <button type="button" className="board-login-btn" onClick={() => setLoginOpen(true)}>
                登录
              </button>
            )}
          </div>
        </div>
      </header>

      {authError && <div className="board-global-error">{authError}</div>}

      <main className="board-main">
        {!boardClient ? (
          <StateCard title="尚未配置 Supabase" text="请在构建前配置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY。" />
        ) : !ready ? (
          <Loading text="正在读取登录状态" />
        ) : boardId ? (
          <DetailView
            key={boardId}
            id={boardId}
            viewer={viewer}
            onBack={() => navigate(null)}
            onLogin={() => setLoginOpen(true)}
          />
        ) : (
          <ListView viewer={viewer} onOpen={navigate} />
        )}
      </main>

      <footer className="board-footer">
        <span>GEOSOCIA OFFICIAL BOARD</span>
        <span>由知白 Knowwhite 制作</span>
      </footer>

      {loginOpen && (
        <LoginDialog
          onClose={() => setLoginOpen(false)}
          onSuccess={(user) => {
            setViewer(user)
            setLoginOpen(false)
            setAuthError('')
          }}
        />
      )}
    </div>
  )
}

function ListView({ viewer, onOpen }: { viewer: Viewer | null; onOpen: (id: string) => void }) {
  const [boards, setBoards] = useState<Board[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [composeOpen, setComposeOpen] = useState(false)

  const refresh = useCallback(async () => {
    setError('')
    try {
      setBoards(await listBoards())
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <>
      <div className="board-hero">
        <div>
          <span className="board-eyebrow">OFFICIAL ANNOUNCEMENTS</span>
          <h1>官方公告</h1>
          <p>版本更新、功能变动与维护通知，都会在这里发布。</p>
        </div>
        {viewer?.isAdmin && (
          <button type="button" className="board-primary" onClick={() => setComposeOpen((open) => !open)}>
            {composeOpen ? '收起' : '＋ 发布新公告'}
          </button>
        )}
      </div>

      {viewer?.isAdmin && composeOpen && (
        <PublishForm
          onCancel={() => setComposeOpen(false)}
          onPublished={async () => {
            setComposeOpen(false)
            setLoading(true)
            await refresh()
          }}
          authorId={viewer.id}
        />
      )}

      {loading ? (
        <Loading text="正在读取公告" />
      ) : error ? (
        <ErrorCard message={error} onRetry={() => void refresh()} />
      ) : boards.length === 0 ? (
        <StateCard title="还没有公告" text={viewer?.isAdmin ? '点击上方「发布新公告」写下第一条。' : '官方发布公告后会显示在这里。'} />
      ) : (
        <div className="board-list">
          {boards.map((board) => (
            <a
              className="board-card"
              href={`?id=${encodeURIComponent(board.id)}`}
              key={board.id}
              onClick={(event) => {
                event.preventDefault()
                onOpen(board.id)
              }}
            >
              <div className="board-card-meta">
                <span>{formatDate(board.createdAt)}</span>
                <span>{board.authorName}</span>
              </div>
              <h2>{board.title}</h2>
              <p>{board.content.replace(/\s+/g, ' ').slice(0, 120) || '查看公告详情'}</p>
              <span className="board-read">阅读全文 <i>→</i></span>
            </a>
          ))}
        </div>
      )}
    </>
  )
}

function PublishForm({
  authorId,
  onCancel,
  onPublished,
}: {
  authorId: string
  onCancel: () => void
  onPublished: () => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !content.trim()) {
      setError('请填写标题与正文')
      return
    }
    setBusy(true)
    setError('')
    try {
      await publishBoard(title, content, authorId)
      await onPublished()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="board-compose" onSubmit={submit}>
      <div className="board-compose-head">
        <h2>发布新公告</h2>
        <span>仅管理员可见</span>
      </div>
      <label>
        <span>标题</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} placeholder="输入公告标题" autoFocus />
      </label>
      <label>
        <span>正文</span>
        <textarea value={content} onChange={(event) => setContent(event.target.value)} maxLength={20000} rows={8} placeholder="支持换行，最多 20000 字" />
      </label>
      {error && <p className="board-form-error">{error}</p>}
      <div className="board-form-actions">
        <button type="button" className="board-secondary" onClick={onCancel} disabled={busy}>取消</button>
        <button type="submit" className="board-primary" disabled={busy}>{busy ? '发布中…' : '发布公告'}</button>
      </div>
    </form>
  )
}

function DetailView({
  id,
  viewer,
  onBack,
  onLogin,
}: {
  id: string
  viewer: Viewer | null
  onBack: () => void
  onLogin: () => void
}) {
  const [data, setData] = useState<{ board: Board; comments: BoardComment[] } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    setError('')
    try {
      setData(await loadBoard(id))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (loading) return <Loading text="正在打开公告" />
  if (error) return <ErrorCard message={error} onRetry={() => void refresh()} />
  if (!data) {
    return <StateCard title="公告不存在" text="它可能已被删除，或链接不完整。" action={<button className="board-primary" type="button" onClick={onBack}>返回公告列表</button>} />
  }

  return (
    <article className="board-detail">
      <button type="button" className="board-back" onClick={onBack}>← 返回公告列表</button>
      <header className="board-detail-head">
        <span className="board-eyebrow">OFFICIAL NOTICE</span>
        <h1>{data.board.title}</h1>
        <p>{data.board.authorName} · {formatDate(data.board.createdAt)}</p>
      </header>
      <div className="board-content">{data.board.content}</div>

      <section className="board-comments" aria-labelledby="comments-title">
        <div className="board-comments-head">
          <h2 id="comments-title">评论</h2>
          <span>{data.comments.length} 条</span>
        </div>

        {viewer ? (
          <CommentForm
            boardId={id}
            authorId={viewer.id}
            onPublished={async () => {
              setData(await loadBoard(id))
            }}
          />
        ) : (
          <div className="board-login-prompt">
            <div><b>登录后参与讨论</b><span>使用你的 Geosocia 账号即可发表评论。</span></div>
            <button type="button" className="board-primary" onClick={onLogin}>登录评论</button>
          </div>
        )}

        <div className="board-comment-list">
          {data.comments.length === 0 ? (
            <p className="board-no-comments">还没有评论，来坐第一排。</p>
          ) : (
            data.comments.map((comment) => (
              <div className="board-comment" key={comment.id}>
                <span className="board-avatar">{comment.authorName.slice(0, 1).toUpperCase()}</span>
                <div>
                  <div className="board-comment-meta">
                    <b>{comment.authorName}</b>
                    {comment.isAdmin && <i>官方</i>}
                    <time>{formatDate(comment.createdAt)}</time>
                  </div>
                  <p>{comment.content}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </article>
  )
}

function CommentForm({ boardId, authorId, onPublished }: { boardId: string; authorId: string; onPublished: () => Promise<void> }) {
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!content.trim()) return
    setBusy(true)
    setError('')
    try {
      await publishComment(boardId, content, authorId)
      setContent('')
      await onPublished()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="board-comment-form" onSubmit={submit}>
      <textarea value={content} onChange={(event) => setContent(event.target.value)} maxLength={2000} rows={4} placeholder="写下你的看法…" />
      <div>
        <span>{content.length}/2000</span>
        <button className="board-primary" type="submit" disabled={busy || !content.trim()}>{busy ? '发表中…' : '发表评论'}</button>
      </div>
      {error && <p className="board-form-error">{error}</p>}
    </form>
  )
}

function LoginDialog({ onClose, onSuccess }: { onClose: () => void; onSuccess: (viewer: Viewer) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!username.trim() || !password) {
      setError('请输入用户名与密码')
      return
    }
    setBusy(true)
    setError('')
    try {
      onSuccess(await signIn(username, password))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="board-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <form className="board-login" role="dialog" aria-modal="true" aria-labelledby="login-title" onSubmit={submit}>
        <button className="board-modal-close" type="button" onClick={onClose} aria-label="关闭">×</button>
        <span className="board-eyebrow">GEOSOCIA ACCOUNT</span>
        <h2 id="login-title">登录 Geosocia</h2>
        <p>与网页版、Android 客户端共用账号。</p>
        <label><span>用户名</span><input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoFocus /></label>
        <label><span>密码</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label>
        {error && <p className="board-form-error">{error}</p>}
        <button className="board-primary board-login-submit" type="submit" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
        <a className="board-register" href={APP_URL}>还没有账号？打开 Geosocia 注册</a>
      </form>
    </div>
  )
}

function Loading({ text }: { text: string }) {
  return <div className="board-state" role="status"><i className="board-spinner" /><span>{text}</span></div>
}

function StateCard({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <div className="board-state"><span className="board-state-mark">G</span><h2>{title}</h2><p>{text}</p>{action}</div>
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="board-state"><span className="board-state-mark">!</span><h2>加载失败</h2><p>{message}</p><button className="board-primary" type="button" onClick={onRetry}>重试</button></div>
}
