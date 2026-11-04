import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from helpers import (
    ROOT,
    At,
    Event,
    Image,
    Plain,
    Reply,
    messages,
    module,
    service_module,
)

service = service_module()
results = module("core.photo_results")


def sample_result():
    fixture = json.loads((ROOT / "tests/fixtures/expected.json").read_bytes())
    return {
        "status": "ok",
        "recognition": {
            "candidates": [{"frame": {"U": "yellow", "F": "green", "R": "red"}}]
        },
        "applicableSets": ["oll", "cmll"],
        "results": [
            {
                "set": "cmll",
                "status": "found",
                "match": {"name": "U2", "alg": "R U R'"},
                "alternatives": [],
            },
            {
                "set": "oll",
                "status": "found",
                "match": {
                    "name": "J+ (13)",
                    "alg": fixture["libraries"]["oll"]["cases"][0]["algs"][0][0]["alg"],
                },
                "alternatives": [{"alg": "F R U R' U' F'"}],
            },
        ],
    }


class ServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_quoted_author_at_is_accepted_without_consuming_other_text(self):
        check = service.PhotoCommandFilter()
        chain = [Reply(sender_id="user-a", chain=[Image()]), At(), Plain(" 公式")]
        self.assertTrue(check.filter(Event(" @作者(user-a)  公式", chain), None))
        self.assertTrue(check.filter(Event("@作者(user-a)  公式", chain), None))
        self.assertTrue(check.filter(Event("公式"), None))
        self.assertFalse(check.filter(Event(" @作者(user-a)  公式 其他", chain), None))
        self.assertFalse(check.filter(Event("公式", [*chain, At(qq="other")]), None))

    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.photo = service.WCAPhotoService(AsyncMock(), data_dir=Path(self.temp.name))
        self.photo.runner.analyze = AsyncMock(return_value=sample_result())
        self.photo.catalogs.schedule_refresh = lambda: None
        self.image_patch = patch.object(
            service, "image_bytes", AsyncMock(return_value=b"image")
        )
        self.image_patch.start()

    async def asyncTearDown(self):
        self.image_patch.stop()
        await self.photo.close()
        self.temp.cleanup()

    async def query(self, group="group-a"):
        event = Event(chain=[Reply(sender_id="user-a", chain=[Image()])], group=group)
        with patch.object(
            self.photo, "_send_summary", AsyncMock(return_value="query-1")
        ) as send:
            self.assertEqual(await messages(self.photo.handle(event)), [])
            text = send.call_args.args[1]
        self.assertFalse(event.call_llm)
        self.assertTrue(event.stopped)
        return text

    async def test_summary_and_numeric_reply_keep_order_and_skip_recalculation(self):
        text = await self.query()
        self.assertLess(text.index("1. OLL"), text.index("2. CMLL"))
        event = Event("1", [Reply(message_str=text)], sender="another-user")
        output = await messages(self.photo.handle_follow_up(event))
        self.assertIn("F R U R' U' F'", output[0])
        self.photo.runner.analyze.assert_awaited_once()
        self.assertFalse(event.call_llm)
        self.assertTrue(event.stopped)

    async def test_other_group_cannot_read_cached_result(self):
        text = await self.query()
        output = await messages(
            self.photo.handle_follow_up(
                Event("1", [Reply(message_str=text)], group="other")
            )
        )
        self.assertIn("过期", output[0])

    async def test_multiple_queries_retain_their_own_result(self):
        async def query():
            event = Event(
                chain=[Reply(sender_id="123", chain=[Image()])],
                group="123",
                platform_name="aiocqhttp",
            )
            event.bot = AsyncMock()
            event.bot.call_action.return_value = {
                "message_id": str(len(self.photo.cache._items) + 1)
            }
            self.assertEqual(await messages(self.photo.handle(event)), [])
            kwargs = event.bot.call_action.call_args.kwargs
            self.assertEqual(kwargs["group_id"], 123)
            return kwargs["message"][0]["data"]["text"]

        first = await query()
        changed = copy.deepcopy(sample_result())
        changed["results"][1]["alternatives"] = [{"alg": "SECOND QUERY"}]
        self.photo.runner.analyze.return_value = changed
        second = await query()
        self.assertEqual(first, second)
        first_output = await messages(
            self.photo.handle_follow_up(
                Event("1", [Reply(message_str=first, id="1")], group="123")
            )
        )
        second_output = await messages(
            self.photo.handle_follow_up(
                Event("1", [Reply(message_str=second, id="2")], group="123")
            )
        )
        self.assertNotIn("SECOND QUERY", first_output[0])
        self.assertIn("SECOND QUERY", second_output[0])

    async def test_native_private_send_and_send_failure(self):
        event = Event(
            chain=[Reply(chain=[Image()])],
            group="",
            sender="123",
            platform_name="aiocqhttp",
        )
        event.bot = AsyncMock()
        event.bot.call_action.return_value = {"message_id": 321}
        self.assertEqual(await messages(self.photo.handle(event)), [])
        self.assertEqual(event.bot.call_action.call_args.args, ("send_private_msg",))
        self.assertEqual(event.bot.call_action.call_args.kwargs["user_id"], 123)
        self.assertEqual(event.bot.call_action.call_args.kwargs["self_id"], "bot")
        event.bot.call_action.side_effect = RuntimeError("send failed")
        output = await messages(self.photo.handle(event))
        self.assertIn("小状况", output[0])
        self.assertTrue(event.stopped)

    async def test_platform_without_receipt_does_not_offer_or_guess_follow_up(self):
        event = Event(chain=[Reply(chain=[Image()])])
        text = (await messages(self.photo.handle(event)))[0]
        self.assertTrue(text.startswith("1. OLL"))
        self.assertNotIn("查看更多", text)
        self.assertFalse(
            service.PhotoFollowUpFilter().filter(
                Event("1", [Reply(message_str=text)]), None
            )
        )
        self.assertFalse(self.photo.cache._items)

    async def test_plain_numbers_and_other_bot_replies_do_not_activate_filter(self):
        text = await self.query()
        check = service.PhotoFollowUpFilter()
        self.assertFalse(check.filter(Event("1"), None))
        self.assertFalse(
            check.filter(
                Event("1", [Reply(sender_id="other-bot", message_str=text)]), None
            )
        )
        self.assertFalse(check.filter(Event("hello", [Reply(message_str=text)]), None))
        self.assertTrue(check.filter(Event("1", [Reply(chain=[Plain(text)])]), None))

    async def test_index_out_of_range_and_missing_alternatives(self):
        text = await self.query()
        output = await messages(
            self.photo.handle_follow_up(Event("9", [Reply(message_str=text)]))
        )
        self.assertIn("1 到 2", output[0])
        output = await messages(
            self.photo.handle_follow_up(Event("2", [Reply(message_str=text)]))
        )
        self.assertIn("没有其他", output[0])

    async def test_busy_does_not_download_or_start_second_job(self):
        await self.photo._lock.acquire()
        try:
            output = await messages(
                self.photo.handle(Event(chain=[Reply(chain=[Image()])]))
            )
            self.assertIn("另一张", output[0])
            self.photo.runner.analyze.assert_not_called()
            service.image_bytes.assert_not_called()
        finally:
            self.photo._lock.release()

    async def test_requires_exactly_one_quoted_image(self):
        for chain in ([], [Image()], [Reply(chain=[Image(), Image()])]):
            output = await messages(self.photo.handle(Event(chain=chain)))
            self.assertTrue(output)
        self.photo.runner.analyze.assert_not_called()

    async def test_uncertain_solved_and_timeout_do_not_create_query(self):
        for status, text in (
            ("uncertain-colors", "颜色"),
            ("no-grid", "魔方"),
            ("ok", "复原"),
        ):
            self.photo.runner.analyze.return_value = {
                "status": status,
                "results": [],
                "applicableSets": [],
            }
            output = await messages(
                self.photo.handle(Event(chain=[Reply(chain=[Image()])]))
            )
            self.assertIn(text, output[0])
            self.assertNotIn("公式查询：", output[0])
        self.photo.runner.analyze.side_effect = service.PhotoError("timeout")
        output = await messages(
            self.photo.handle(Event(chain=[Reply(chain=[Image()])]))
        )
        self.assertIn("超时", output[0])


