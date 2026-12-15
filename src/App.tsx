import { useEffect, useState } from 'react'
import { HomePage } from './components/HomePage'
import { LiveMode } from './components/LiveMode'
import { PlansPage } from './components/PlansPage'
import { LoadingDirector, ToastStack } from './components/Ui'
import { Workspace } from './components/Workspace'
import { initialDays } from './data'
import type { DayPlan, Screen, ToastMessage } from './types'
import './styles.css'

const STORAGE_KEY = 'trip-director-demo-v1'

function loadDays(): DayPlan[] {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored) return JSON.parse(stored) as DayPlan[]
  } catch {
    // A broken local demo state should never prevent the prototype from opening.
  }
  return initialDays
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')
  const [selectedPlan, setSelectedPlan] = useState('balanced')
  const [days, setDays] = useState<DayPlan[]>(loadDays)
  const [loading, setLoading] = useState(false)
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(days))
    } catch {
      // Storage may be disabled; in-memory interactions still work.
    }
  }, [days])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [screen])

  const notify = (title: string, detail?: string) => {
    const id = Date.now() + Math.random()
    setToasts((items) => [...items.slice(-2), { id, title, detail }])
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4200)
  }

  const generate = () => {
    setLoading(true)
    window.setTimeout(() => {
      setLoading(false)
      setScreen('plans')
    }, 1350)
  }

  return (
    <>
      {screen === 'home' && <HomePage onGenerate={generate} onOpenDemo={() => setScreen('workspace')} />}
      {screen === 'plans' && <PlansPage selectedPlan={selectedPlan} onSelect={setSelectedPlan} onEnter={() => setScreen('workspace')} onBack={() => setScreen('home')} />}
      {screen === 'workspace' && <Workspace days={days} setDays={setDays} onBack={() => setScreen('plans')} onLive={() => setScreen('live')} notify={notify} />}
      {screen === 'live' && <LiveMode days={days} setDays={setDays} onBack={() => setScreen('workspace')} notify={notify} />}
      {loading && <LoadingDirector />}
      <ToastStack toasts={toasts} />
    </>
  )
}
