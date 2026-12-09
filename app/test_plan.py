import unittest

from app.plan import QueueFile, build_plan


def image(name: str, size: int = 100) -> QueueFile:
    return QueueFile(name=name, size=size, type="image/jpeg")


class BuildPlanTest(unittest.TestCase):
    def test_grouped_view_blocks_without_rows(self) -> None:
        plan = build_plan(
            files=[image("a.jpg")],
            record_ids=["r1"],
            start_row=1,
            mode="append",
            existing_names={"r1": ["old.jpg"]},
            grouped=True,
        )
        self.assertFalse(plan.ok)
        self.assertEqual(plan.rows, ())
        self.assertIn("分组", plan.reason)

    def test_start_row_must_begin_at_one(self) -> None:
        plan = build_plan(
            files=[image("a.jpg")],
            record_ids=["r1"],
            start_row=0,
            mode="append",
            existing_names={},
            grouped=False,
        )
        self.assertFalse(plan.ok)
        self.assertEqual(plan.rows, ())

    def test_not_enough_visible_rows_blocks_the_whole_batch(self) -> None:
        plan = build_plan(
            files=[image("a.jpg"), image("b.jpg")],
            record_ids=["r1"],
            start_row=1,
            mode="append",
            existing_names={"r1": []},
            grouped=False,
        )
        self.assertFalse(plan.ok)
        self.assertEqual(plan.rows, ())
        self.assertIn("新建", plan.reason)
        self.assertIn("要写到第 2 行", plan.reason)
        self.assertIn("当前读到 1 条记录", plan.reason)

    def test_last_two_rows_are_enough_for_two_images(self) -> None:
        record_ids = [f"r{index}" for index in range(1, 11)]
        plan = build_plan(
            files=[image("a.jpg"), image("b.jpg")],
            record_ids=record_ids,
            start_row=9,
            mode="append",
            existing_names={},
            grouped=False,
        )
        self.assertTrue(plan.ok)
        self.assertEqual([row.row_number for row in plan.rows], [9, 10])
        self.assertEqual([row.record_id for row in plan.rows], ["r9", "r10"])

    def test_append_places_one_image_per_visible_row_from_start(self) -> None:
        plan = build_plan(
            files=[image("new-a.jpg"), image("new-b.jpg")],
            record_ids=["r1", "r2", "r3"],
            start_row=2,
            mode="append",
            existing_names={"r2": ["old.jpg"], "r3": []},
            grouped=False,
        )
        self.assertTrue(plan.ok)
        self.assertEqual([row.row_number for row in plan.rows], [2, 3])
        self.assertEqual([row.record_id for row in plan.rows], ["r2", "r3"])
        self.assertEqual(plan.rows[0].result_names, ("old.jpg", "new-a.jpg"))
        self.assertEqual(plan.rows[0].removed_names, ())
        self.assertEqual(plan.rows[1].result_names, ("new-b.jpg",))

    def test_replace_lists_only_the_new_name_and_the_removed_names(self) -> None:
        plan = build_plan(
            files=[image("new.jpg")],
            record_ids=["r1"],
            start_row=1,
            mode="replace",
            existing_names={"r1": ["old-a.jpg", "old-b.jpg"]},
            grouped=False,
        )
        self.assertTrue(plan.ok)
        self.assertEqual(plan.rows[0].result_names, ("new.jpg",))
        self.assertEqual(plan.rows[0].removed_names, ("old-a.jpg", "old-b.jpg"))

    def test_queue_with_no_images_is_blocked(self) -> None:
        plan = build_plan(
            files=[QueueFile(name="note.pdf", size=10, type="application/pdf")],
            record_ids=["r1"],
            start_row=1,
            mode="append",
            existing_names={},
            grouped=False,
        )
        self.assertFalse(plan.ok)
        self.assertEqual(plan.rows, ())
        self.assertEqual(plan.skipped, ("note.pdf",))

    def test_non_images_and_oversized_files_do_not_take_rows(self) -> None:
        plan = build_plan(
            files=[
                QueueFile(name="note.pdf", size=10, type="application/pdf"),
                image("ok.jpg"),
                image("big.jpg", size=20 * 1024 * 1024 + 1),
            ],
            record_ids=["r1", "r2"],
            start_row=1,
            mode="append",
            existing_names={},
            grouped=False,
        )
        self.assertTrue(plan.ok)
        self.assertEqual([row.file_name for row in plan.rows], ["ok.jpg"])
        self.assertEqual(plan.skipped, ("note.pdf", "big.jpg"))


if __name__ == "__main__":
    unittest.main()
