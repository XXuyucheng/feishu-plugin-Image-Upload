from pathlib import Path

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.plan import QueueFile, build_plan
from app.watermark import apply_watermark

HOST = "127.0.0.1"
PORT = 5173
UI_DIST = Path(__file__).resolve().parent.parent / "ui" / "dist"

app = FastAPI()


class PlanFile(BaseModel):
    name: str
    size: int
    type: str = ""


class PlanRequest(BaseModel):
    files: list[PlanFile]
    record_ids: list[str] = Field(alias="recordIds")
    start_row: int = Field(alias="startRow")
    mode: str
    existing_names: dict[str, list[str]] = Field(default_factory=dict, alias="existingNames")
    grouped: bool = False

    model_config = {"populate_by_name": True}


@app.post("/api/plan")
def create_plan(body: PlanRequest) -> dict[str, object]:
    result = build_plan(
        [QueueFile(name=item.name, size=item.size, type=item.type) for item in body.files],
        body.record_ids,
        body.start_row,
        body.mode,
        body.existing_names,
        body.grouped,
    )
    return {
        "ok": result.ok,
        "reason": result.reason,
        "skipped": list(result.skipped),
        "rows": [
            {
                "rowNumber": row.row_number,
                "recordId": row.record_id,
                "fileName": row.file_name,
                "existingNames": list(row.existing_names),
                "resultNames": list(row.result_names),
                "removedNames": list(row.removed_names),
                "mode": row.mode,
            }
            for row in result.rows
        ],
    }


@app.post("/api/watermark")
async def create_watermark(
    file: UploadFile = File(...),
    text: str = Form(""),
    position: str = Form("bottom-right"),
    color: str = Form("#FFFFFF"),
    opacity: float = Form(0.45),
    size: int = Form(32),
) -> Response:
    data = await file.read()
    try:
        output, media = apply_watermark(
            data,
            filename=file.filename or "",
            text=text,
            position=position,
            color=color,
            opacity=opacity,
            size=size,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(content=output, media_type=media)


def mount_ui() -> None:
    if any(getattr(route, "name", None) == "ui" for route in app.routes):
        return
    if not (UI_DIST / "index.html").is_file():
        return
    app.mount("/", StaticFiles(directory=UI_DIST, html=True), name="ui")


def main() -> None:
    if not (UI_DIST / "index.html").is_file():
        raise SystemExit("先在 ui 目录执行 npm run build，再启动服务。")
    mount_ui()
    uvicorn.run(app, host=HOST, port=PORT)


mount_ui()


if __name__ == "__main__":
    main()
