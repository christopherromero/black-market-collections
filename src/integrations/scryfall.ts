import type { Card, CardDetails, CatalogCard, Color, Finish, Printing, ReferencePricing } from '../domain/domain'

const LANGUAGES: Record<string, string> = {
  english: 'en', spanish: 'es', french: 'fr', german: 'de', italian: 'it',
  portuguese: 'pt', japanese: 'ja', korean: 'ko', russian: 'ru',
  'chinese simplified': 'zhs', 'simplified chinese': 'zhs',
  'chinese traditional': 'zht', 'traditional chinese': 'zht',
  hebrew: 'he', latin: 'la', 'ancient greek': 'grc', arabic: 'ar', sanskrit: 'sa', phyrexian: 'ph',
}
export function languageCode(language: string) {
  const lower = language.toLowerCase()
  return Object.hasOwn(LANGUAGES, lower) ? LANGUAGES[lower] : Object.values(LANGUAGES).includes(lower) ? lower : null
}
export const printingKey = (p: Printing) => JSON.stringify([p.set.toLowerCase(), p.collectorNumber, languageCode(p.language) ?? p.language])
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown) => typeof value === 'string' ? value : null
export function isFullCardUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === 'cards.scryfall.io' && !url.port &&
      !url.username && !url.password && /^\/(normal|large|png)\/(front|back)\//.test(url.pathname)
  } catch { return false }
}
function isSourceUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === 'scryfall.com' && !url.port && !url.username && !url.password && url.pathname.startsWith('/card/')
  } catch { return false }
}

const unknownCents = (): ReferencePricing['cents'] => ({ Nonfoil: null, Foil: null, Etched: null })
const PRICING_ERROR = 'Pricing is invalid or unreadable. Reference estimates are unavailable; refresh to retry.'
export const QUOTE_MAX_AGE_MS = 24 * 60 * 60 * 1000

// Decimal strings only: no floats, negative values, rounding, or finish fallback.
export function readUsdCents(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value)) throw new Error(PRICING_ERROR)
  const [whole, fraction = ''] = value.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) throw new Error(PRICING_ERROR)
  return cents
}

export function readScryfallPrices(value: unknown, retrievedAt = new Date().toISOString()): ReferencePricing {
  try {
    if (value !== undefined && value !== null && (typeof value !== 'object' || Array.isArray(value))) throw new Error(PRICING_ERROR)
    const prices = object(value)
    return { cents: { Nonfoil: readUsdCents(prices.usd), Foil: readUsdCents(prices.usd_foil), Etched: readUsdCents(prices.usd_etched) }, retrievedAt, error: null }
  } catch { return { cents: unknownCents(), retrievedAt, error: PRICING_ERROR } }
}

export const quoteForFinish = (catalog: CatalogCard, finish: Finish) => catalog.pricing.error ? null : catalog.pricing.cents[finish]
export function needsCatalogRefresh(card: CatalogCard | undefined, now = Date.now()) {
  const retrieved = card?.pricing.retrievedAt ? Date.parse(card.pricing.retrievedAt) : NaN
  return !Number.isFinite(retrieved) || retrieved > now || now - retrieved >= QUOTE_MAX_AGE_MS
}

const MAX_DETAIL_LENGTH = 4000
const detailText = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= MAX_DETAIL_LENGTH ? value : null

// Lenient by design: invalid details are dropped, never thrown, so one bad
// optional field cannot invalidate the cached catalog.
export function readCardDetails(value: unknown): CardDetails | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const data = object(value)
  if (!Array.isArray(data.faces) || data.faces.length < 1 || data.faces.length > 2) return undefined
  const faces = data.faces.map(object)
  if (faces.some(face => detailText(face.name) === null)) return undefined
  return {
    setName: detailText(data.setName), releasedAt: detailText(data.releasedAt),
    faces: faces.map(face => ({
      name: face.name as string, manaCost: detailText(face.manaCost), typeLine: detailText(face.typeLine),
      oracleText: detailText(face.oracleText), flavorText: detailText(face.flavorText),
      power: detailText(face.power), toughness: detailText(face.toughness), loyalty: detailText(face.loyalty),
    })),
  }
}

function scryfallDetails(data: Record<string, unknown>) {
  const faces = Array.isArray(data.card_faces) && data.card_faces.length ? data.card_faces.map(object) : [data]
  return readCardDetails({
    setName: data.set_name, releasedAt: data.released_at,
    faces: faces.map(face => ({
      name: text(face.printed_name) ?? face.name, manaCost: face.mana_cost, typeLine: face.type_line,
      oracleText: face.oracle_text, flavorText: face.flavor_text, power: face.power, toughness: face.toughness, loyalty: face.loyalty,
    })),
  })
}

