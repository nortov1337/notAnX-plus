import { Activity, Download, FileText, Heart, MessageCircle, RefreshCw, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Failure, Loading } from '../../components/common'
import { useResource } from '../../resources'

interface DailyActivity {
  date: string
  registrations: number
  posts: number
  replies: number
  removals: number
}

interface Overview {
  totals: { members: number; posts: number; replies: number; likes: number }
  activity: DailyActivity[]
  active_authors: number
  popular_posts: { id: number; author: string; text: string; likes: number }[]
}

const metrics = {
  registrations: 'New members',
  posts: 'Posts published',
  replies: 'Replies published',
  removals: 'Content removed',
}

type Metric = keyof typeof metrics

const numbers = new Intl.NumberFormat('en')
const axisNumbers = new Intl.NumberFormat('en', { notation: 'compact' })
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const totals = [
  { key: 'members', label: 'Members', icon: UsersRound },
  { key: 'posts', label: 'Live posts', icon: FileText },
  { key: 'replies', label: 'Live replies', icon: MessageCircle },
  { key: 'likes', label: 'Likes on live content', icon: Heart },
] as const

function activityTicks(peak: number) {
  const interval = Math.max(1, peak / 4)
  const magnitude = 10 ** Math.floor(Math.log10(interval))
  const step = ([1, 2, 5, 10].find((multiple) => multiple * magnitude >= interval) ?? 10) * magnitude
  const count = Math.max(2, Math.ceil(peak / step))
  return Array.from({ length: count + 1 }, (_, index) => (count - index) * step)
}

function ActivityChart({ data }: { data: DailyActivity[] }) {
  const [metric, setMetric] = useState<Metric>('posts')
  const [selectedDate, setSelectedDate] = useState<string>()
  const day = data.find((row) => row.date === selectedDate) ?? data[data.length - 1]
  const ticks = activityTicks(Math.max(...data.map((row) => row[metric])))
  const maximum = ticks[0]
  const sum = data.reduce((total, row) => total + row[metric], 0)
  const dateLabel = (iso: string) => shortDate.format(new Date(iso))
  const axisDates = [data[0], data[Math.floor(data.length / 2)], data[data.length - 1]]

  return (
    <section className="admin-panel activity-panel">
      <div className="admin-panel-heading">
        <h3>Daily activity</h3>
        <select className="admin-select" aria-label="Activity metric" value={metric}
          onChange={(event) => setMetric(event.target.value as Metric)}>
          {Object.entries(metrics).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </div>
      <p className="activity-total"><strong>{numbers.format(sum)}</strong> <span className="muted">in this period</span></p>
      <div className="activity-chart">
        <div className="activity-scale muted" aria-hidden="true">
          {ticks.map((tick) => <span key={tick}>{axisNumbers.format(tick)}</span>)}
        </div>
        <div className="activity-plot">
          <div className="activity-grid" aria-hidden="true">
            {ticks.map((tick) => <span key={tick} />)}
          </div>
          {data.map((row) => {
            const value = row[metric]
            const label = dateLabel(row.date) + ' · ' + numbers.format(value)
            return (
              <button type="button" className="activity-column" key={row.date} tabIndex={-1}
                aria-pressed={row.date === day.date} aria-label={label} title={label}
                onClick={() => setSelectedDate(row.date)}>
                {value > 0 && <span className="activity-bar" style={{ height: (100 * value / maximum) + '%' }} />}
              </button>
            )
          })}
          {sum === 0 && <p className="activity-empty muted">No activity for this metric</p>}
        </div>
        <div className="activity-axis muted" aria-hidden="true">
          {axisDates.map((row) => <time key={row.date} dateTime={row.date}>{dateLabel(row.date)}</time>)}
        </div>
      </div>
      <div className="activity-details">
        <label className="activity-day">
          <span>Day details <small className="muted">UTC</small></span>
          <select className="admin-select" aria-label="Day details (UTC)" value={day.date}
            onChange={(event) => setSelectedDate(event.target.value)}>
            {data.map((row) => <option key={row.date} value={row.date}>{dateLabel(row.date)}</option>)}
          </select>
        </label>
        <dl className="activity-breakdown">
          {(Object.entries(metrics) as [Metric, string][]).map(([key, label]) => (
            <div key={key} className={key === metric ? 'activity-current' : undefined}>
              <dt>{label}</dt><dd>{numbers.format(day[key])}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

function downloadActivity(data: DailyActivity[]) {
  const csv = [
    'date_utc,registrations,posts_published,replies_published,content_removed',
    ...data.map(({ date, registrations, posts, replies, removals }) => [date, registrations, posts, replies, removals].join(',')),
  ].join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'community-activity-' + data[data.length - 1].date + '.csv'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function OverviewPage() {
  const [days, setDays] = useState(14)
  const overview = useResource<Overview>('/admin/overview?days=' + days)
  const data = overview.data

  return (
    <section className="admin-content">
      <div className="admin-heading">
        <div><h2>Overview</h2><p className="muted">Community totals and activity by UTC day.</p></div>
        <div className="admin-controls">
          <select className="admin-select" value={days} aria-label="Date range"
            onChange={(event) => setDays(Number(event.target.value))}>
            {[7, 14, 30, 90].map((days) => <option value={days} key={days}>Last {days} days</option>)}
          </select>
          <button type="button" className="button secondary" onClick={overview.refresh} disabled={overview.loading}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button type="button" className="button secondary" disabled={!data} onClick={() => data && downloadActivity(data.activity)}>
            <Download size={16} /> Export CSV
          </button>
        </div>
      </div>
      <Failure error={overview.error} retry={overview.refresh} />
      {overview.loading && !data && <Loading />}
      {data && (
        <div className="overview">
          <dl className="overview-totals">
            {totals.map(({ key, label, icon: Icon }) => (
              <div className="admin-panel overview-stat" key={key}>
                <dt><Icon size={17} aria-hidden="true" />{label}</dt>
                <dd>{numbers.format(data.totals[key])}</dd>
              </div>
            ))}
          </dl>
          <div className="overview-detail">
            <ActivityChart data={data.activity} />
            <div className="overview-side">
              <section className="admin-panel overview-stat">
                <h3><Activity size={17} aria-hidden="true" /> Active authors</h3>
                <strong>{numbers.format(data.active_authors)}</strong>
                <p className="muted">Members who posted or replied in this period.</p>
              </section>
              <section className="admin-panel">
                <h3>Most liked posts</h3>
                <p className="muted">Published in this period.</p>
                {data.popular_posts.length === 0
                  ? <p className="overview-placeholder muted">No posts with likes in this period.</p>
                  : <ul className="popular-posts">
                    {data.popular_posts.map((post) => (
                      <li key={post.id}>
                        <Link to={'/posts/' + post.id}>
                          <span><strong>{post.text}</strong><small className="muted">@{post.author}</small></span>
                          <span className="popular-likes" aria-label={post.likes + ' likes'}><Heart size={15} />{numbers.format(post.likes)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>}
              </section>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
