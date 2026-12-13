import { Link } from 'react-router-dom'
import { EmptyState } from '../components/ui'

export function NotFoundPage({ what = 'page' }: { what?: string }) {
  return (
    <EmptyState title={`We can't find that ${what}`}>
      <p>It may have been deleted, or the link may be wrong.</p>
      <Link to="/" className="btn-primary">
        Go to the feed
      </Link>
    </EmptyState>
  )
}
