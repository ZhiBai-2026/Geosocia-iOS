import { useState } from 'react'
import { AppProvider, useApp } from './state'
import { AuthScreen } from './screens/AuthScreen'
import { ChatsScreen } from './screens/ChatsScreen'
import { ContactsScreen } from './screens/ContactsScreen'
import { MeScreen } from './screens/MeScreen'
import { ChatRoom } from './screens/ChatRoom'
import { LocalAiScreen } from './screens/LocalAiScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { Toaster } from './components/ui'
import { IconChat, IconContacts, IconUser } from './icons'
import { countUnread, getIncomingRequests, getMyChats } from './db'
import { useT } from './i18n'

type Tab = 'chats' | 'contacts' | 'me'

function Root() {
  const { me, loading } = useApp()
  return (
    <div className="app">
      {loading ? (
        <BootScreen />
      ) : me ? (
        <MainShell />
      ) : (
        <AuthScreen />
      )}
      <Toaster />
    </div>
  )
}

function BootScreen() {
  return (
    <div className="boot" role="status" aria-live="polite">
      <span className="brand-mark">
        <IconChat size={18} />
      </span>
      <p className="boot-name">Geosocia</p>
      <span className="boot-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </div>
  )
}

function MainShell() {
  const [tab, setTab] = useState<Tab>('chats')
  const [chatId, setChatId] = useState<string | null>(null)
  const [localAi, setLocalAi] = useState(false)
  const [settings, setSettings] = useState(false)

  function openChat(id: string) {
    setLocalAi(false)
    setSettings(false)
    setTab('chats')
    setChatId(id)
  }

  return (
    <>
      <div className="app-body">
        {chatId ? (
          <ChatRoom key={chatId} chatId={chatId} onBack={() => setChatId(null)} />
        ) : localAi ? (
          <LocalAiScreen onBack={() => setLocalAi(false)} />
        ) : settings ? (
          <SettingsScreen onBack={() => setSettings(false)} />
        ) : tab === 'chats' ? (
          <ChatsScreen onOpenChat={openChat} onGoContacts={() => setTab('contacts')} />
        ) : tab === 'contacts' ? (
          <ContactsScreen onOpenChat={openChat} />
        ) : (
          <MeScreen
            onOpenLocalAi={() => setLocalAi(true)}
            onOpenSettings={() => setSettings(true)}
          />
        )}
      </div>
      {!chatId && !localAi && !settings && <TabBar tab={tab} onChange={setTab} />}
    </>
  )
}

function TabBar({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  const { db, me } = useApp()
  const t = useT()
  const unread = me
    ? getMyChats(db, me.id).reduce((sum, chat) => sum + countUnread(db, me.id, chat.id), 0)
    : 0
  const incomingRequests = me ? getIncomingRequests(db, me.id).length : 0

  const items: Array<{ key: Tab; label: string; icon: typeof IconChat }> = [
    { key: 'chats', label: t('nav.chats'), icon: IconChat },
    { key: 'contacts', label: t('nav.contacts'), icon: IconContacts },
    { key: 'me', label: t('nav.me'), icon: IconUser },
  ]

  return (
    <nav className="tabbar" aria-label="主导航">
      {items.map((item) => {
        const Icon = item.icon
        const active = tab === item.key
        return (
          <button
            key={item.key}
            type="button"
            className={`tab${active ? ' active' : ''}`}
            onClick={() => onChange(item.key)}
            aria-current={active ? 'page' : undefined}
          >
            <span className="tab-icon">
              <Icon size={23} />
              {item.key === 'chats' && unread > 0 && <i className="tab-unread" />}
              {item.key === 'contacts' && incomingRequests > 0 && <i className="tab-unread" />}
            </span>
            <span>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

export default function App() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  )
}
