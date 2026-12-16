"""Host parsing for the Linux and Windows app. Skipped without pywebview."""
import unittest

try:
    import pocketlab_app
except ImportError:
    pocketlab_app = None


@unittest.skipUnless(pocketlab_app, "pywebview is not installed")
class EndpointTests(unittest.TestCase):
    def test_endpoint(self):
        view = "/view/" + "0" * 32
        cases = {
            "research-mac": "http://research-mac:8766/feed",
            "100.64.1.2:9000": "http://100.64.1.2:9000/feed",
            "http://lab.example.ts.net/": "http://lab.example.ts.net:8766/feed",
            "lab" + view: "http://lab:8766" + view + "/feed",
            "https://lab": None,
            "user@lab": None,
            "lab:70000": None,
            "lab/other": None,
            "bad host": None,
        }
        for text, url in cases.items():
            self.assertEqual(pocketlab_app.endpoint(text), url, text)


if __name__ == "__main__":
    unittest.main()
