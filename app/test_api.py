import unittest
from io import BytesIO

from fastapi.testclient import TestClient
from PIL import Image

from app.main import app


def jpeg_bytes() -> bytes:
    output = BytesIO()
    Image.new("RGB", (8, 8), "black").save(output, format="JPEG")
    return output.getvalue()


class ApiTest(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_plan_returns_append_rows(self) -> None:
        response = self.client.post(
            "/api/plan",
            json={
                "files": [{"name": "new.jpg", "size": 12, "type": "image/jpeg"}],
                "recordIds": ["rec-1"],
                "startRow": 1,
                "mode": "append",
                "existingNames": {"rec-1": ["old.jpg"]},
                "grouped": False,
            },
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["rows"][0]["resultNames"], ["old.jpg", "new.jpg"])
        self.assertEqual(body["rows"][0]["recordId"], "rec-1")

    def test_plan_blocks_grouped_view(self) -> None:
        response = self.client.post(
            "/api/plan",
            json={
                "files": [{"name": "new.jpg", "size": 12, "type": "image/jpeg"}],
                "recordIds": ["rec-1"],
                "startRow": 1,
                "mode": "append",
                "grouped": True,
            },
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertFalse(body["ok"])
        self.assertIn("分组", body["reason"])
        self.assertEqual(body["rows"], [])

    def test_watermark_returns_jpeg(self) -> None:
        response = self.client.post(
            "/api/watermark",
            files={"file": ("phone.jpg", jpeg_bytes(), "image/jpeg")},
            data={"text": "W", "opacity": "1"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers["content-type"].startswith("image/jpeg"))
        self.assertTrue(response.content.startswith(b"\xff\xd8"))

    def test_watermark_rejects_pdf(self) -> None:
        response = self.client.post(
            "/api/watermark",
            files={"file": ("note.pdf", b"%PDF-1.4", "application/pdf")},
            data={"text": "W"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("jpg", response.json()["detail"])

    def test_probe_page_is_served_with_the_api(self) -> None:
        response = self.client.get("/")
        if response.status_code == 404:
            self.skipTest("ui dist not built")
        self.assertEqual(response.status_code, 200)
        self.assertIn("附件预览", response.text)


if __name__ == "__main__":
    unittest.main()
