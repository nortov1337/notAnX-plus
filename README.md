# notAnX+

notAnX+ is a Twitter-style social platform for sharing short posts and joining conversations. Catch up on the latest posts in the timeline, follow other members, and switch the feed to posts from people you follow. Search for a topic, and jump into a thread with a reply or a like.

Members have public profiles, and community admins can manage roles, permissions, and reports. Built with React, TypeScript, and FastAPI, with SQLite for storage.

## Running on Windows

You need Python 3.12+ and Node.js 22.12+.

```powershell
py -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend
```

Open [127.0.0.1:8000](http://127.0.0.1:8000). FastAPI serves the React build and the API. The SQLite database is created at `data/notanx.sqlite3` on first launch.

For development, start the API with `--reload --reload-dir backend`. In a separate terminal, run `npm.cmd --prefix frontend run dev` and open the URL printed by Vite. Vite proxies `/api` requests to port 8000.

On Linux and macOS, use `python3 -m venv .venv`, `.venv/bin/python`, and `npm`.

## Owner and roles

Register a regular account on the site, then grant it the built-in `Owner` role from the command line. From the project root, replace `@username` with that account's username.

```powershell
Push-Location backend
& ..\.venv\Scripts\python.exe -m app.bootstrap grant-owner '@username'
Pop-Location
```

Sign in with this account and open **Admin** from the account menu.

- **Overview** shows community totals, daily registrations and content activity, active authors, and popular posts. Export the selected activity range as a CSV with UTC dates.
- **Roles** lets you create, reorder, and delete roles and configure their colors and permissions.
- **Members** lets you search for accounts, filter by assigned role, and assign or remove multiple roles.
- **Posts** lets you filter posts and replies by text and author and delete them according to the role hierarchy.
- **Reports** is the moderation queue for posts and replies reported by signed-in members. **Review reports** allows opening the queue and dismissing reports according to the role hierarchy. Removing reported content also requires **Moderate posts**. Deleting content closes its open reports.
- **Audit log** records role and assignment changes, moderator removals, and dismissed reports from the time the feature is installed.
- **Info** shows visitor IPv4 and IPv6 addresses, request counts, first and last activity, browser headers from the latest request, and the accounts observed at each address. Account suggestions use authenticated activity. Several accounts may share an IP. This tab requires **View visitor info**, which only the Owner has by default.

Each member gets the combined permissions of their assigned roles and `@everyone`. By default, `@everyone` can post, reply, and like posts. Administrative actions require the appropriate permission and are subject to the member's highest role. `Owner` sits at the top of the hierarchy and includes every permission, including the ability to configure `@everyone`. The site locks the role's settings, order, and membership. Use the same `NOTANX_DATABASE` setting as the server when granting the role.

On upgrade, an existing owner account keeps its login and receives the protected role automatically.

On upgrade, roles with **Moderate posts** receive **Review reports**. These permissions can then be configured independently through **Roles**.

## Friends and messages

Profiles have **Add friend** and **Message** buttons. Friend requests are accepted or declined from the requester's profile or from the **Friend requests** card on your own profile; the account menu shows how many requests are waiting. The profile stat line counts friends alongside followers and following.

**Messages** in the sidebar lists conversations with unread counts and opens a private thread with any member. Messages are plain text up to 2000 characters; conversations are polled while open.

**Settings → Privacy** controls who can message you and who can send you friend requests: **Everyone**, **Friends of friends** (your friends and people who share a friend with you), or **Nobody**. The rules are checked on the server, so a blocked sender cannot bypass them through the API.

## Sessions and account deletion

In **Settings → Security**, members can sign out all devices, including the current one. In **Settings → Your data**, members can delete their account after confirming their password. Deletion removes their sessions, profile, posts, replies, likes, follows, friend requests, friendships, conversations, messages, reports, and links between their account and visitor IPs. Replies by other members move to the nearest surviving parent or the feed if there is no surviving parent. The existing administrative audit log and aggregate IP statistics are retained. The final Owner must grant the role to another account before deleting theirs.

Visitor statistics begin when this version starts recording traffic. When running behind a reverse proxy, set Uvicorn's `--forwarded-allow-ips` to the addresses of the trusted proxies. The public-facing proxy must overwrite client-supplied forwarding headers with the address it observes. **Info** uses the client address resolved by Uvicorn.

## Project structure and checks

- `frontend/src/components` contains shared React components and `frontend/src/pages` contains pages.
- `backend/app/*_api.py` defines the HTTP routes. The application logic lives in `auth.py`, `posts.py`, `roles.py`, and `permissions.py`.
- `backend/tests` contains API integration tests that run against a separate SQLite database.

```powershell
& .\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
Push-Location backend
& ..\.venv\Scripts\python.exe -m pytest -q
Pop-Location
npm.cmd --prefix frontend run build
```

Set `NOTANX_DATABASE` to use a different SQLite database path. Set `NOTANX_SECURE_COOKIE=1` when serving the app over HTTPS. The standard local setup requires no environment variables.
