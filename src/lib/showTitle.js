// Shows are saved under Ticketmaster's headliner, but a trip can include a show
// because the fan follows another act on the bill (Goo Goo Dolls at a Def
// Leppard concert). Leading with the headliner then looks like a mistake, so
// put the followed act first: "Goo Goo Dolls with Def Leppard".

const norm = s => (s || '').toLowerCase().trim().replace(/^the\s+/, '').replace(/\s+band$/, '')

// Some listings are named after an event, not an act: "at Buckeye Country Superfest".
const EVENT_NAME = /fest\b|festival|\bjam\b|\bnest\b|countdown|iheartradio|\btour\b/i

// { main, rest } when the show should lead with a followed act, otherwise null
// (games, festivals, headliners the fan follows, or no known followed act).
export function followedBilling(event, follows) {
  if (!event || !follows || follows.length === 0) return null
  if (event.type !== 'music' && event.type !== 'comedy') return null
  if (event.parent_event || event.league_key || !event.artist_name) return null

  const title = norm(event.artist_name)
  const followed = new Set(follows.map(norm).filter(Boolean))
  if (followed.has(title)) return null

  const mine = (event.lineup || []).filter(act => followed.has(norm(act)))
  if (mine.length === 0) return null
  // The title already names them ("Nikki Glaser & David Spade: ...").
  if (mine.some(act => title.includes(norm(act)))) return null

  const main = mine.length <= 2 ? mine.join(' & ') : `${mine[0]}, ${mine[1]} +${mine.length - 2} more`
  return { main, rest: `${EVENT_NAME.test(event.artist_name) ? 'at' : 'with'} ${event.artist_name}`, acts: mine }
}
