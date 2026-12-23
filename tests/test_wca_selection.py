import ast
import copy
import importlib
import sys
import types
import unittest
from unittest.mock import patch

from helpers import ROOT, Event, Plain, Reply, At, Image, module, service_module

photo = service_module()
api = types.ModuleType("astrbot.api")
api.logger = types.SimpleNamespace(warning=lambda *args: None)
event_module = types.ModuleType("astrbot.api.event")
event_module.filter = types.SimpleNamespace(CustomFilter=object)
components = types.ModuleType("astrbot.api.message_components")
components.Plain, components.Reply, components.At, components.Image = Plain, Reply, At, Image
with patch.dict(sys.modules, {"astrbot": types.ModuleType("astrbot"), "astrbot.api": api, "astrbot.api.event": event_module, "astrbot.api.message_components": components, "wca_photo_test_plugin.services.wca_photo": photo}):
    selection = module("services.wca_selection")
lookup = module("core.wca_person_lookup")


def person(name, records, competitions):
    return {"person": {"name": name, "wca_id": name}, "personal_records": records, "competition_count": competitions}


def valid(best=100):
    return {"single": {"best": best}}


class SortTests(unittest.TestCase):
    def test_counts_valid_events_once_and_keeps_ties_stable(self):
        people = [person("a", {"333": valid()}, 9), person("b", {"333": valid(), "222": {"single": {"best": -1}, "average": {"best": 200}}}, 1), person("c", {"333": valid(), "222": {"single": {"best": 0}}}, 50)]
        self.assertEqual([p["person"]["name"] for p in lookup.WCAPersonLookupService.sort_persons(people)], ["b", "a", "c"])

    def test_missing_records_falls_back_to_competitions(self):
        people = [person("a", {"333": valid()}, 1), person("b", None, 5), person("c", {}, None)]
        self.assertEqual([p["person"]["name"] for p in lookup.WCAPersonLookupService.sort_persons(people)], ["b", "a", "c"])


class SelectionTests(unittest.IsolatedAsyncioTestCase):
    async def test_send_and_resolve_sorted_selection_in_same_group(self):
        class Bot:
            async def call_action(self, action, **kwargs):
                self.text = kwargs["message"][0]["data"]["text"]
                return {"message_id": 42}
        event = Event(group="123", sender="456")
        event.bot = Bot()
        people = [person("a", {"333": valid()}, 5), person("b", {"333": valid(), "222": valid()}, 1)]
        cache = selection.WCASelectionService()
        self.assertIsNone(await cache.send(event, lookup.WCAPersonLookupService(None), people, "/wca [WCAID]", "wca"))
        self.assertTrue(event.bot.text.startswith(selection.HEADING + "\n\n1. b"))
        self.assertNotIn("使用方法", event.bot.text)
        reply = Reply(message_str=event.bot.text, id="42")
        follow = Event("1", [reply], group="123", sender="999")
        self.assertTrue(selection.WCASelectionFilter().filter(follow, None))
        chosen, command, error = cache.resolve(follow)
        self.assertEqual((chosen["person"]["name"], command, error), ("b", "wca", None))
        follow.text = "3"
        self.assertIn("1 到 2", cache.resolve(follow)[2])
        follow.group = "other"
        self.assertIn("过期", cache.resolve(follow)[2])

    async def test_only_ten_displayed_candidates_can_be_selected(self):
        class Bot:
            async def call_action(self, action, **kwargs):
                self.text = kwargs["message"][0]["data"]["text"]
                return {"message_id": 42}
        event = Event(group="123")
        event.bot = Bot()
        cache = selection.WCASelectionService()
        await cache.send(event, lookup.WCAPersonLookupService(None), [person(str(i), {}, i) for i in range(12)], "/wca", "wca")
        self.assertIn("还有 2 个结果未显示", event.bot.text)
        follow = Event("11", [Reply(message_str=event.bot.text, id="42")], group="123")
        self.assertIn("1 到 10", cache.resolve(follow)[2])


class DispatchTests(unittest.IsolatedAsyncioTestCase):
    async def test_each_selection_continues_its_original_command(self):
        source = ast.parse((ROOT / "main.py").read_text(encoding="utf-8"))
        plugin_class = next(node for node in source.body if isinstance(node, ast.ClassDef))
        method = copy.deepcopy(next(node for node in plugin_class.body if getattr(node, "name", "") == "wca_selection_follow_up"))
        method.decorator_list = []
        namespace = {"AstrMessageEvent": Event}
        exec(compile(ast.Module(body=[method], type_ignores=[]), str(ROOT / "main.py"), "exec"), namespace)
        handler = namespace["wca_selection_follow_up"]
        for command in ("wca", "wcalive", "wcapic", "nemesis", "nemesis_list", "competition_history", "friends"):
            calls = []
            async def run(event, selected=None, label=command):
                calls.append((label, selected))
                yield event.plain_result(label)
            service = types.SimpleNamespace(handle=run, handle_list=run)
            plugin = types.SimpleNamespace(
                selection_service=types.SimpleNamespace(resolve=lambda event: ({"id": "chosen"}, command, None)),
                wca_command_service=service, wca_live_command_service=service,
                wca_pic=service, wca_nemesis=service,
                competition_history_service=service, wca_friends=service,
            )
            event = Event("1")
            sent = []
            async def send(result):
                sent.append(result.text)
            event.send = send
            await handler(plugin, event)
            self.assertEqual(calls, [(command, {"id": "chosen"})])
            self.assertEqual(sent, [command])
            self.assertTrue(event.stopped)


if __name__ == "__main__":
    unittest.main()
