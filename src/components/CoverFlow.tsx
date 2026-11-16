import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, UIEvent } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, RotateCw } from 'lucide-react'
import type { Holding } from '../domain/domain'
import { money } from '../domain/domain'
import { CardArt, ColorPips, PriceLine, QuoteNote } from './components'

// Slides further than this from the centered card render a lightweight placeholder.
export const COVER_FLOW_WINDOW = 10
// Slides further than this are not rendered; track padding preserves the full scroll length.
export const COVER_FLOW_RENDER_WINDOW = 30

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function CardBack({ holding, onFlipBack }: { holding: Holding; onFlipBack: () => void }) {
  const { card } = holding
  const details = card.catalog?.details
  const artists = [...new Set(card.catalog?.faces.map(face => face.artist).filter(Boolean))]
  const facts = [card.type || 'Type unknown', card.manaValue === null ? null : `MV ${card.manaValue}`, card.rarity].filter(Boolean).join(' · ')
  return <div className="cf-back-content">
    <h3>{card.name}</h3>
    <p className="cf-facts">{facts}</p>
    <ColorPips card={card} />
    <p className="cf-printing">{details?.setName ?? holding.set.toUpperCase()} #{holding.collectorNumber} · {holding.finish} · {holding.language} · {holding.quantity} owned{details?.releasedAt ? ` · ${details.releasedAt}` : ''}</p>
    <PriceLine holding={holding} />
    <div className="cf-optional">
      {details ? details.faces.map(face => <section key={face.name} className="cf-face-text" aria-label={face.name}>
        {details.faces.length > 1 && <h4>{face.name}{face.manaCost ? ` ${face.manaCost}` : ''}</h4>}
        {details.faces.length === 1 && face.manaCost && <p className="cf-mana">{face.manaCost}</p>}
        {details.faces.length > 1 && face.typeLine && <p className="cf-facts">{face.typeLine}</p>}
        {face.oracleText && <p className="cf-oracle">{face.oracleText}</p>}
        {(face.power !== null || face.loyalty !== null) && <p className="cf-facts">{face.loyalty !== null ? `Loyalty ${face.loyalty}` : `${face.power}/${face.toughness ?? '?'}`}</p>}
        {face.flavorText && <p className="cf-flavor">{face.flavorText}</p>}
      </section>) : card.rules && <p className="cf-oracle">{card.rules}</p>}
      <QuoteNote holding={holding} />
      {card.catalog && <p className="art-credit">Art: {artists.join(', ') || 'artist unavailable'} · Scryfall / © Wizards of the Coast</p>}
    </div>
    <div className="cf-back-actions">
      <button type="button" className="button ghost cf-back-button" onClick={onFlipBack}>Flip back</button>
      <Link className="text-link" to={`/cards/${holding.id}`} target="_blank" rel="noopener">Full details</Link>
      {card.catalog?.sourceUrl && <a className="text-link" href={card.catalog.sourceUrl} target="_blank" rel="noopener noreferrer">View on Scryfall</a>}
    </div>
  </div>
}

