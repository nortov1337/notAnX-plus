# notAnX+

A microblog built with React and FastAPI. The feed shows the latest posts, and members can reply to and like each post. Members have public profiles and roles.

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
- **Reports** is the moderation queue for posts and replies reported by signed-in members. Deleting content closes its open reports.
- **Audit log** records role and assignment changes, moderator removals, and dismissed reports from the time the feature is installed.

Each member gets the combined permissions of their assigned roles and `@everyone`. By default, `@everyone` can post, reply, and like posts. Administrative actions require the appropriate permission and are subject to the member's highest role. `Owner` sits at the top of the hierarchy and includes every permission, including the ability to configure `@everyone`. The site locks the role's settings, order, and membership. Use the same `NOTANX_DATABASE` setting as the server when granting the role.

On upgrade, an existing owner account keeps its login and receives the protected role automatically.

Existing moderators can access **Reports**. The owner can grant **View analytics** and **View audit log** separately through **Roles**.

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
