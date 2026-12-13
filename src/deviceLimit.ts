const KEY = 'geosocia.device.accounts.v1'

/** 同一设备最多可注册的账户数量 */
export const MAX_DEVICE_ACCOUNTS = 3

function readIds(): string[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string')
  } catch {
    return []
  }
}

function writeIds(ids: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids))
  } catch {
    /* 存储不可用时忽略，不阻断注册 */
  }
}

export function remainingDeviceSlots(): number {
  return Math.max(0, MAX_DEVICE_ACCOUNTS - readIds().length)
}

export function assertDeviceCanRegister(): void {
  if (readIds().length >= MAX_DEVICE_ACCOUNTS) {
    throw new Error(`同一设备最多注册 ${MAX_DEVICE_ACCOUNTS} 个账户`)
  }
}

export function recordDeviceAccount(id: string): void {
  const ids = readIds()
  if (ids.includes(id)) return
  ids.push(id)
  writeIds(ids)
}

/** 本地模式首次启用限制时，把本机已有账号计入设备注册数 */
export function seedDeviceAccounts(ids: string[]): void {
  const current = readIds()
  let changed = false
  for (const id of ids) {
    if (!current.includes(id)) {
      current.push(id)
      changed = true
    }
  }
  if (changed) writeIds(current)
}
