import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import styles from './ComboDetail.module.css'
import AppNav from '../components/AppNav'
import { isSpring, SPRING_COLOR, SPRING_LABEL, springMoreText } from '../lib/spring'
import { isFestival, FESTIVAL_COLOR } from '../lib/festival'
import { legMiles } from '../lib/distance'
import { startTimeLabel } from '../lib/startTime'
import { nearestAirport, milesBetween } from '../lib/airports'
import { CITY_COORDS } from '../components/StepCity'
import { followedBilling } from '../lib/showTitle'
import ShareImage from '../components/ShareImage'
import { useNavigate } from 'react-router-dom'

const METRO_CLUSTERS = {
  'New York, NY': ['Bronx, NY', 'Brooklyn, NY', 'Queens, NY', 'Staten Island, NY', 'Newark, NJ', 'East Rutherford, NJ', 'Elmont, NY', 'Uniondale, NY'],
  'Los Angeles, CA': ['Anaheim, CA', 'Carson, CA', 'Inglewood, CA', 'Burbank, CA', 'Long Beach, CA', 'El Segundo, CA', 'Cerritos, CA'],
  'San Francisco, CA': ['Oakland, CA', 'San Jose, CA', 'Berkeley, CA', 'Santa Clara, CA', 'Fremont, CA'],
  'Dallas, TX': ['Arlington, TX', 'Addison, TX', 'Irving, TX', 'Frisco, TX'],
  'Washington, DC': ['Alexandria, VA', 'Arlington, VA', 'Landover, MD', 'Bristow, VA'],
  'Philadelphia, PA': ['Camden, NJ', 'Bensalem, PA', 'Voorhees, NJ'],
  'Chicago, IL': ['Bridgeview, IL', 'Rosemont, IL', 'Tinley Park, IL'],
  'Boston, MA': ['Foxborough, MA', 'Worcester, MA', 'Providence, RI', 'Wantagh, NY'],
  'Miami, FL': ['Fort Lauderdale, FL', 'Sunrise, FL', 'Miami Gardens, FL', 'West Palm Beach, FL'],
  'Atlanta, GA': ['Alpharetta, GA', 'Duluth, GA', 'Kennesaw, GA', 'Marietta, GA'],
  'Seattle, WA': ['Tacoma, WA', 'Bellevue, WA', 'Auburn, WA', 'Airway Heights, WA', 'George, WA'],
  'Denver, CO': ['Aurora, CO', 'Commerce City, CO', 'Morrison, CO'],
  'Phoenix, AZ': ['Glendale, AZ', 'Tempe, AZ', 'Scottsdale, AZ', 'Mesa, AZ', 'Chandler, AZ'],
  'Minneapolis, MN': ['Saint Paul, MN', 'Bloomington, MN'],
  'Tampa, FL': ['St. Petersburg, FL', 'Clearwater, FL', 'Brandon, FL'],
  'Kansas City, MO': ['Independence, MO', 'Bonner Springs, KS'],
  'Nashville, TN': ['Murfreesboro, TN', 'Franklin, TN'],
  'Portland, OR': ['Beaverton, OR', 'Hillsboro, OR', 'Ridgefield, WA'],
  'Pittsburgh, PA': ['Burgettstown, PA'],
  'Charlotte, NC': ['Concord, NC'],
  'Las Vegas, NV': ['Henderson, NV', 'Paradise, NV'],
  'Indianapolis, IN': ['Noblesville, IN', 'Fishers, IN'],
  'Cincinnati, OH': ['Covington, KY', 'Newport, KY'],
}

const SUBURB_TO_PRIMARY = {}
for (const [primary, suburbs] of Object.entries(METRO_CLUSTERS)) {
  for (const suburb of suburbs) SUBURB_TO_PRIMARY[suburb] = primary
}

function collapseCities(cities) {
  if (!cities || cities.length === 0) return cities
  const collapsed = []
  for (const city of cities) {
    const mapped = SUBURB_TO_PRIMARY[city] || city
    if (!collapsed.includes(mapped)) collapsed.push(mapped)
  }
  return collapsed
}

