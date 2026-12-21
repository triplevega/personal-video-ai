import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient

from backend.app import reference_discovery as refs
from backend.app.main import app


class ReferenceDiscoveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_no_key_means_no_brave_call(self):
        with patch.object(refs, "get_json", new_callable=AsyncMock) as fetch:
            self.assertEqual(await refs.discover(None, "artstation", "hall", ""), ("artstation", "key_required", []))
            fetch.assert_not_awaited()

    async def test_brave_calls_only_index_and_accepts_artwork_pages(self):
        async def handler(request):
            self.assertEqual(request.url.host, "api.search.brave.com")
            self.assertEqual(request.headers["X-Subscription-Token"], "test-key-not-real")
            self.assertIn("site:artstation.com", request.url.params["q"])
            self.assertEqual(request.url.params["safesearch"], "strict")
            thumbnail = {"src":"https://imgs.search.brave.com/example.jpg"}
            return httpx.Response(200, json={"results":[
                {"title":"Hall <b>test</b>", "url":"https://www.artstation.com/artwork/example", "thumbnail":thumbnail},
                {"title":"Wrong domain", "url":"https://www.artstation.com.example.net/artwork/example", "thumbnail":thumbnail},
                {"title":"Unexpected preview", "url":"https://www.artstation.com/artwork/other",
                 "thumbnail":{"src":"http://127.0.0.1/image.jpg"}},
            ]})
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            _, status, items = await refs.discover(client, "artstation", "hall", "test-key-not-real")
        self.assertEqual(status, "ok")
        self.assertEqual([x["title"] for x in items], ["Hall test"])

    def test_commons_attribution_and_order(self):
        def row(n):
            return {"title":f"File:Hall_{n}.jpg","index":n,"imageinfo":[{
                "mime":"image/jpeg","descriptionurl":f"https://commons.wikimedia.org/wiki/File:Hall_{n}.jpg",
                "thumburl":f"https://thumb.wikimedia.org/thumbnails/{n}.jpg",
                "extmetadata":{"Artist":{"value":"<b>Jane &amp; John</b>"},"LicenseShortName":{"value":"CC BY 4.0"},
                               "LicenseUrl":{"value":"https://creativecommons.org/licenses/by/4.0/"}},
            }]}
        first, second = refs.commons_entries({"query":{"pages":[row(9),row(2)]}})
        self.assertEqual(first["title"], "Hall 2")
        self.assertEqual(second["credit"],"Jane & John")
        self.assertEqual(second["license"],"CC BY 4.0")

    async def test_openverse_keeps_the_commons_source(self):
        item = {"foreign_landing_url":"https://commons.wikimedia.org/w/index.php?curid=12","source":"wikimedia",
                "title":"Hall","creator":"Jane","license":"by-sa","license_version":"4.0",
                "thumbnail":"https://api.openverse.org/v1/images/01455ab5-aa86-4e0c-86f0-220db36f6344/thumb/"}
        with patch.object(refs, "get_json", new_callable=AsyncMock) as fetch:
            fetch.return_value={"results":[item, {**item,"mature":True}]}
            _, status, items = await refs.discover(None,"commons","hall","")
        self.assertEqual(fetch.await_args.args[2]["page_size"],20)
        self.assertEqual(status,"ok")
        self.assertEqual(len(items),1)
        self.assertEqual(items[0]["license"],"CC BY-SA 4.0")

    def test_filmgrab_ignores_offsite_page(self):
        entries = refs.filmgrab_entries({"posts":[
            {"title":"Wrong","URL":"https://example.com/","featured_image":"https://film-grab.com/wp-content/img.jpg"},
            {"title":"Film","URL":"https://film-grab.com/2020/08/18/film/","featured_image":"https://film-grab.com/wp-content/img.jpg"},
        ]})
        self.assertEqual([x["title"] for x in entries], ["Film"])

    def test_foreign_origin_never_triggers_a_search(self):
        with TestClient(app) as client:
            response=client.post("/api/references/discover", headers={"Origin":"https://example.com"}, json={"query":"film","sources":["filmgrab"]})
        self.assertEqual(response.status_code,403)
