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

From the project root, run these commands in a separate terminal to create the owner account. The command prompts for a password.

```powershell
Push-Location backend
& ..\.venv\Scripts\python.exe -m app.bootstrap owner --name "Owner"
Pop-Location
```

Sign in with this account and open **Admin**.

- **Roles** lets you create, reorder, and delete roles and configure their colors and permissions.
- **Members** lets you search for accounts and assign or remove multiple roles.
- **Posts** lets you delete posts and replies according to the role hierarchy.

Each member gets the combined permissions of their assigned roles and `@everyone`. By default, `@everyone` can post, reply, and like posts. Administrative actions require the appropriate permission and are subject to the member's highest role. The owner can manage all roles. The owner account can only be created from the command line.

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