function slugify(s) {
  return (s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function ticketUrl(event) {
  const base = 'https://seatgeek.com/'
  if (event.type === 'sport') {
    // College leagues are keyed on SeatGeek by a mascot slug that frequently
    // 404s (duplicate mascots, formatting mismatches). Fall back to the venue
    // page, which resolves reliably. Covers CFB + men's/women's college hoops.
    if (event.league_key === 'cfb' || event.league_key === 'mcbb' || event.league_key === 'wcbb') {
      const venueSlug = slugify(event.venue)
      return venueSlug ? `${base}venues/${venueSlug}/tickets` : base
    }
    const team = event.home_team || event.away_team || ''
    const slug = slugify(team)
    if (!slug) return base
    return `${base}${slug}-tickets`
  }
  // Curated festivals (#37) are split by weekend ("Coachella (Weekend 1)");
  // SeatGeek knows the festival by its plain name.
  const name = (event.artist_name || event.parent_event || '').replace(/\s*\((weekend|wknd)[^)]*\)\s*$/i, '')
  const slug = slugify(name)
  return slug ? `${base}${slug}-tickets` : base
}

const SHARE_UTM = 'utm_source=share&utm_medium=friend&utm_campaign=trip-share'

// Trip detail. Also renders the public shared-trip page (#18) with
// publicView + preloadedEvents: no app nav or back button, a Road Dog bar
// with "Find my trips", and a sign-up nudge at the bottom.
export default function ComboDetail({ combo, onBack, preloadedEvents, publicView = false, follows }) {
  const navigate = useNavigate()
  const [events, setEvents] = useState(preloadedEvents || [])
  const [loading, setLoading] = useState(!preloadedEvents)
  const [shared, setShared] = useState(false)
  const [imageOpen, setImageOpen] = useState(false)
  // Code of this trip's public page (/trip/<code>), made as soon as the trip
  // opens so the share sheet can open instantly when the button is tapped
  // (phones only allow it straight from the tap).
  const [shareCode, setShareCode] = useState(publicView ? combo.code : null)
  // Viewer's home city (My Picks) for "Plan your trip" (#17). null = not loaded.
  const [homeCity, setHomeCity] = useState(null)
  const [hotelsOpen, setHotelsOpen] = useState(false)

  useEffect(() => {
    if (publicView) return
    let alive = true
    supabase.auth.getSession().then(({ data }) => {
      const uid = data?.session?.user?.id
      if (!uid) { if (alive) setHomeCity(''); return }
      supabase.from('users').select('home_city').eq('id', uid).single()
        .then(({ data: row }) => { if (alive) setHomeCity(row?.home_city || '') })
    })
    return () => { alive = false }
  }, [publicView])

  useEffect(() => {
    if (preloadedEvents) { setEvents(preloadedEvents); setLoading(false); return }
    if (!combo.event_ids || combo.event_ids.length === 0) { setLoading(false); return }
    supabase.from('events').select('*').in('id', combo.event_ids).order('event_date')
      .then(({ data }) => { setEvents(data || []); setLoading(false) })
  }, [combo, preloadedEvents])

  useEffect(() => {
    if (publicView || !combo.id) return
    let alive = true
    supabase.rpc('create_shared_trip', { p_combo_id: combo.id })
      .then(({ data, error }) => { if (alive && !error && data) setShareCode(data) })
    return () => { alive = false }
  }, [combo.id, publicView])

  // "Find my trips" on the public page: strangers start onboarding; people
  // who already use Road Dog go to their own trips.
  async function findMyTrips() {
    const { data } = await supabase.auth.getSession()
    navigate(data?.session ? '/trips' : '/start')
  }

  function shareLink() {
    if (shareCode) return `https://roaddogapp.com/trip/${shareCode}?${SHARE_UTM}`
    return `https://roaddogapp.com/?${SHARE_UTM}`
  }

  const fmt = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' })
  const fmtRange = (s, e) => (!e || s === e) ? new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric' }) : `${new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric' })} – ${new Date(e + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric' })}`

  function displayCity(combo) {
    const raw = combo.cities && combo.cities.length > 0 ? combo.cities : [combo.city]
    const cities = collapseCities(raw)
    if (!cities[0]) return ''
    if (cities.length === 1) return cities[0]
    if (cities.length === 2) return `${cities[0]} & ${cities[1]}`
    if (cities.length === 3) return `${cities[0]}, ${cities[1]} & ${cities[2]}`
    const last = cities[cities.length - 1]
    const rest = cities.slice(0, -1).join(', ')
    return `${rest} & ${last}`
  }

  function categoryColor(event) {
    if (event.league_key === 'marquee') return '#B8860B'
    if (isSpring(event)) return SPRING_COLOR
    if (isFestival(event)) return FESTIVAL_COLOR
    if (event.type === 'music') return '#7B2D8B'
    if (event.type === 'comedy') return '#F4911E'
    const colors = {
      nfl:'#013369', mlb:'#002D72', nba:'#C9082A',
      nhl:'#0033A0', wnba:'#C9082A', mls:'#002F6C',
      nwsl:'#7B2D8B', cfb:'#BF5700', mcbb:'#0033A0', wcbb:'#0033A0',
    }
    return colors[event.league_key] || '#444'
  }

  function categoryLabel(event) {
    if (event.league_key === 'marquee') return 'MARQUEE'
    if (isSpring(event)) return SPRING_LABEL
    if (event.parent_event) return 'FESTIVAL'
    if (event.type === 'music') return 'MUSIC'
    if (event.type === 'comedy') return 'COMEDY'
    if (!event.league_key) return 'EVENT'
    const labels = {
      nfl:'NFL', mlb:'MLB', nba:'NBA', nhl:'NHL', wnba:'WNBA', mls:'MLS',
      nwsl:'NWSL', cfb:'CFB', mcbb:'MCBB', wcbb:'WCBB',
    }
    return labels[event.league_key] || event.league_key.toUpperCase()
  }

  function eventTitle(event) {
    if (event.league_key === 'marquee') return event.artist_name || 'Marquee Event'
    if (event.type === 'sport') {
      const away = event.away_team || 'TBD'
      const home = event.home_team || 'TBD'
      const sep = event.neutral_site ? 'vs' : '@'
      return <>{away} <span>{sep}</span> {home}</>
    }
    const billing = followedBilling(event, follows)
    if (billing) return <>{billing.main} <span>{billing.rest}</span></>
    return event.artist_name || 'Untitled event'
  }

  function lineupPreview(event) {
    if (!event.lineup || event.lineup.length === 0) return null
    const billing = followedBilling(event, follows)
    const others = event.lineup.filter(name =>
      !(billing && billing.acts.includes(name)) &&
      (name || '').toLowerCase() !== (event.artist_name || '').toLowerCase() &&
      (name || '').toLowerCase() !== (event.parent_event || '').toLowerCase()
    )
    if (others.length === 0) return null
    const preview = others.slice(0, 4).join(', ')
    const more = others.length > 4 ? ` +${others.length - 4} more` : ''
    return `Also playing: ${preview}${more}`
  }

  function eventLocation(event) {
    if (event.city && event.state) return `${event.city}, ${event.state}`
    if (event.city) return event.city
    return ''
  }

  function groupEvents(events) {
    const groups = []
    const used = new Set()
    for (const event of events) {
      if (used.has(event.id)) continue
      let key
      if (event.type === 'sport') {
        key = `${event.away_team}|${event.home_team}|${event.venue}`
      } else {
        key = `${event.artist_name}|${event.venue}`
      }
      const matches = events.filter(e => {
        if (used.has(e.id)) return false
        let eKey
        if (e.type === 'sport') {
          eKey = `${e.away_team}|${e.home_team}|${e.venue}`
        } else {
          eKey = `${e.artist_name}|${e.venue}`
        }
        return eKey === key
      })
      matches.forEach(m => used.add(m.id))
      matches.sort((a, b) => a.event_date.localeCompare(b.event_date))
      groups.push({
        primary: matches[0],
        count: matches.length,
        firstDate: matches[0].event_date,
        lastDate: matches[matches.length - 1].event_date,
        endDate: matches[0].end_date || null,
      })
    }
    return groups
  }

  function tierBadge(score) {
    // Single-badge model: only top trips get crowned. Everything below threshold shows nothing.
    if (score < 4) return null
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap',
        background: 'rgba(249,115,22,0.14)', color: '#FB923C', fontWeight: 700,
        fontSize: 15, padding: '6px 14px', borderRadius: 999,
        border: '1px solid rgba(249,115,22,0.55)', boxShadow: '0 0 14px rgba(249,115,22,0.30)',
      }}>
        <span style={{ fontSize: 18, lineHeight: 1 }}>🌭</span>
        Hot Dog
      </span>
    )
  }

  // One line saying why this trip earned the Hot Dog badge, from the same
  // things the score rewards: lots of events, few cities, few days.
  function hotDogReason() {
    if (combo.score < 4 || loading || events.length === 0) return null
    const n = groupEvents(events).length
    const days = Math.round((new Date(combo.end_date + 'T12:00:00') - new Date(combo.start_date + 'T12:00:00')) / 86400000) + 1
    const cityCount = collapseCities(combo.cities && combo.cities.length > 0 ? combo.cities : [combo.city]).length
    const where = cityCount <= 1 ? 'all in one city' : `across ${cityCount} cities`
    const when = days === 1 ? 'in one day' : `in ${days} days`
    return publicView ? `${n} events ${when}, ${where}.` : `${n} events ${when}, ${where} — one of your best trips.`
  }

  function buildShareText() {
    const city = displayCity(combo)
    const dates = fmtRange(combo.start_date, combo.end_date)
    const iconFor = e => {
      if (e.type === 'music') return '🎵'
      if (e.type === 'comedy') return '🎤'
      if (e.league_key === 'marquee') return '⭐'
      const m = { nfl:'🏈', cfb:'🏈', nba:'🏀', mcbb:'🏀', wcbb:'🏀', wnba:'🏀', nhl:'🏒', mlb:'⚾', mls:'⚽', nwsl:'⚽' }
      return m[e.league_key] || '🎟️'
    }
    const titleFor = e => {
      if (e.league_key === 'marquee') return e.artist_name || 'Marquee Event'
      if (e.type === 'sport') return `${e.away_team || 'TBD'} ${e.neutral_site ? 'vs' : '@'} ${e.home_team || 'TBD'}`
      const billing = followedBilling(e, follows)
      if (billing) return `${billing.main} ${billing.rest}`
      return e.artist_name || 'Event'
    }
    const groups = groupEvents(events)
    const nfl = groups.filter(g => g.primary.league_key === 'nfl')
    const rest = groups.filter(g => g.primary.league_key !== 'nfl').sort((a, b) => a.firstDate.localeCompare(b.firstDate))
    const ordered = [...nfl, ...rest]
    const lines = ordered.map(g => `${iconFor(g.primary)} ${titleFor(g.primary)}`)
    const body = lines.length ? '\n' + lines.join('\n') : ''
    return `🌭 Found this trip on Road Dog:\n\n${city} · ${dates}${body}\n\nSee the trip → ${shareLink()}`
  }

  function prefersNativeShare() {
    if (typeof navigator === 'undefined' || !navigator.share) return false
    const ua = navigator.userAgent || ''
    const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(ua)
    const coarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches
    const touch = (navigator.maxTouchPoints || 0) > 0
    return mobileUA || (coarse && touch)
  }

  async function handleShare() {
    const text = buildShareText()
    if (shareCode && !publicView) supabase.rpc('mark_trip_shared', { p_code: shareCode }).then(() => {}, () => {})
    if (prefersNativeShare()) {
      try {
        await navigator.share({ title: 'Road Dog', text })
        return
      } catch (err) {
        if (err && err.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setShared(true)
      setTimeout(() => setShared(false), 2000)
    } catch {
      setShared(false)
    }
  }

  return (
    <div className={styles.page}>
      {publicView ? (
        <header className={styles.publicBar}>
          <a href="/" className={styles.publicLogo}>Road<span>Dog</span></a>
          <button className={styles.publicCta} onClick={findMyTrips}>Find my trips</button>
        </header>
      ) : <AppNav />}
      {imageOpen && shareCode && <ShareImage code={shareCode} onClose={() => setImageOpen(false)} />}
      <div className={styles.hero}>
        <div className={styles.column}>
          {publicView
            ? <div className={styles.publicEyebrow}>A trip found on Road Dog</div>
            : <button className={styles.back} onClick={onBack}>← All trips</button>}
          <div className={styles.heroTop}>
            <div className={styles.heroCity}>{displayCity(combo)}</div>
            <div className={styles.shareCol}>
              <button
                onClick={handleShare}
                className={`${styles.share} ${shared ? styles.shareDone : ''}`}
              >
                {shared ? 'Copied ✓' : '🔗 Share trip'}
              </button>
              {shareCode && (
                <button onClick={() => setImageOpen(true)} className={styles.share}>
                  📸 Share image
                </button>
              )}
            </div>
          </div>
          <div className={styles.heroDates}>{fmtRange(combo.start_date, combo.end_date)}</div>
          {combo.score >= 4 && (
            <div className={styles.heroBadge}>
              {tierBadge(combo.score)}
              {hotDogReason() && <span className={styles.heroReason}>{hotDogReason()}</span>}
            </div>
          )}
        </div>
      </div>
      <div className={styles.body}>
        <div className={styles.sectionTitle}>The Lineup</div>
        {loading ? (
          <div className={styles.loading}><div className={styles.spinner}/><p>Loading…</p></div>
        ) : events.length === 0 ? (
          <p className={styles.empty}>No event details found.</p>
        ) : (
          <div className={styles.eventList}>
            {groupEvents(events).map((group, i, groups) => {
              const event = group.primary
              const prev = i > 0 ? groups[i - 1].primary : null
              const miles = prev ? legMiles(prev, event) : null
              const lineup = lineupPreview(event)
              const isMultiNight = group.count > 1
              const location = eventLocation(event)
              return (
                <React.Fragment key={event.id}>
                {miles && (
                  <div className={styles.leg}>
                    <span className={styles.legLine} />
                    <span className={styles.legChip}>🚗 ~{miles} mi{event.city ? ` to ${event.city}` : ''}</span>
                    <span className={styles.legLine} />
                  </div>
                )}
                <div className={styles.eventCard}>
                  <div className={styles.eventLeague} style={{ background: categoryColor(event), minWidth: 64, boxSizing: 'border-box', textAlign: 'center', whiteSpace: isSpring(event) ? 'normal' : 'nowrap', maxWidth: isSpring(event) ? 76 : undefined, lineHeight: isSpring(event) ? 1.25 : undefined, flexShrink: 0 }}>{categoryLabel(event)}</div>
                  <div className={styles.eventInfo}>
                    <div className={styles.eventName}>
                      {eventTitle(event)}
                      {isMultiNight && (
                        <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--orange)', fontWeight: 600 }}>
                          × {group.count} {event.type === 'sport' ? 'games' : 'shows'}
                        </span>
                      )}
                    </div>
                    {event.parent_event && event.parent_event !== event.artist_name && (
                      <div style={{ fontSize: 12, color: 'var(--orange)', fontWeight: 600, marginTop: 2 }}>
                        {event.parent_event}
                      </div>
                    )}
                    <div className={styles.eventMeta}>{event.venue}{location ? ` · ${location}` : ''}</div>
                    {lineup && (
                      <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4, fontStyle: 'italic' }}>
                        {lineup}
                      </div>
                    )}
                    <div style={{ marginTop: 8 }}>{(<a href={ticketUrl(event)} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700, color: 'var(--orange)', textDecoration: 'none' }}>Get tickets ↗</a>)}</div>
                  </div>
                  <div className={styles.eventDate}>
                    {isMultiNight
                      ? fmtRange(group.firstDate, group.lastDate)
                      : group.endDate && group.endDate !== event.event_date
                        ? fmtRange(event.event_date, group.endDate)
                        : fmt(event.event_date)}
                    {!isMultiNight && startTimeLabel(event) && (
                      <div className={styles.eventTime}>{startTimeLabel(event)}</div>
                    )}
                  </div>
                </div>
                </React.Fragment>
              )
            })}
            {springMoreText(combo.spring_more) && (
              <div style={{ fontSize: 13, color: 'var(--text2)', padding: '2px 4px' }}>
                ⚾ {springMoreText(combo.spring_more)}
              </div>
            )}
          </div>
        )}
        <div className={styles.sectionTitle} style={{marginTop:28}}>Plan your trip</div>
        {(() => {
          const raw = combo.cities && combo.cities.length > 0 ? combo.cities : [combo.city]
          const primaryCity = collapseCities(raw)[0] || combo.city || ''
          const isoDate = dt => {
            const y = dt.getFullYear()
            const m = String(dt.getMonth() + 1).padStart(2, '0')
            const day = String(dt.getDate()).padStart(2, '0')
            return `${y}-${m}-${day}`
          }
          const shiftDate = (d, delta) => {
            const dt = new Date(d + 'T12:00:00')
            dt.setDate(dt.getDate() + delta)
            return isoDate(dt)
          }
          // "Nov 13–16", or "Nov 30–Dec 2" across a month.
          const shortRange = (a, b) => {
            const da = new Date(a + 'T12:00:00'), db = new Date(b + 'T12:00:00')
            const mon = d => d.toLocaleDateString('en-US', { month: 'short' })
            if (a === b) return `${mon(da)} ${da.getDate()}`
            return da.getMonth() === db.getMonth()
              ? `${mon(da)} ${da.getDate()}–${db.getDate()}`
              : `${mon(da)} ${da.getDate()}–${mon(db)} ${db.getDate()}`
          }
          const cityOnly = c => (c || '').split(',')[0]

          // Where the trip starts: first event with coordinates (events are in date order).
          const firstGeo = events.find(e => e.latitude != null && e.longitude != null)
          const destCode = firstGeo ? nearestAirport(firstGeo.latitude, firstGeo.longitude) : null

          // Viewer's home ('set' is the old onboarding placeholder, not a city).
          const homeName = homeCity && homeCity !== 'set' ? homeCity : null
          const homeCoords = homeName ? CITY_COORDS[homeName] : null
          const homeCode = homeCoords ? nearestAirport(homeCoords[0], homeCoords[1]) : null
          const homeMiles = homeCoords && firstGeo
            ? milesBetween(homeCoords[0], homeCoords[1], firstGeo.latitude, firstGeo.longitude) : null
          // Close enough to drive (or the same airport): show Drive instead of Flights.
          const drivable = (homeMiles != null && homeMiles < 250) || (homeCode && homeCode === destCode)

          // Fly in the day before, out the day after; driving, arrive the first day.
          const flyIn = shiftDate(combo.start_date, -1)
          const flyOut = shiftDate(combo.end_date, 1)
          const checkIn = drivable ? combo.start_date : flyIn
          const checkOut = flyOut
          const nights = Math.round((new Date(checkOut + 'T12:00:00') - new Date(checkIn + 'T12:00:00')) / 86400000)

          // Distinct venues in trip order, for the map and the drive route.
          const stops = []
          for (const g of groupEvents(events)) {
            const e = g.primary
            const place = [e.venue, eventLocation(e)].filter(Boolean).join(', ')
            if (place && !stops.includes(place)) stops.push(place)
          }
          const dirUrl = (origin, list) => {
            const dest = list[list.length - 1]
            const mid = list.slice(0, -1).slice(0, 8)
            return 'https://www.google.com/maps/dir/?api=1&travelmode=driving'
              + '&origin=' + encodeURIComponent(origin)
              + '&destination=' + encodeURIComponent(dest)
              + (mid.length ? '&waypoints=' + encodeURIComponent(mid.join('|')) : '')
          }

          const flightsTo = destCode || primaryCity
          const flightsQuery = (homeCode ? `flights from ${homeCode} to ${flightsTo}` : `flights to ${flightsTo}`)
            + ` on ${flyIn} through ${flyOut}`
          const flights = {
            icon: '✈️', label: 'Flights',
            sub: (homeCode && destCode ? `${homeCode} → ${destCode}` : `To ${destCode || cityOnly(primaryCity)}`) + ` · ${shortRange(flyIn, flyOut)}`,
            url: 'https://www.google.com/travel/flights?q=' + encodeURIComponent(flightsQuery),
          }
          const roadMiles = homeMiles != null ? Math.max(10, Math.round(homeMiles * 1.15 / 10) * 10) : null
          const drive = drivable && stops.length > 0 ? {
            icon: '🚗', label: 'Drive',
            sub: roadMiles && roadMiles >= 30 ? `~${roadMiles} mi from ${cityOnly(homeName)}` : `From ${cityOnly(homeName)}`,
            url: dirUrl(homeName, stops),
          } : null
          const hotelUrl = (city, a, b) => 'https://www.google.com/travel/search?q=' + encodeURIComponent(
            `hotels in ${city} from ${a} to ${b}`)
          const nightsBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000)

          // Multi-city trips: one hotel search per city, each city's nights running
          // from its first event until the next city's first event.
          const segments = []
          for (const g of groupEvents(events)) {
            const loc = eventLocation(g.primary)
            const city = SUBURB_TO_PRIMARY[loc] || loc
            if (!city) continue
            const last = segments[segments.length - 1]
            if (last && last.city === city) continue
            segments.push({ city, first: g.firstDate })
          }
          const stays = []
          segments.forEach((seg, i) => {
            const a = i === 0 ? checkIn : seg.first
            const b = i === segments.length - 1 ? checkOut : segments[i + 1].first
            if (nightsBetween(a, b) >= 1) stays.push({ city: seg.city, checkIn: a, checkOut: b, nights: nightsBetween(a, b) })
          })
          const multiStay = stays.length > 1
          const hotels = multiStay ? {
            icon: '🏨', label: 'Hotels',
            sub: `${stays.length} cities · ${nights} nights`,
            onClick: () => setHotelsOpen(o => !o),
          } : {
            icon: '🏨', label: 'Hotels',
            sub: `${shortRange(checkIn, checkOut)} · ${nights} night${nights === 1 ? '' : 's'}`,
            url: hotelUrl(primaryCity, checkIn, checkOut),
          }
          const map = stops.length === 0 ? null : stops.length === 1 ? {
            icon: '📍', label: 'Map', sub: 'The venue',
            url: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(stops[0]),
          } : {
            icon: '🗺️', label: 'Map', sub: `Route · ${stops.length} stops`,
            url: dirUrl(stops[0], stops.slice(1)),
          }
          const links = [drive || flights, hotels, map].filter(Boolean)
          const askHome = !publicView && homeCity !== null && !homeCode
          return (
            <>
              <div className={styles.planGrid} style={{ gridTemplateColumns: `repeat(${links.length}, 1fr)` }}>
                {links.map(link => {
                  const inner = (<>
                    <div className={styles.planIcon}>{link.icon}</div>
                    <div className={styles.planLabel}>{link.label}{link.onClick ? (hotelsOpen ? ' ▴' : ' ▾') : ''}</div>
                    <div className={styles.planSub}>{link.sub}</div>
                  </>)
                  return link.onClick
                    ? <button key={link.label} type="button" onClick={link.onClick} className={`${styles.planCard} ${hotelsOpen ? styles.planCardOpen : ''}`}>{inner}</button>
                    : <a key={link.label} href={link.url} target="_blank" rel="noreferrer" className={styles.planCard}>{inner}</a>
                })}
              </div>
              {multiStay && hotelsOpen && (
                <div className={styles.stayList}>
                  {stays.map(st => (
                    <a key={st.city + st.checkIn} href={hotelUrl(st.city, st.checkIn, st.checkOut)} target="_blank" rel="noreferrer" className={styles.stayRow}>
                      <span>🏨 <strong>{cityOnly(st.city)}</strong></span>
                      <span className={styles.stayDates}>{shortRange(st.checkIn, st.checkOut)} · {st.nights} night{st.nights === 1 ? '' : 's'} ↗</span>
                    </a>
                  ))}
                </div>
              )}
              {askHome && (
                <button className={styles.planHint} onClick={() => navigate('/settings')}>
                  Add your home city in My Picks to see flights from home →
                </button>
              )}
            </>
          )
        })()}
        {publicView && (
          <div className={styles.publicNudge}>
            <div className={styles.publicNudgeTitle}>Want trips like this for your teams?</div>
            <div className={styles.publicNudgeText}>
              Pick your teams and artists. Road Dog finds the weekends they land in the same city.
            </div>
            <button className={styles.publicNudgeBtn} onClick={findMyTrips}>Find my trips →</button>
          </div>
        )}
      </div>
    </div>
  )
}