export function readScryfallCard(value: unknown, printing: Printing): CatalogCard {
  const data = object(value)
  if (data.object !== 'card' || data.set !== printing.set.toLowerCase() ||
    data.collector_number !== printing.collectorNumber || data.lang !== languageCode(printing.language))
    throw new Error('Provider returned a different printing or language. No substitution was applied.')
  if (!isSourceUrl(data.scryfall_uri)) throw new Error('Provider returned an invalid source link.')
  const imageStatus = text(data.image_status) ?? 'unknown'
  const fullImage = (value: unknown) => {
    if (imageStatus === 'placeholder' || imageStatus === 'missing') return null
    const uris = object(value)
    return [uris.normal, uris.large, uris.png].find(isFullCardUrl) ?? null
  }
  // Split/adventure cards use the single complete image; only separately imaged
  // faces get a flip control. Never guess a reverse printing or use art_crop.
  const faces = data.image_uris ? [data] : Array.isArray(data.card_faces) ? data.card_faces.map(object) : [data]
  if (!faces.length || faces.length > 2 || faces.some(face => !text(face.name)))
    throw new Error('Provider returned unsupported card faces.')
  const identity = data.color_identity
  const colors: Color[] = Array.isArray(identity) && identity.every(c => typeof c === 'string' && ['W', 'U', 'B', 'R', 'G'].includes(c))
    ? identity.length ? identity as Color[] : ['C'] : []
  const details = scryfallDetails(data)
  return {
    printing, faces: faces.map(face => ({ name: text(face.printed_name) ?? String(face.name), image: fullImage(face.image_uris), artist: text(face.artist) ?? text(data.artist) })),
    ...(details ? { details } : {}),
    colors, manaValue: typeof data.cmc === 'number' && Number.isFinite(data.cmc) && data.cmc >= 0 ? data.cmc : null,
    type: text(data.type_line) ?? '', rarity: text(data.rarity),
    rules: text(data.oracle_text) ?? faces.map(face => text(face.oracle_text) ?? '').join('\n//\n'),
    sourceUrl: data.scryfall_uri, imageStatus, pricing: readScryfallPrices(data.prices),
  }
}

export function enrichCard(card: Card, catalog: CatalogCard): Card {
  return { ...card, catalog, colors: catalog.colors, manaValue: catalog.manaValue, type: catalog.type, rarity: catalog.rarity, rules: catalog.rules, reverseName: catalog.faces[1]?.name }
}

export class CatalogRequestError extends Error {
  stopBatch: boolean
  constructor(message: string, stopBatch = false) { super(message); this.stopBatch = stopBatch }
}

export const CATALOG_KEY = 'bmc:scryfall:catalog:v1'
export type CatalogCache = Record<string, CatalogCard>

// Cached public responses are validated as strictly as live URLs before use.
export function readCatalogCache(raw: string | null): CatalogCache {
  if (!raw) return {}
  const parsed: unknown = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid cached metadata')
  const entries = object(parsed)
  const cache: CatalogCache = {}
  for (const [key, value] of Object.entries(entries)) {
    const card = object(value), p = object(card.printing)
    if (typeof p.set !== 'string' || typeof p.collectorNumber !== 'string' || typeof p.language !== 'string') throw new Error('Invalid cached printing')
    const printing = { set: p.set, collectorNumber: p.collectorNumber, language: p.language }
    if (key !== printingKey(printing) || !isSourceUrl(card.sourceUrl) || !Array.isArray(card.faces) || card.faces.length < 1 || card.faces.length > 2 ||
      card.faces.some(value => { const face = object(value); return typeof face.name !== 'string' || (face.image !== null && !isFullCardUrl(face.image)) || (face.artist !== null && typeof face.artist !== 'string') }) ||
      !Array.isArray(card.colors) || card.colors.some(c => !['W', 'U', 'B', 'R', 'G', 'C'].includes(c)) ||
      (card.manaValue !== null && (typeof card.manaValue !== 'number' || !Number.isFinite(card.manaValue) || card.manaValue < 0)) ||
      typeof card.type !== 'string' || (card.rarity !== null && typeof card.rarity !== 'string') || typeof card.rules !== 'string' || typeof card.imageStatus !== 'string')
      throw new Error('Invalid cached metadata')
    // Keep old images usable, but refresh legacy/invalid pricing on the next visit.
    const pricing = object(card.pricing), cents = object(pricing.cents)
    const valid = typeof pricing.retrievedAt === 'string' && Number.isFinite(Date.parse(pricing.retrievedAt)) && Date.parse(pricing.retrievedAt) <= Date.now() &&
      (pricing.error === null || pricing.error === PRICING_ERROR) &&
      ['Nonfoil', 'Foil', 'Etched'].every(finish => cents[finish] === null || (typeof cents[finish] === 'number' && Number.isSafeInteger(cents[finish]) && cents[finish] >= 0))
    const entry: CatalogCard = { ...value as CatalogCard, pricing: valid
      ? { cents: pricing.error ? unknownCents() : cents as ReferencePricing['cents'], retrievedAt: pricing.retrievedAt as string, error: pricing.error as string | null }
      : { cents: unknownCents(), retrievedAt: null, error: card.pricing === undefined ? null : PRICING_ERROR } }
    delete entry.details
    const details = readCardDetails(card.details)
    cache[key] = details ? { ...entry, details } : entry
  }
  return cache
}
