import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { WllamaChatMessage } from '@wllama/wllama'
import { MODELS, formatSize, getModel, modelUrls, type LocalModel } from '../localAi/models'
import {
  canStoreModels,
  deleteModel,
  downloadModel,
  loadHistory,
  modelBlob,
  modelBytes,
  pruneModels,
  saveHistory,
  storageUsage,
  type ChatTurn,
} from '../localAi/store'
import { chatCompletion, loadLocalModel, loadedModelId, unloadLocalModel } from '../localAi/engine'
import { notify } from '../toast'
import { IconBack, IconSend, IconSpark, IconStop, IconTrash } from '../icons'

const ACTIVE_KEY = 'geosocia.localai.active'
const SYSTEM_PROMPT =
  '你是 Geosocia 内置的本地 AI 助手，运行在用户手机本地。回答用简体中文，简洁自然，通常不超过 150 字；不确定的内容直接说明。'

type DlState = { id: string; received: number; total: number } | null

export function LocalAiScreen({ onBack }: { onBack: () => void }) {
  const [bytes, setBytes] = useState<Record<string, number | null>>({})
  const [dl, setDl] = useState<DlState>(null)
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))
  const [phase, setPhase] = useState<string | null>(null)
  const [view, setView] = useState<'list' | 'chat'>('list')
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null)
  const dlAbort = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    await pruneModels(MODELS.map((m) => m.id))
    const next: Record<string, number | null> = {}
    for (const m of MODELS) next[m.id] = await modelBytes(m.id)
    setBytes(next)
    setUsage(await storageUsage())
  }, [])

  useEffect(() => {
    void refresh()
    return () => {
      dlAbort.current?.abort()
    }
  }, [refresh])

  const active = activeId ? getModel(activeId) : undefined

  async function handleDownload(m: LocalModel) {
    if (dl) return
    if (!canStoreModels()) {
      notify('当前环境不支持本地模型缓存')
      return
    }
    const ctrl = new AbortController()
    dlAbort.current = ctrl
    setDl({ id: m.id, received: 0, total: m.sizeMB * 1024 * 1024 })
    try {
      await downloadModel(
        m.id,
        modelUrls(m),
        (p) => setDl({ id: m.id, received: p.received, total: p.total || m.sizeMB * 1024 * 1024 }),
        ctrl.signal,
      )
      await refresh()
      notify(`已下载 ${m.name}`)
    } catch (err) {
      if ((err as Error).name === 'AbortError') notify('已取消下载')
      else notify((err as Error).message || '下载失败，请检查网络')
    } finally {
      dlAbort.current = null
      setDl(null)
    }
  }

  async function handleDelete(m: LocalModel) {
    if (dl) return
    try {
      if (loadedModelId() === m.id) await unloadLocalModel()
      await deleteModel(m.id)
      if (activeId === m.id) {
        localStorage.removeItem(ACTIVE_KEY)
        setActiveId(null)
      }
      await refresh()
      notify(`已删除 ${m.name}`)
    } catch (err) {
      notify((err as Error).message || '删除失败')
    }
  }

  async function startChat(m: LocalModel) {
    if (loadedModelId() === m.id) {
      setActiveId(m.id)
      localStorage.setItem(ACTIVE_KEY, m.id)
      setView('chat')
      return
    }
    setPhase('正在读取模型文件')
    try {
      const blob = await modelBlob(m.id)
      if (!blob) throw new Error('模型文件不存在，请重新下载')
      await loadLocalModel(m.id, blob, m.nCtx, setPhase)
      setActiveId(m.id)
      localStorage.setItem(ACTIVE_KEY, m.id)
      setView('chat')
    } catch (err) {
      const msg = (err as Error).message || '模型加载失败'
      notify(
        /memory|alloc|Aborted|RuntimeError/i.test(msg)
          ? '内存不足，加载失败。建议改用 0.5B 模型，或关闭其他应用后重试。'
          : msg,
      )
    } finally {
      setPhase(null)
    }
  }

  if (view === 'chat' && active) {
    return <ChatPanel model={active} onBack={() => setView('list')} />
  }

  const totalBytes = Object.values(bytes).reduce<number>((sum, b) => sum + (b ?? 0), 0)

  return (
    <section className="screen lai">
      <header className="screen-head">
        <button type="button" className="round-btn" onClick={onBack} aria-label="返回">
          <IconBack size={18} />
        </button>
        <h1 className="screen-title">本地 AI</h1>
        <span className="lai-head-tag">v1.3.0</span>
      </header>

      <div className="scroll">
        <div className="lai-intro">
          <span className="lai-intro-icon">
            <IconSpark size={20} />
          </span>
          <div>
            <p className="lai-intro-title">模型在你手机上运行</p>
            <p className="lai-intro-desc">
              只内置一个轻量模型（约 338MB），下载后可在无网络状态下对话，内容不会上传服务器。
              首次加载需要几十秒，建议在 WiFi 下下载。
            </p>
          </div>
        </div>

        <p className="lai-section-title">可用模型</p>

        {MODELS.map((m) => {
          const have = bytes[m.id] ?? null
          const downloading = dl?.id === m.id
          const pct = downloading && dl.total > 0 ? Math.min(100, (dl.received / dl.total) * 100) : 0
          return (
            <div className={`lai-card${have ? ' done' : ''}`} key={m.id}>
              <div className="lai-card-top">
                <div className="lai-card-name">
                  {m.name}
                  {m.recommended && <i className="lai-badge">推荐</i>}
                  {activeId === m.id && have && <i className="lai-badge dark">使用中</i>}
                </div>
                <p className="lai-card-sub">
                  {m.family} · {m.quant} · {formatSize(m.sizeMB)}
                </p>
                <p className="lai-card-desc">{m.desc}</p>
                <div className="lai-tags">
                  {m.tags.map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>
              </div>

              {downloading ? (
                <div className="lai-dl">
                  <div className="lai-dl-bar">
                    <i style={{ width: `${pct.toFixed(1)}%` }} />
                  </div>
                  <div className="lai-dl-row">
                    <span>
                      {formatSize(Math.round(dl.received / 1024 / 1024))} / {formatSize(m.sizeMB)}
                      {dl.total > 0 ? ` · ${pct.toFixed(0)}%` : ''}
                    </span>
                    <button type="button" className="btn btn-sm ghost" onClick={() => dlAbort.current?.abort()}>
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div className="lai-card-actions">
                  {have ? (
                    <>
                      <button type="button" className="btn btn-sm" onClick={() => void startChat(m)}>
                        开始聊天
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm ghost lai-icon-btn"
                        onClick={() => void handleDelete(m)}
                        aria-label={`删除 ${m.name}`}
                      >
                        <IconTrash size={16} />
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-sm soft" onClick={() => void handleDownload(m)}>
                      下载模型
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}

        <p className="lai-foot">
          {totalBytes > 0 ? `已占用 ${formatSize(Math.round(totalBytes / 1024 / 1024))}` : '尚未下载模型'}
          {usage && usage.quota > 0
            ? ` · 本机可用存储约 ${formatSize(Math.round(Math.max(0, usage.quota - usage.usage) / 1024 / 1024))}`
            : ''}
        </p>
        <p className="lai-foot weak">
          模型来自 HuggingFace，默认走国内镜像。推理基于 llama.cpp（WASM），速度取决于手机性能。
        </p>
      </div>

      {phase && (
        <div className="lai-overlay" role="status">
          <span className="lai-spinner" />
          <p>{phase}</p>
          <span className="lai-overlay-tip">首次加载较慢，请勿退出</span>
        </div>
      )}
    </section>
  )
}

function ChatPanel({ model, onBack }: { model: LocalModel; onBack: () => void }) {
  const [turns, setTurns] = useState<ChatTurn[]>(() => loadHistory(model.id))
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const listRef = useRef<HTMLDivElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    setTurns(loadHistory(model.id))
  }, [model.id])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns])

  useEffect(() => {
    return () => abortRef.current?.abort()
  }, [])

  const examples = useMemo(
    () => ['用三句话解释什么是潮汐', '帮我想一条周末爬山的文案', '番茄炒蛋怎么做'],
    [],
  )

  async function send(text: string) {
    const q = text.trim()
    if (!q || streaming) return
    setInput('')
    const base: ChatTurn[] = [...turns, { role: 'user', content: q }, { role: 'assistant', content: '' }]
    setTurns(base)
    setStreaming(true)
    const ctrl = new AbortController()
    abortRef.current = ctrl

    const history: WllamaChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...base.slice(0, -1).slice(-12).map((t) => ({ role: t.role, content: t.content })),
    ]

    let latest = ''
    try {
      latest = await chatCompletion(
        history,
        (partial) => {
          latest = partial
          setTurns((prev) => {
            const copy = prev.slice()
            copy[copy.length - 1] = { role: 'assistant', content: partial }
            return copy
          })
        },
        ctrl.signal,
      )
    } catch (err) {
      const aborted = (err as Error).name === 'AbortError' || /abort/i.test((err as Error).message)
      if (!aborted) notify((err as Error).message || '生成失败')
      latest = latest || (aborted ? '（已停止生成）' : '（生成失败）')
    } finally {
      setTurns((prev) => {
        const copy = prev.slice()
        const last = copy[copy.length - 1]
        copy[copy.length - 1] = { role: 'assistant', content: latest || last.content }
        saveHistory(model.id, copy)
        return copy
      })
      setStreaming(false)
      abortRef.current = null
    }
  }

  function clearHistory() {
    saveHistory(model.id, [])
    setTurns([])
    notify('已清空对话')
  }

  return (
    <section className="screen lai-chat">
      <header className="screen-head lai-chat-head">
        <button type="button" className="round-btn" onClick={onBack} aria-label="返回模型列表">
          <IconBack size={18} />
        </button>
        <div className="lai-chat-title">
          <h1 className="screen-title">{model.name}</h1>
          <span>本地推理 · {model.quant}</span>
        </div>
        <button type="button" className="round-btn" onClick={clearHistory} aria-label="清空对话">
          <IconTrash size={17} />
        </button>
      </header>

      <div className="lai-msgs" ref={listRef}>
        {turns.length === 0 && (
          <div className="lai-empty">
            <span className="lai-empty-icon">
              <IconSpark size={22} />
            </span>
            <p className="lai-empty-title">和 {model.name} 聊聊</p>
            <p className="lai-empty-desc">全部在本机运行，断网也能用。</p>
            <div className="lai-examples">
              {examples.map((ex) => (
                <button key={ex} type="button" onClick={() => void send(ex)}>
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`lai-msg${t.role === 'user' ? ' mine' : ''}`}>
            <div className="lai-bubble">{t.content || (streaming ? '…' : '')}</div>
          </div>
        ))}
      </div>

      <div className="lai-composer">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void send(input)
          }}
          placeholder={streaming ? '正在生成…' : '问点什么'}
          disabled={streaming}
        />
        {streaming ? (
          <button
            type="button"
            className="lai-send stop"
            onClick={() => abortRef.current?.abort()}
            aria-label="停止生成"
          >
            <IconStop size={18} />
          </button>
        ) : (
          <button
            type="button"
            className="lai-send"
            onClick={() => void send(input)}
            disabled={!input.trim()}
            aria-label="发送"
          >
            <IconSend size={18} />
          </button>
        )}
      </div>
    </section>
  )
}
