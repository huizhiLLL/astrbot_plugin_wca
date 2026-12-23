"""公式编号回复须先发送完结果，再结束事件，避免触发数字命令。"""

import ast
import copy
import types
import unittest

from helpers import ROOT, Event, Plain, Reply, service_module

service = service_module()
SUMMARY = "1. OLL · 示例\nR U R'\n\n引用该消息发送编号，查看更多"


def registered_follow_up():
    """只载入真实入口方法，避免导入与消息分发无关的成绩查询依赖。"""
    source = ast.parse((ROOT / "main.py").read_text(encoding="utf-8"))
    plugin = next(node for node in source.body if isinstance(node, ast.ClassDef))
    method = copy.deepcopy(
        next(
            node
            for node in plugin.body
            if getattr(node, "name", "") == "photo_follow_up"
        )
    )
    registration = {}

    def custom_filter(filter_type, **kwargs):
        registration.update(filter=filter_type, priority=kwargs.get("priority", 0))
        return lambda function: function

    namespace = {
        "filter": types.SimpleNamespace(custom_filter=custom_filter),
        "PhotoFollowUpFilter": service.PhotoFollowUpFilter,
        "AstrMessageEvent": Event,
    }
    exec(
        compile(
            ast.Module(body=[method], type_ignores=[]), str(ROOT / "main.py"), "exec"
        ),
        namespace,
    )
    return namespace["photo_follow_up"], registration


class DispatchEvent(Event):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.sent = []

    async def send(self, result):
        # 提前 stop_event 会让正常的结果发送阶段失效。
        if self.stopped:
            raise AssertionError("event stopped before all formula pages were sent")
        self.sent.append(result.text)


class DispatchTests(unittest.IsolatedAsyncioTestCase):
    async def test_follow_up_precedes_default_priority_numeric_commands(self):
        _, registration = registered_follow_up()
        self.assertGreater(registration["priority"], 0)
        self.assertIs(registration["filter"], service.PhotoFollowUpFilter)

    async def test_all_pages_are_sent_before_event_is_stopped(self):
        handler, _ = registered_follow_up()
        event = DispatchEvent("2", [Reply(message_str=SUMMARY)])

        async def pages(event):
            yield event.plain_result("第一页")
            yield event.plain_result("第二页")

        plugin = types.SimpleNamespace(
            photo_service=types.SimpleNamespace(handle_follow_up=pages)
        )
        await handler(plugin, event)
        self.assertEqual(event.sent, ["第一页", "第二页"])
        self.assertTrue(event.stopped)

    async def test_send_failure_still_stops_competing_commands(self):
        handler, _ = registered_follow_up()
        event = DispatchEvent("2", [Reply(message_str=SUMMARY)])

        async def pages(event):
            yield event.plain_result("公式")

        async def fail(_result):
            raise RuntimeError("send failed")

        event.send = fail
        plugin = types.SimpleNamespace(
            photo_service=types.SimpleNamespace(handle_follow_up=pages)
        )
        with self.assertRaisesRegex(RuntimeError, "send failed"):
            await handler(plugin, event)
        self.assertTrue(event.stopped)

    async def test_only_quoted_formula_numbers_are_claimed(self):
        check = service.PhotoFollowUpFilter()
        for number in ("1", "2", "3", "4", "5", "6", "7", "8", "333"):
            with self.subTest(number=number):
                self.assertTrue(
                    check.filter(Event(number, [Reply(message_str=SUMMARY)]), None)
                )
                self.assertFalse(check.filter(Event(number), None))
                self.assertFalse(
                    check.filter(Event(number, [Reply(message_str="普通消息")]), None)
                )
                self.assertFalse(
                    check.filter(
                        Event(number, [Reply(sender_id="other", message_str=SUMMARY)]),
                        None,
                    )
                )
        self.assertTrue(check.filter(Event("2", [Reply(chain=[Plain(SUMMARY)])]), None))

    async def test_pocket_and_four_headings_are_claimed(self):
        check = service.PhotoFollowUpFilter()
        for heading in ("1. Ortega OLL · Sune", "1. TCLL+ · 示例", "1. OLL Parity · 示例"):
            summary = f"{heading}\nR U R'\n\n引用该消息发送编号，查看更多"
            with self.subTest(heading=heading):
                self.assertTrue(
                    check.filter(Event("1", [Reply(message_str=summary)]), None)
                )
