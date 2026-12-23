import sys
import types
import unittest
from unittest.mock import AsyncMock, patch

from helpers import Event, messages, module

api = types.ModuleType("astrbot.api")
api.logger = types.SimpleNamespace(warning=lambda *_: None)
star = types.ModuleType("astrbot.api.star")
star.StarTools = object
with patch.dict(sys.modules, {"astrbot.api": api, "astrbot.api.star": star}):
    friends = module("services.wca_friends")
    client = module("clients.cubing_friends")


class CubingFriendsTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.query = types.SimpleNamespace(
            search_person=AsyncMock(), API_BASE="https://example.test",
            _fetch_json=AsyncMock(return_value={"person": {"name": "Zeliang Hu (胡泽亮)"}}),
        )
        self.selection = types.SimpleNamespace(send=AsyncMock(return_value=None))
        self.service = friends.WCAFriendsService(
            self.query, {"123": "2017KUBO01"}, self.selection,
            types.SimpleNamespace(send_processing_reaction=AsyncMock()),
        )
        self.service.client.get_friends = AsyncMock()
        self.event = Event(sender="123")
        self.event.message_str = "/魔友"

    def test_parse_deduplicates_and_sorts_shared_appearances(self):
        rows = [
            {"personId": "2017KUBO01", "sharedCompetitions": 10},
            {"personId": "2008TAKA01", "personName": "Yuhei  Takagi", "sharedCompetitions": 3},
            {"personId": "2009FUSH01", "sharedCompetitions": 5},
            {"personId": "2008TAKA01", "personName": "Yuhei  Takagi", "sharedCompetitions": 4},
            {"personId": "2019YAOX01", "sharedCompetitions": True},
        ]
        self.assertEqual(client.CubingFriendsClient.parse({"data": rows}, "2017KUBO01"), [
            client.CubingFriend("2009FUSH01", "2009FUSH01", 5),
            client.CubingFriend("2008TAKA01", "Yuhei Takagi", 4),
        ])
        self.assertEqual(client.CubingFriendsClient.parse({"data": []}, "2017KUBO01"), [])
        for bad in ({}, {"data": [{}]}):
            with self.assertRaises(ValueError):
                client.CubingFriendsClient.parse(bad, "2017KUBO01")

    async def test_binding_bypasses_name_search_and_displays_ties(self):
        self.event.sender = "456"
        self.event.message_str = "/魔友"
        self.service.bindings = {"456": "2025HUZE01"}
        self.service.client.get_friends.return_value = [
            client.CubingFriend("2019JIAN54", "Lingkun Jiang (姜凌坤)", 5),
            client.CubingFriend("2019WANY36", "Yiheng Wang (王艺衡)", 5),
            client.CubingFriend("2012CHEN26", "Xinyu Chen (陈鑫雨)", 4),
        ]
        output, = await messages(self.service.handle(self.event))
        self.service.client.get_friends.assert_awaited_once_with("2025HUZE01")
        self.query.search_person.assert_not_awaited()
        self.query._fetch_json.assert_awaited_once_with("https://example.test/persons/2025HUZE01")
        self.assertEqual(output.splitlines(), [
            "Zeliang Hu（胡泽亮） （2025HUZE01）｜最亲密魔友：",
            "1. Lingkun Jiang (姜凌坤)（2019JIAN54） · 5 场",
            "1. Yiheng Wang (王艺衡)（2019WANY36） · 5 场",
            "3. Xinyu Chen (陈鑫雨)（2012CHEN26） · 4 场",
        ])

    async def test_ambiguous_name_continues_original_command(self):
        self.event.message_str = "/魔友 小明"
        people = [{"name": "小明", "wca_id": i} for i in ("2017KUBO01", "2008TAKA01")]
        self.query.search_person.return_value = people
        self.assertEqual(await messages(self.service.handle(self.event)), [])
        self.assertEqual(self.selection.send.await_args.args[-1], "friends")
        self.service.client.get_friends.return_value = []
        await messages(self.service.handle(self.event, selected=people[1]))
        self.service.client.get_friends.assert_awaited_once_with("2008TAKA01")

    async def test_timeout_distinct_from_empty_and_not_found(self):
        for result, expected in (([], "暂无同场"), (None, "暂未收录")):
            self.service.client.get_friends.return_value = result
            output, = await messages(self.service.handle(self.event))
            self.assertIn(expected, output)
        self.service.client.get_friends.side_effect = TimeoutError
        output, = await messages(self.service.handle(self.event))
        self.assertIn("暂时查不到", output)
