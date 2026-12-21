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
                "url":"https://upload.wikimedia.org/wikipedia/commons/7/7f/Hall.jpg"}
        with patch.object(refs, "get_json", new_callable=AsyncMock) as fetch:
            fetch.return_value={"results":[item, {**item,"mature":True}]}
            _, status, items = await refs.discover(None,"commons","hall","")
        self.assertEqual(fetch.await_args.args[2]["page_size"],20)
        self.assertEqual(status,"ok")
        self.assertEqual(len(items),1)
        self.assertEqual(items[0]["license"],"CC BY-SA 4.0")
        self.assertIn("/500px-Hall.jpg",items[0]["preview"])

    def test_filmgrab_ignores_offsite_page(self):
        entries = refs.filmgrab_entries({"posts":[
            {"title":"Wrong","URL":"https://example.com/","featured_image":"https://film-grab.com/wp-content/img.jpg"},
            {"title":"Film","URL":"https://film-grab.com/2020/08/18/film/","featured_image":"https://film-grab.com/wp-content/img.jpg"},
        ]})
        self.assertEqual([x["title"] for x in entries], ["Film"])

    async def test_old_openverse_card_recovers_from_original_commons_page(self):
        old = "https://api.openverse.org/v1/images/01455ab5-aa86-4e0c-86f0-220db36f6344/thumb/"
        page = "https://commons.wikimedia.org/w/index.php?curid=166363863"
        media = "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Hall.jpg/500px-Hall.jpg"
        raster = b"\xff\xd8\xfftestfixture"
        def handler(request):
            if request.url.host == "commons.wikimedia.org":
                self.assertEqual(request.url.params["pageids"],"166363863")
                return httpx.Response(200,json={"query":{"pages":[{"imageinfo":[{"thumburl":media}]}]}})
            self.assertEqual(str(request.url),media)
            return httpx.Response(200,headers={"Content-Type":"image/jpeg"},content=raster)
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            self.assertEqual(await refs.fetch_preview(client,old,page),(raster,"image/jpeg"))

    async def test_preview_follows_only_allowed_raster_redirects(self):
        initial="https://film-grab.com/wp-content/uploads/2025/03/Test.jpg"
        async def handler(request):
            self.assertEqual(str(request.url),initial)
            return httpx.Response(302,headers={"Location":"https://example.net/private.jpg"})
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            self.assertIsNone(await refs.image_bytes(client,initial))

    def test_preview_endpoint_serves_the_result_as_same_origin_raster(self):
        with patch.object(refs,"fetch_preview",new_callable=AsyncMock) as fetch:
            fetch.return_value=(b"\xff\xd8\xfftestfixture","image/jpeg")
            with TestClient(app) as client:
                # The mock handles the provider response; this checks the actual app route.
                with patch.dict("os.environ",{"ALL_PROXY":"","all_proxy":""}):
                    response=client.get("/api/references/preview",params={
                        "preview":"https://film-grab.com/wp-content/uploads/2025/03/Test.jpg"})
            self.assertEqual(response.status_code,200)
            self.assertEqual(response.headers["content-type"],"image/jpeg")
            self.assertEqual(response.headers["cross-origin-resource-policy"],"same-origin")

    async def test_commons_loads_more_than_twenty_from_public_pages(self):
        def row(n):
            return {"title":f"Hall {n}","source":"wikimedia",
                    "foreign_landing_url":f"https://commons.wikimedia.org/w/index.php?curid={n}",
                    "url":f"https://upload.wikimedia.org/wikipedia/commons/7/7f/Hall_{n}.jpg"}
        def mock(request):
            self.assertEqual(request.url.params["page_size"],"20")
            page=int(request.url.params.get("page","1"))
            self.assertLessEqual(page,3)
            return httpx.Response(200,json={"page_count":10,
                "results":[row(n) for n in range(page*20,page*20+20)]})
        async with httpx.AsyncClient(transport=httpx.MockTransport(mock)) as client:
            _,status,rows = await refs.discover(client,"commons","hall","")
        self.assertEqual(status,"ok")
        self.assertEqual(len(rows),60)

    async def test_export_resolves_old_sources_in_one_metadata_request(self):
        one="https://commons.wikimedia.org/w/index.php?curid=12"
        two="https://commons.wikimedia.org/w/index.php?curid=13"
        calls=[]
        def handler(request):
            calls.append(request)
            self.assertEqual(request.url.params["pageids"],"12|13")
            return httpx.Response(200,json={"query":{"pages":[
                {"pageid":12,"imageinfo":[{"thumburl":"https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/test.jpg/500px-test.jpg?utm_source=x"}]},
                {"pageid":13,"imageinfo":[{"thumburl":"https://example.net/not-a-commons-preview.jpg"}]},
            ]}})
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            result=await refs.original_commons_previews(client,[one,two,"https://example.net/"])
        self.assertEqual(len(calls),1)
        self.assertEqual(result,{one:"https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/test.jpg/500px-test.jpg"})

    async def test_next_pages_are_bounded_and_keep_provider_order(self):
        requests=[]
        def mock(request):
            page=int(request.url.params.get("page","1"));requests.append(page)
            row={"title":f"Hall {page}","source":"wikimedia",
                 "foreign_landing_url":f"https://commons.wikimedia.org/w/index.php?curid={page}",
                 "url":f"https://upload.wikimedia.org/wikipedia/commons/7/7f/Hall_{page}.jpg"}
            return httpx.Response(200,json={"page_count":10,"results":[row]})
        async with httpx.AsyncClient(transport=httpx.MockTransport(mock)) as client:
            cursor={}
            _,_,first=await refs.discover(client,"commons","hall","",1,cursor)
            self.assertEqual(requests,[1,2,3])
            self.assertEqual(cursor,{"commons":4})
            more={}
            _,_,later=await refs.discover(client,"commons","hall","",cursor["commons"],more)
            self.assertEqual(requests,[1,2,3,4,5])
            self.assertEqual(more,{"commons":6})
            self.assertTrue(set(x["page"] for x in first).isdisjoint(x["page"] for x in later))

    def test_renewal_never_passes_a_brave_key_or_searches_artstation(self):
        with patch.object(refs,"discover",new_callable=AsyncMock) as discover:
            discover.return_value=("filmgrab","ok",[])
            with TestClient(app) as client, patch.dict("os.environ",{"ALL_PROXY":"","all_proxy":""}):
                response=client.post("/api/references/discover",headers={"x-vstudio-brave-key":"not-a-real-key"},json={
                     "query":"robot","sources":["filmgrab","artstation"],"cursor":{"filmgrab":2,"artstation":2}})
            self.assertEqual(response.status_code,200)
            discover.assert_awaited_once()
            self.assertEqual(discover.await_args.args[1:5],("filmgrab","robot","",2))

    async def test_exact_french_subject_can_broaden_and_keep_next_page(self):
        queries=[]
        def mock(request):
            q=request.url.params["q"];queries.append(q)
            page=int(request.url.params.get("page","1"))
            row={"title":f"Ruelle {page}","source":"wikimedia",
                 "foreign_landing_url":f"https://commons.wikimedia.org/w/index.php?curid={page}",
                 "url":f"https://upload.wikimedia.org/wikipedia/commons/7/7f/Ruelle_{page}.jpg"}
            return httpx.Response(200,json={"page_count":10,"results":[] if q=="ruelle atypique" else [row]})
        async with httpx.AsyncClient(transport=httpx.MockTransport(mock)) as client:
            cursor={};variants={}
            _,status,rows=await refs.discover(client,"commons","ruelle atypique","",1,cursor,variants)
            self.assertEqual(status,"ok")
            self.assertEqual(queries,["ruelle atypique","ruelle","ruelle","ruelle"])
            self.assertEqual(variants,{"commons":"ruelle"})
            self.assertEqual(cursor,{"commons":4,"commons_simple":True})
            _,_,more=await refs.discover(client,"commons","ruelle atypique","",4,{},variants,True)
            self.assertEqual(len(more),2)
            self.assertTrue(set(x["page"] for x in rows).isdisjoint(x["page"] for x in more))

    async def test_rate_limit_uses_commons_category_no_second_openverse_request(self):
        calls=[]
        def mock(request):
            calls.append(request)
            if request.url.host=="api.openverse.org":
                return httpx.Response(429)
            self.assertEqual(request.url.params["gcmtitle"],"Category:Alleys")
            return httpx.Response(200,json={"query":{"pages":[{"title":"File:Alley.jpg","imageinfo":[{
                 "mime":"image/jpeg","descriptionurl":"https://commons.wikimedia.org/wiki/File:Alley.jpg",
                 "thumburl":"https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Alley.jpg/500px-Alley.jpg"}]}]}})
        async with httpx.AsyncClient(transport=httpx.MockTransport(mock)) as client:
            variants={}
            _,status,rows=await refs.discover(client,"commons","ruelle atypique","",1,{},variants)
            self.assertEqual(len(calls),2)
            self.assertEqual(status,"ok")
            self.assertEqual(rows[0]["title"],"Alley")
            self.assertEqual(variants,{"commons":"Ruelles"})

    def test_foreign_origin_never_triggers_a_search(self):
        with TestClient(app) as client:
            response=client.post("/api/references/discover", headers={"Origin":"https://example.com"}, json={"query":"film","sources":["filmgrab"]})
        self.assertEqual(response.status_code,403)
