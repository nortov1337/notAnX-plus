import { Bookmark, LogIn } from 'lucide-react'
import { Link } from 'react-router'
import { Empty, Loading } from '../components/common'
import { PostsList } from '../components/posts'
import { usePage } from '../resources'
import { useSession } from '../session'
import type { Post } from '../types'

export function Bookmarks() {
  const { account, loading } = useSession()
  const posts = usePage<Post>('/bookmarks', !loading && account !== null)

  return (
    <>
      <header className="page-header"><h1>Bookmarks</h1></header>
      {loading ? <Loading /> : account ? (
        <PostsList posts={posts} bookmarks empty={
          <Empty icon={<Bookmark size={27} />} title="No bookmarks yet">
            Choose Save in a post’s menu to find it here later.
          </Empty>
        } />
      ) : (
        <Empty icon={<Bookmark size={27} />} title="Sign in to view your bookmarks">
          <Link className="button secondary" to="/login" state={{ from: '/bookmarks' }}>
            <LogIn size={17} /> Sign in
          </Link>
        </Empty>
      )}
    </>
  )
}
