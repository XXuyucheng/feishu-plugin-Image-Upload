from dataclasses import dataclass

MAX_BYTES = 20 * 1024 * 1024
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}
IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif")


@dataclass(frozen=True)
class QueueFile:
    name: str
    size: int
    type: str = ""


@dataclass(frozen=True)
class PlanRow:
    row_number: int
    record_id: str
    file_name: str
    existing_names: tuple[str, ...]
    result_names: tuple[str, ...]
    removed_names: tuple[str, ...]
    mode: str


@dataclass(frozen=True)
class WritePlan:
    ok: bool
    reason: str
    rows: tuple[PlanRow, ...] = ()
    skipped: tuple[str, ...] = ()


def build_plan(
    files: list[QueueFile],
    record_ids: list[str],
    start_row: int,
    mode: str,
    existing_names: dict[str, list[str]],
    grouped: bool,
) -> WritePlan:
    if grouped:
        return WritePlan(ok=False, reason="当前视图有分组，不能按起始行写入。")
    if mode not in {"append", "replace"}:
        return WritePlan(ok=False, reason="写入模式必须是追加或替换。")
    if start_row < 1:
        return WritePlan(ok=False, reason="起始行必须从 1 开始。")

    accepted: list[QueueFile] = []
    skipped: list[str] = []
    for item in files:
        if is_plan_image(item):
            accepted.append(item)
        else:
            skipped.append(item.name)
    skipped_names = tuple(skipped)
    if not accepted:
        return WritePlan(ok=False, reason="没有可写入的图片。", skipped=skipped_names)

    last_row = start_row + len(accepted) - 1
    if last_row > len(record_ids):
        return WritePlan(
            ok=False,
            reason=f"可见行不够，不会新建记录。要写到第 {last_row} 行，当前读到 {len(record_ids)} 条记录。",
            skipped=skipped_names,
        )

    rows: list[PlanRow] = []
    for offset, item in enumerate(accepted):
        row_number = start_row + offset
        record_id = record_ids[row_number - 1]
        current = tuple(existing_names.get(record_id, []))
        if mode == "append":
            result = (*current, item.name)
            removed: tuple[str, ...] = ()
        else:
            result = (item.name,)
            removed = current
        rows.append(
            PlanRow(
                row_number=row_number,
                record_id=record_id,
                file_name=item.name,
                existing_names=current,
                result_names=result,
                removed_names=removed,
                mode=mode,
            )
        )
    return WritePlan(ok=True, reason="", rows=tuple(rows), skipped=skipped_names)


def is_plan_image(item: QueueFile) -> bool:
    if item.size > MAX_BYTES:
        return False
    if item.type in IMAGE_TYPES:
        return True
    name = item.name.lower()
    return name.endswith(IMAGE_EXTENSIONS)
