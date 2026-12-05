# notAnX+

Микроблог на React и FastAPI. В ленте появляются свежие посты, под каждым можно вести обсуждение и ставить отметки «Нравится». У участников есть публичные профили и роли.

## Запуск в Windows

Нужны Python 3.12+ и Node.js 22.12+.

```powershell
py -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend
```

Сайт открывается на [127.0.0.1:8000](http://127.0.0.1:8000). FastAPI отдаёт React-сборку и API. SQLite создаётся при первом запуске в `data/notanx.sqlite3`.

Для разработки запустите API с `--reload --reload-dir backend`, затем в отдельном терминале выполните `npm.cmd --prefix frontend run dev` и откройте адрес, который напечатает Vite. Vite проксирует `/api` на порт 8000.

В Linux и macOS используйте `python3 -m venv .venv`, бинарник `.venv/bin/python` и `npm`.

## Владелец и роли

Создайте владельца в отдельном терминале из корня проекта. Команда запросит пароль интерактивно.

```powershell
Push-Location backend
& ..\.venv\Scripts\python.exe -m app.bootstrap owner --name "Владелец"
Pop-Location
```

Войдите под этим аккаунтом и откройте **Управление**.

- **Роли** — создание, цвет, разрешения, порядок и удаление ролей.
- **Участники** — поиск аккаунта, выдача и снятие нескольких ролей.
- **Публикации** — удаление постов и ответов с учётом иерархии.

Разрешения всех назначенных ролей складываются с разрешениями `@everyone`. По умолчанию `@everyone` может публиковать посты, отвечать и ставить отметки. Для административных действий проверяются разрешение и самая высокая роль участника. Владелец управляет всеми ролями. Его статус создаётся только консольной командой.

## Структура и проверка

- `frontend/src/components` и `frontend/src/pages` — общие элементы и страницы React.
- `backend/app/*_api.py` — HTTP-маршруты. `auth.py`, `posts.py`, `roles.py` и `permissions.py` содержат логику приложения.
- `backend/tests` — интеграционные тесты API на отдельной SQLite-базе.

```powershell
& .\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
Push-Location backend
& ..\.venv\Scripts\python.exe -m pytest -q
Pop-Location
npm.cmd --prefix frontend run build
```

`NOTANX_DATABASE` задаёт путь к альтернативной SQLite-базе. При работе через HTTPS включите `NOTANX_SECURE_COOKIE=1`. Для стандартного локального запуска переменные окружения не нужны.
