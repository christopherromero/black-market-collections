import { describe, expect, it } from 'vitest'
import { isFullCardUrl, languageCode, printingKey, readCardDetails, readCatalogCache, readScryfallCard } from './scryfall'
import { syntheticPrinting, syntheticResponse } from '../testing/test-fixtures'

describe('Scryfall exact-printing adapter', () => {
  it('maps front/back full images, artists and separately typed reference pricing', () => {
    const card = readScryfallCard({ ...syntheticResponse(), prices: { usd: '900' } }, syntheticPrinting)
    expect(card.faces.map(face => face.image)).toEqual(['https://cards.scryfall.io/normal/front/test.jpg', 'https://cards.scryfall.io/normal/back/test.jpg'])
    expect(card.faces.map(face => face.artist)).toEqual(['Example Artist A', 'Example Artist B'])
    expect(card.colors).toEqual(['U', 'G'])
    expect(card).not.toHaveProperty('prices')
    expect(card).not.toHaveProperty('priceCents')
    expect(card.pricing.cents).toEqual({ Nonfoil: 90000, Foil: null, Etched: null })
  })

  it('uses the single full-card image for split cards, not art crops or an invented back', () => {
    const result = readScryfallCard({ ...syntheticResponse(), artist: 'Example Artist', image_uris: { large: 'https://cards.scryfall.io/large/front/test.jpg' } }, syntheticPrinting)
    expect(result.faces).toHaveLength(1)
    expect(result.faces[0].image).toContain('/large/front/')
    const response = syntheticResponse()
    response.card_faces[0].image_uris.normal = 'https://cards.scryfall.io/art_crop/front/test.jpg'
    expect(readScryfallCard(response, syntheticPrinting).faces[0].image).toBeNull()
  })

  it.each([{ set: 'other' }, { collector_number: '1' }, { lang: 'en' }])('refuses alternative printings/languages: %j', patch => {
    expect(() => readScryfallCard({ ...syntheticResponse(), ...patch }, syntheticPrinting)).toThrow('different printing or language')
  })

  it('does not misrepresent placeholders as exact scans, and validates cached URLs', () => {
    for (const raw of ['null', '[]', '"invalid"']) expect(() => readCatalogCache(raw)).toThrow('Invalid cached metadata')
    const card = readScryfallCard({ ...syntheticResponse(), image_status: 'placeholder' }, syntheticPrinting)
    expect(card.faces.every(face => face.image === null)).toBe(true)
    const cache = { [printingKey(syntheticPrinting)]: card }
    expect(readCatalogCache(JSON.stringify(cache))).toEqual(cache)
    card.faces[0].image = 'https://untrusted.example/image.jpg'
    expect(() => readCatalogCache(JSON.stringify(cache))).toThrow('Invalid cached metadata')
    for (const url of ['javascript:alert(1)', 'https://cards.scryfall.io/art_crop/front/test.jpg', 'https://evil.example/normal/front/x.jpg', 'https://cards.scryfall.io@evil.example/normal/front/x.jpg']) expect(isFullCardUrl(url)).toBe(false)
  })

  it('keeps validated card details per face and drops only malformed details from the cache', () => {
    const card = readScryfallCard({ ...syntheticResponse(), set_name: 'Synthetic Set', released_at: '2026-01-02',
      card_faces: syntheticResponse().card_faces.map((face, i) => ({ ...face, mana_cost: i ? '' : '{2}{U}', flavor_text: i ? 42 : 'Synthetic flavor.', power: i ? undefined : '2', toughness: i ? undefined : '3' })) }, syntheticPrinting)
    expect(card.details).toEqual({ setName: 'Synthetic Set', releasedAt: '2026-01-02', faces: [
      { name: 'Example Mapkeeper', manaCost: '{2}{U}', typeLine: null, oracleText: 'Synthetic front text.', flavorText: 'Synthetic flavor.', power: '2', toughness: '3', loyalty: null },
      { name: 'Example Gate', manaCost: null, typeLine: null, oracleText: 'Synthetic back text.', flavorText: null, power: null, toughness: null, loyalty: null },
    ] })
    const single = readScryfallCard({ ...syntheticResponse(), card_faces: undefined, name: 'Example Single', loyalty: '4', image_uris: { normal: 'https://cards.scryfall.io/normal/front/test.jpg' } }, syntheticPrinting)
    expect(single.details?.faces).toMatchObject([{ name: 'Example Single', loyalty: '4' }])

    const other = { ...syntheticPrinting, collectorNumber: 'PCY-2' }
    const legacy = { ...readScryfallCard({ ...syntheticResponse(), collector_number: 'PCY-2' }, other) }
    delete legacy.details
    const cache = readCatalogCache(JSON.stringify({
      [printingKey(syntheticPrinting)]: { ...card, details: { faces: [{ name: 7 }], injected: true } },
      [printingKey(other)]: legacy,
    }))
    expect(cache[printingKey(syntheticPrinting)]).not.toHaveProperty('details')
    expect(cache[printingKey(syntheticPrinting)].faces).toHaveLength(2)
    expect(cache[printingKey(other)]).toEqual(legacy)
    expect(readCardDetails({ ...card.details, faces: [{ ...card.details!.faces[0], oracleText: 'x'.repeat(4001) }] })?.faces[0].oracleText).toBeNull()
  })

  it('does not map prototype keys as languages', () => {
    expect(languageCode('constructor')).toBeNull()
  })
})
