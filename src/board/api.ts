import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const boardClient: SupabaseClient | null =
  url && anonKey ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } }) : null

function client(): SupabaseClient {
  if (!boardClient) throw new Error('尚未配置 Supabase，请先设置环境变量')
  return boardClient
}

export interface Viewer {
  id: string
  username: string
  name: string
  isAdmin: boolean
}

export interface Board {
  id: string
  title: string
  content: string
  authorName: string
  createdAt: string
}

export interface BoardComment {
  id: string
  content: string
  authorName: string
  isAdmin: boolean
  createdAt: string
}

interface ProfileJoin {
  name: string
  username: string
  is_admin: boolean
}

interface BoardRow {
  id: string
  title: string
  content: string
  created_at: string
  author: ProfileJoin | ProfileJoin[] | null
}

interface CommentRow {
  id: string
  content: string
  created_at: string
  author: ProfileJoin | ProfileJoin[] | null
}

const BOARD_SELECT = 'id,title,content,created_at,author:profiles!boards_author_id_fkey(name,username,is_admin)'
const COMMENT_SELECT = 'id,content,created_at,author:profiles!board_comments_author_id_fkey(name,username,is_admin)'

function one<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value
}

function toBoard(row: BoardRow): Board {
  const author = one(row.author)
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    authorName: author?.name || author?.username || '官方',
    createdAt: row.created_at,
  }
}

function toComment(row: CommentRow): BoardComment {
  const author = one(row.author)
  return {
    id: row.id,
    content: row.content,
    authorName: author?.name || author?.username || '用户',
    isAdmin: author?.is_admin === true,
    createdAt: row.created_at,
  }
}

/** 与主应用一致：用户名编码为合成邮箱，共用同一套 Supabase Auth 账号。 */
function authEmail(username: string): string {
  const hex = Array.from(new TextEncoder().encode(username.trim().toLowerCase()))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  return `u${hex}@geosocia.local`
}

export async function currentViewer(): Promise<Viewer | null> {
  const { data, error } = await client().auth.getSession()
  if (error) throw new Error(error.message)
  const userId = data.session?.user.id
  if (!userId) return null
  return viewerById(userId)
}

async function viewerById(id: string): Promise<Viewer> {
  const { data, error } = await client()
    .from('profiles')
    .select('id,username,name,is_admin')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error('账号资料缺失，请先在 Geosocia 中登录')
  return { id: data.id, username: data.username, name: data.name, isAdmin: data.is_admin === true }
}

export async function signIn(username: string, password: string): Promise<Viewer> {
  const { data, error } = await client().auth.signInWithPassword({
    email: authEmail(username),
    password,
  })
  if (error || !data.user) throw new Error('用户名或密码错误')
  return viewerById(data.user.id)
}

export async function signOut(): Promise<void> {
  const { error } = await client().auth.signOut()
  if (error) throw new Error(error.message)
}

export async function listBoards(): Promise<Board[]> {
  const { data, error } = await client()
    .from('boards')
    .select(BOARD_SELECT)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as BoardRow[]).map(toBoard)
}

export async function loadBoard(id: string): Promise<{ board: Board; comments: BoardComment[] } | null> {
  const [boardResult, commentsResult] = await Promise.all([
    client().from('boards').select(BOARD_SELECT).eq('id', id).maybeSingle(),
    client()
      .from('board_comments')
      .select(COMMENT_SELECT)
      .eq('board_id', id)
      .order('created_at', { ascending: true }),
  ])
  if (boardResult.error) throw new Error(boardResult.error.message)
  if (commentsResult.error) throw new Error(commentsResult.error.message)
  if (!boardResult.data) return null
  return {
    board: toBoard(boardResult.data as unknown as BoardRow),
    comments: ((commentsResult.data ?? []) as unknown as CommentRow[]).map(toComment),
  }
}

export async function publishBoard(title: string, content: string, authorId: string): Promise<void> {
  const { error } = await client().from('boards').insert({
    title: title.trim(),
    content: content.trim(),
    author_id: authorId,
  })
  if (error) throw new Error(error.message)
}

export async function publishComment(boardId: string, content: string, authorId: string): Promise<void> {
  const { error } = await client().from('board_comments').insert({
    board_id: boardId,
    content: content.trim(),
    author_id: authorId,
  })
  if (error) throw new Error(error.message)
}