export function CoverFlow({ rows, initialIndex = 0, onActiveChange }: {
  rows: Holding[]; initialIndex?: number; onActiveChange?: (index: number) => void
}) {
  const [active, setActive] = useState(initialIndex)
  const [flippedId, setFlippedId] = useState<string | null>(null)
  const [reverseId, setReverseId] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const slides = useRef<(HTMLLIElement | null)[]>([])
  const pendingFocus = useRef<'front' | 'back' | null>(null)
  const latestOnActive = useRef(onActiveChange)
  const initial = useRef(initialIndex)
  const current = Math.max(0, Math.min(active, rows.length - 1))
  const [seen, setSeen] = useState(current)
  if (seen !== current) { setSeen(current); setFlippedId(null); setReverseId(null) }
  const flipped = flippedId !== null && rows[current]?.id === flippedId
  const activeHolding = rows[current] as Holding | undefined
  const first = Math.max(0, current - COVER_FLOW_RENDER_WINDOW), last = Math.min(rows.length - 1, current + COVER_FLOW_RENDER_WINDOW)
  // Browsers mis-map scrollIntoView geometry inside the mirrored back face, which
  // would scroll a neighbouring card to the center. While a card is flipped, only
  // scrolls that follow user input may move the carousel.
  const locked = useRef<number | null>(null)
  const intentAt = useRef(-Infinity)
  // A programmatic scroll passes other slides; keep the requested card active until it arrives.
  const targetIndex = useRef<number | null>(null)
  const markIntent = (event: { timeStamp: number }) => { intentAt.current = event.timeStamp; targetIndex.current = null }
  const holdPosition = (now: number) => locked.current !== null && now - intentAt.current > 800

  // Every slot has the same width and slide 0 is centered at scrollLeft 0, so
  // positions are computed even for slides outside the rendered window.
  function slotWidth() {
    return slides.current[current]?.offsetWidth || slides.current[first]?.offsetWidth || 0
  }
  function centerLeft(index: number) {
    const slot = slotWidth()
    return scroller.current && slot ? index * slot : null
  }
  function scrollToIndex(index: number) {
    const root = scroller.current, left = centerLeft(index)
    if (!root || left === null || typeof root.scrollTo !== 'function') return
    root.scrollTo({ left, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }
  function go(index: number, focus = false) {
    const next = Math.max(0, Math.min(index, rows.length - 1))
    locked.current = null
    targetIndex.current = next
    setActive(next)
    scrollToIndex(next)
    if (focus) pendingFocus.current = 'front'
  }
  function onScroll(event: UIEvent<HTMLDivElement>) {
    const root = scroller.current, slot = slotWidth()
    if (!root || !slot) return
    if (locked.current !== null && holdPosition(event.timeStamp)) {
      const left = locked.current * slot
      if (Math.abs(root.scrollLeft - left) > 1) root.scrollTo({ left, behavior: 'auto' })
      return
    }
    const index = Math.max(0, Math.min(Math.round(root.scrollLeft / slot), rows.length - 1))
    if (targetIndex.current !== null) {
      if (index !== targetIndex.current) return
      targetIndex.current = null
    }
    setActive(index)
  }
  function flip(id: string | null) {
    pendingFocus.current = id ? 'back' : 'front'
    setFlippedId(id)
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: rows.length - 1 }
    if (event.key in moves && !flipped) { event.preventDefault(); go(moves[event.key], true) }
    else if (event.key === 'Escape' && flipped) { event.preventDefault(); flip(null) }
  }

  useLayoutEffect(() => {
    const root = scroller.current, slot = slides.current[initial.current]?.offsetWidth
    if (root && slot && typeof root.scrollTo === 'function') root.scrollTo({ left: initial.current * slot, behavior: 'auto' })
  }, [])
  useEffect(() => { locked.current = flipped ? current : null }, [flipped, current])
  useEffect(() => { latestOnActive.current = onActiveChange })
  useEffect(() => { latestOnActive.current?.(current) }, [current])
  useEffect(() => {
    const target = pendingFocus.current
    if (!target) return
    pendingFocus.current = null
    slides.current[current]?.querySelector<HTMLElement>(target === 'front' ? '.cf-front-button' : '.cf-back-button')?.focus({ preventScroll: true })
  })

  return <section className="cover-flow" aria-roledescription="carousel" aria-label="Card cover flow">
    <div className="cf-scroller" ref={scroller} onKeyDown={onKeyDown} onScroll={onScroll} onScrollEnd={() => { targetIndex.current = null }}
      onWheel={markIntent} onTouchStart={markIntent} onPointerDown={markIntent}>
      <ul className="cf-track" style={{ '--cf-before': first, '--cf-after': rows.length - 1 - last } as CSSProperties}>
        {rows.slice(first, last + 1).map((holding, offset) => {
          const index = first + offset
          const isActive = index === current, isFlipped = isActive && flipped
          const near = Math.abs(index - current) <= COVER_FLOW_WINDOW
          const reflection = near ? holding.card.catalog?.faces[reverseId === holding.id && isActive ? 1 : 0]?.image : null
          return <li key={holding.id} className="cf-slide" data-index={index} data-active={isActive} ref={node => { slides.current[index] = node }}
            aria-roledescription="slide" aria-label={`${index + 1} of ${rows.length}: ${holding.card.name}`}>
            <div className="cf-pose">
              {/* Outside .cf-flip so the mirror keeps showing the card image while details are up. */}
              {reflection && <div className="cf-reflection" aria-hidden="true"><img src={reflection} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /></div>}
              <div className="cf-flip" data-flipped={isFlipped}>
                <div className="cf-face cf-front" inert={isFlipped}>
                  <button type="button" className="cf-front-button" tabIndex={isActive ? 0 : -1}
                    aria-label={isActive ? `Flip ${holding.card.name} to view details and prices` : `Show ${holding.card.name}`}
                    onClick={() => isActive ? flip(holding.id) : go(index)}>
                    {near ? <CardArt card={holding.card} back={reverseId === holding.id} compact />
                      : <span className="cf-placeholder" aria-hidden="true">{holding.card.name}</span>}
                  </button>
                </div>
                <div className="cf-face cf-back" inert={!isFlipped}>
                  {isActive && <CardBack holding={holding} onFlipBack={() => flip(null)} />}
                </div>
              </div>
            </div>
          </li>
        })}
      </ul>
    </div>
    <div className="cf-controls">
      <button type="button" className="icon-button" onClick={() => go(current - 1)} disabled={current === 0} aria-label="Previous card"><ChevronLeft size={18} /></button>
      <span className="cf-caption">
        <strong>{activeHolding?.card.name}</strong>
        <span className="small muted"><span aria-live="polite">Card {current + 1} of {rows.length}</span>{activeHolding && ` · ${money(activeHolding.priceCents)} per copy`}</span>
      </span>
      <button type="button" className="icon-button" onClick={() => go(current + 1)} disabled={current >= rows.length - 1} aria-label="Next card"><ChevronRight size={18} /></button>
      {activeHolding && (activeHolding.card.catalog?.faces.length === 2 || activeHolding.card.reverseName) && <button type="button" className="icon-button"
        onClick={() => setReverseId(reverseId === activeHolding.id ? null : activeHolding.id)}
        aria-label={`Show ${reverseId === activeHolding.id ? 'front' : 'back'} face of ${activeHolding.card.name}`}><RotateCw size={16} /></button>}
    </div>
  </section>
}
