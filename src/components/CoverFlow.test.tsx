import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { COVER_FLOW_RENDER_WINDOW, COVER_FLOW_WINDOW, CoverFlow } from './CoverFlow'
import type { Holding } from '../domain/domain'
import { parseMoxfield } from '../integrations/moxfield'
import { enrichCard, readScryfallCard } from '../integrations/scryfall'
import { syntheticCsv, syntheticPrinting, syntheticResponse } from '../testing/test-fixtures'

afterEach(cleanup)
const base = parseMoxfield(syntheticCsv()).holdings[0]
const catalog = readScryfallCard({ ...syntheticResponse(), set_name: 'Synthetic Set' }, syntheticPrinting)
const rows = (count: number): Holding[] => Array.from({ length: count }, (_, i) => ({
  ...base, id: `holding-${i}`, priceCents: null, card: { ...enrichCard(base.card, catalog), id: `card-${i}`, name: `Card ${i}` },
}))
const front = (name: string) => screen.getByRole('button', { name: new RegExp(`^(Flip|Show) ${name}( |$)`) })

describe('cover flow', () => {
  it('labels each slide and keeps a single tab stop that moves with the arrow keys', () => {
    const onActiveChange = vi.fn()
    const { container } = render(<MemoryRouter><CoverFlow rows={rows(3)} onActiveChange={onActiveChange} /></MemoryRouter>)
    expect(screen.getByRole('region', { name: 'Card cover flow' })).toHaveAttribute('aria-roledescription', 'carousel')
    expect([...container.querySelectorAll('.cf-slide')].map(slide => slide.getAttribute('aria-label'))).toEqual(['1 of 3: Card 0', '2 of 3: Card 1', '3 of 3: Card 2'])
    expect([...container.querySelectorAll('.cf-front-button')].map(button => button.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])

    fireEvent.keyDown(front('Card 0'), { key: 'ArrowRight' })
    expect(front('Card 1')).toHaveFocus()
    expect(front('Card 1')).toHaveAttribute('tabindex', '0')
    expect(onActiveChange).toHaveBeenLastCalledWith(1)
    fireEvent.keyDown(front('Card 1'), { key: 'End' })
    expect(front('Card 2')).toHaveFocus()
    fireEvent.click(front('Card 0'))
    expect(screen.getByText('Card 1 of 3')).toBeInTheDocument()
    expect(container.querySelector('.cf-caption')).toHaveTextContent('Card 0Card 1 of 3 · Unavailable per copy')
  })

  it('flips the centered card to details and prices, and Escape flips back to the front', () => {
    const { container } = render(<MemoryRouter><CoverFlow rows={rows(2)} /></MemoryRouter>)
    const frontFace = container.querySelector('.cf-slide[data-active="true"] .cf-front')!
    const backFace = container.querySelector('.cf-slide[data-active="true"] .cf-back')!
    expect(backFace).toHaveAttribute('inert')

    fireEvent.click(front('Card 0'))
    expect(frontFace).toHaveAttribute('inert')
    expect(backFace).not.toHaveAttribute('inert')
    const reflection = container.querySelector('.cf-slide[data-active="true"] .cf-reflection')!
    expect(reflection).toHaveAttribute('aria-hidden', 'true')
    expect(reflection.closest('.cf-flip')).toBeNull()
    expect(reflection.querySelector('img')).toHaveAttribute('src', catalog.faces[0].image)
    expect(screen.getByRole('button', { name: 'Flip back' })).toHaveFocus()
    expect(backFace).toHaveTextContent('Unavailable per copy')
    expect(backFace).not.toHaveTextContent('$0')
    expect(backFace).toHaveTextContent('Synthetic Set')
    expect(backFace).toHaveTextContent('Synthetic front text.')
    expect(screen.getByRole('link', { name: 'Full details' })).toHaveAttribute('href', '/cards/holding-0')
    expect(screen.getByRole('link', { name: 'Full details' })).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: 'View on Scryfall' })).toHaveAttribute('rel', 'noopener noreferrer')

    fireEvent.keyDown(screen.getByRole('button', { name: 'Flip back' }), { key: 'Escape' })
    expect(backFace).toHaveAttribute('inert')
    expect(front('Card 0')).toHaveFocus()
  })

  it('renders card art only near the centered card', () => {
    const { container } = render(<MemoryRouter><CoverFlow rows={rows(30)} initialIndex={5} /></MemoryRouter>)
    expect(container.querySelectorAll('.cf-front-button .full-card')).toHaveLength(5 + COVER_FLOW_WINDOW + 1)
    expect(container.querySelectorAll('.cf-placeholder')).toHaveLength(30 - (5 + COVER_FLOW_WINDOW + 1))
  })

  it('renders only a window of slides for large collections and still reaches the last card', () => {
    const { container } = render(<MemoryRouter><CoverFlow rows={rows(200)} /></MemoryRouter>)
    const track = container.querySelector<HTMLElement>('.cf-track')!
    expect(container.querySelectorAll('.cf-slide')).toHaveLength(COVER_FLOW_RENDER_WINDOW + 1)
    expect(track.style.getPropertyValue('--cf-after')).toBe(String(200 - 1 - COVER_FLOW_RENDER_WINDOW))
    fireEvent.keyDown(front('Card 0'), { key: 'End' })
    expect(front('Card 199')).toHaveFocus()
    expect(container.querySelector('.cf-slide[data-active="true"]')).toHaveAttribute('aria-label', '200 of 200: Card 199')
    expect(container.querySelectorAll('.cf-slide')).toHaveLength(COVER_FLOW_RENDER_WINDOW + 1)
    expect(track.style.getPropertyValue('--cf-before')).toBe(String(200 - 1 - COVER_FLOW_RENDER_WINDOW))
  })
})
