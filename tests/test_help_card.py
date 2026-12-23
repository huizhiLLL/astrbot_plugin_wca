import copy
import io
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageDraw

from helpers import Event, module

api = types.ModuleType("astrbot.api")
api.logger = types.SimpleNamespace(
    warning=lambda *args, **kwargs: None,
    error=lambda *args, **kwargs: None,
)
event = types.ModuleType("astrbot.api.event")
event.AstrMessageEvent = Event
star = types.ModuleType("astrbot.api.star")
star.StarTools = object
star.Context = object
components = types.ModuleType("astrbot.api.message_components")
package_names = [
    "astrbot",
    "astrbot.core",
    "astrbot.core.platform",
    "astrbot.core.platform.sources",
    "astrbot.core.platform.sources.aiocqhttp",
    "astrbot.core.platform.sources.aiocqhttp.aiocqhttp_message_event",
]
stubs = {name: types.ModuleType(name) for name in package_names}
for name, stub in stubs.items():
    stub.__path__ = []
stubs["astrbot.api"] = api
stubs["astrbot.api.event"] = event
stubs["astrbot.api.star"] = star
stubs["astrbot.api.message_components"] = components
stubs[
    "astrbot.core.platform.sources.aiocqhttp.aiocqhttp_message_event"
].AiocqhttpMessageEvent = type("AiocqhttpMessageEvent", (), {})
with patch.dict(sys.modules, stubs):
    cards = module("core.pillow_cards")
    help_service = module("services.wca_help")


class HelpCardLayoutTests(unittest.TestCase):
    def setUp(self):
        self.fonts = cards.FontBook()
        self.draw = ImageDraw.Draw(Image.new("RGB", (10, 10)))
        self.commands = [
            command
            for command in help_service.prepare_cube_help_data()["commands"]
            if isinstance(command, dict)
        ]

    def test_commands_are_laid_out_in_two_columns(self):
        cells, _ = cards._layout_help_cards(self.draw, self.commands, self.fonts)
        self.assertEqual(len(cells), len(self.commands))
        first, second = cells[:2]
        self.assertEqual(first.box[1], second.box[1])
        self.assertLess(first.box[2], second.box[0])
        self.assertLessEqual(second.box[2], cards.CANVAS_WIDTH - cards.PADDING_X)

    def test_cell_content_never_overlaps(self):
        cells, _ = cards._layout_help_cards(self.draw, self.commands, self.fonts)
        desc_height = cards._text_line_height(
            self.draw, self.fonts.body, cards.HELP_DESC_LINE_GAP
        )
        example_height = cards._text_line_height(
            self.draw, self.fonts.body_small, cards.HELP_EXAMPLE_LINE_GAP
        )
        for cell in cells:
            with self.subTest(name=cell.name):
                self.assertGreaterEqual(cell.desc_pos[1], cell.name_pos[1])
                self.assertGreaterEqual(
                    cell.example_pos[1],
                    cell.desc_pos[1] + len(cell.desc_lines) * desc_height,
                )
                self.assertLessEqual(
                    cell.example_pos[1]
                    + len(cell.example_lines) * example_height,
                    cell.box[3],
                )

    def test_long_description_grows_row_instead_of_clipping(self):
        short = [{"name": "命令", "desc": "短说明", "example": "示例"}]
        long = [{"name": "命令", "desc": "很长的说明" * 40, "example": "示例"}]
        short_cells, short_bottom = cards._layout_help_cards(
            self.draw, short, self.fonts
        )
        long_cells, long_bottom = cards._layout_help_cards(
            self.draw, long, self.fonts
        )
        self.assertGreater(len(long_cells[0].desc_lines), 1)
        self.assertGreater(long_bottom, short_bottom)

    def test_formula_command_fits_on_one_line(self):
        cells, _ = cards._layout_help_cards(self.draw, self.commands, self.fonts)
        formula = next(cell for cell in cells if cell.name == "公式")
        self.assertEqual(len(formula.desc_lines), 1)
        self.assertEqual(len(formula.example_lines), 1)

    def test_help_card_renders_png(self):
        image_bytes = cards.render_cube_help_card(
            help_service.prepare_cube_help_data()
        )
        image = Image.open(io.BytesIO(image_bytes))
        self.assertEqual(image.width, cards.CANVAS_WIDTH)
        self.assertGreater(image.height, 0)


class HelpCardCacheTests(unittest.TestCase):
    def make_service(self, cache_dir):
        return help_service.WCACubeHelpService(
            None, types.SimpleNamespace(), cache_dir=cache_dir
        )

    def test_repeated_queries_reuse_memory_and_disk_cache(self):
        data = help_service.prepare_cube_help_data()
        with tempfile.TemporaryDirectory() as directory:
            cache_dir = Path(directory)
            service = self.make_service(cache_dir)
            with patch.object(
                help_service,
                "render_cube_help_card",
                return_value=b"cached-png",
            ) as render:
                self.assertEqual(service._load_or_render(data), b"cached-png")
                self.assertEqual(service._load_or_render(data), b"cached-png")
                render.assert_called_once()
            second = self.make_service(cache_dir)
            with patch.object(
                help_service, "render_cube_help_card", return_value=b"other"
            ) as render:
                self.assertEqual(second._load_or_render(data), b"cached-png")
                render.assert_not_called()

    def test_command_change_invalidates_cache_and_removes_stale_file(self):
        data = help_service.prepare_cube_help_data()
        changed = copy.deepcopy(data)
        changed["commands"][0]["desc"] = "调整后的说明"
        with tempfile.TemporaryDirectory() as directory:
            cache_dir = Path(directory)
            service = self.make_service(cache_dir)
            with patch.object(
                help_service, "render_cube_help_card", return_value=b"first"
            ):
                service._load_or_render(data)
            with patch.object(
                help_service, "render_cube_help_card", return_value=b"second"
            ) as render:
                self.assertEqual(service._load_or_render(changed), b"second")
                render.assert_called_once()
            files = list(cache_dir.glob("cube_help_*.png"))
            self.assertEqual(len(files), 1)
            self.assertEqual(files[0].read_bytes(), b"second")

    def test_cache_write_failure_still_returns_rendered_image(self):
        data = help_service.prepare_cube_help_data()
        with tempfile.TemporaryDirectory() as directory:
            cache_dir = Path(directory)
            service = self.make_service(cache_dir)
            with patch.object(
                help_service, "render_cube_help_card", return_value=b"fresh"
            ), patch.object(Path, "write_bytes", side_effect=OSError("disk full")):
                self.assertEqual(service._load_or_render(data), b"fresh")