class CacheTests(unittest.TestCase):
    def test_concise_summary_for_all_recognized_states(self):
        for status in ("ok", "partial", "corners-only"):
            result = sample_result()
            result["status"] = status
            text = results.format_summary(result)
            self.assertTrue(text.startswith("1. OLL"))
            self.assertTrue(text.endswith("\n\n引用该消息发送编号，查看更多"))
            for removed in (
                "拍照查公式",
                "持方",
                "候选",
                "仅确认",
                "公式查询：",
                "30 分钟",
                "AUF",
            ):
                self.assertNotIn(removed, text)
        self.assertNotIn(
            "AUF", "\n".join(results.format_alternatives(sample_result()["results"][1]))
        )

    def test_identical_visible_summaries_do_not_mix_different_alternatives(self):
        cache = results.PhotoResultCache(ttl=30)
        original = sample_result()
        changed = copy.deepcopy(original)
        changed["results"][1]["alternatives"] = [{"alg": "DIFFERENT"}]
        text = results.format_summary(original)
        with patch.object(results.time, "monotonic", return_value=100):
            cache.put(("qq", "group"), original, "old")
        with patch.object(results.time, "monotonic", return_value=110):
            cache.put(("qq", "group"), changed, "new")
            self.assertEqual(
                cache.resolve(("qq", "group"), "old", text).categories,
                results.matched_categories(original),
            )
            self.assertEqual(
                cache.resolve(("qq", "group"), "new", text).categories,
                results.matched_categories(changed),
            )
            self.assertIsNone(cache.resolve(("qq", "other"), "old", text))
        with patch.object(results.time, "monotonic", return_value=131):
            self.assertIsNone(cache.resolve(("qq", "group"), "old", text))
            self.assertIsNotNone(cache.resolve(("qq", "group"), "new", text))
        cache.put(("qq", "group"), original)
        self.assertIsNone(cache.resolve(("qq", "group"), "unknown", text))

    def test_expiry_capacity_and_platform_scope(self):
        cache = results.PhotoResultCache(ttl=30, capacity=2)
        with patch.object(results.time, "monotonic", return_value=100):
            first = cache.put(("qq1", "group1"), sample_result())
            second = cache.put(("qq1", "group1"), sample_result())
            third = cache.put(("qq1", "group1"), sample_result())
            self.assertIsNone(cache.get(("qq1", "group1"), first))
            self.assertIsNone(cache.get(("qq2", "group1"), second))
            self.assertIsNotNone(cache.get(("qq1", "group1"), third))
        with patch.object(results.time, "monotonic", return_value=131):
            self.assertIsNone(cache.get(("qq1", "group1"), second))

    def test_long_alternatives_are_split_without_losing_formulas(self):
        category = sample_result()["results"][1]
        category["alternatives"] = [{"alg": f"R U R' U' F F' {i}"} for i in range(100)]
        pages = results.format_alternatives(category, max_chars=300)
        self.assertGreater(len(pages), 1)
        self.assertTrue(all(len(page) <= 300 for page in pages))
        self.assertIn("101. R U R' U' F F' 99", "\n".join(pages))


class ImageTests(unittest.IsolatedAsyncioTestCase):
    async def test_file_and_base64_are_bounded(self):
        self.assertEqual(
            await service.image_bytes(Image(file="base64://aW1hZ2U=")), b"image"
        )
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "image.png"
            path.write_bytes(b"local-image")
            self.assertEqual(
                await service.image_bytes(Image(file=path.as_uri())), b"local-image"
            )
        with self.assertRaises(service.PhotoError):
            await service.image_bytes(Image(file="base64://invalid!!!"))
