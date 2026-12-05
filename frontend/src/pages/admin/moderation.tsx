import { AudioLines } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Empty } from '../../components/common'
import { PostsList } from '../../components/posts'
import { usePage } from '../../resources'
import type { Post } from '../../types'

export function ModerationPage() {
  const [query, setQuery] = useState('')
  const posts = usePage<Post>('/admin/posts' + (query ? '?' + query : ''))

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const query = new URLSearchParams()
    for (const [key, value] of form) {
      if (typeof value === 'string' && value.trim()) query.set(key, value.trim())
    }
    setQuery(query.toString())
  }

  return (
    <>
      <div className="moderation-heading">
        <div className="admin-heading">
          <div><h2>Posts</h2><p className="muted">Latest posts and replies from the community.</p></div>
        </div>
        <form className="fields moderation-filters" aria-label="Filter posts" onSubmit={applyFilters} onReset={() => setQuery('')}>
          <label>Post text<input type="search" name="q" maxLength={280} placeholder="Search post text" /></label>
          <label>Author<input type="search" name="author" maxLength={25} placeholder="@username" /></label>
          <label>Content type
            <select name="kind">
              <option value="">All content</option>
              <option value="posts">Posts</option>
              <option value="replies">Replies</option>
            </select>
          </label>
          <div className="form-actions">
            <button type="submit" className="button secondary">Apply filters</button>
            <button type="reset" className="button">Reset</button>
          </div>
        </form>
      </div>
      <PostsList posts={posts} empty={<Empty icon={<AudioLines size={26} />} title={query ? 'No matching posts' : 'No posts yet'} />} />
    </>
  )
}
