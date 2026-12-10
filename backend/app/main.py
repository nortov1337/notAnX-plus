from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from . import accounts_api, admin_api, messages_api, posts_api
from .database import Database
from .dependencies import READ_METHODS
from .settings import Settings
from .visitors import record_visit


def create_app(settings: Settings | None = None):
    settings = settings or Settings.from_environment()
    database = Database(settings.database_path)

    @asynccontextmanager
    async def lifespan(_app):
        database.initialize()
        try:
            yield
        finally:
            database.engine.dispose()

    app = FastAPI(
        title="notAnX+",
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_url="/api/openapi.json",
    )
    app.state.database = database
    app.state.settings = settings

    @app.middleware("http")
    async def check_origin(request: Request, call_next):
        origin = request.headers.get("origin")
        host_origin = f"{request.url.scheme}://{request.url.netloc}"
        if request.method not in READ_METHODS and origin and origin != host_origin:
            return JSONResponse({"detail": "Cross-origin request rejected."}, status_code=403)
        response = await call_next(request)
        await run_in_threadpool(record_visit, request, response.status_code)
        if request.url.path.startswith("/api/") and response.headers.get("cache-control") is None:
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, error):
        errors = [{"loc": item["loc"], "msg": item["msg"]} for item in error.errors()]
        return JSONResponse({"detail": errors}, status_code=422)

    api = APIRouter(prefix="/api")

    @api.get("/health")
    def health():
        return {"status": "ok"}

    api.include_router(accounts_api.router)
    api.include_router(messages_api.router)
    api.include_router(posts_api.router)
    api.include_router(admin_api.router)
    app.include_router(api)

    frontend = settings.frontend_path
    if (frontend / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=frontend / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def frontend_route(path: str):
            if path == "api" or path.startswith("api/"):
                raise HTTPException(404, "Route not found.")
            return FileResponse(frontend / "index.html", headers={"Cache-Control": "no-cache"})

    return app


app = create_app()
