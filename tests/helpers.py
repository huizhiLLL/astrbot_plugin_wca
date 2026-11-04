import importlib
import sys
import types
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "wca_photo_test_plugin"
package = types.ModuleType(PACKAGE)
package.__path__ = [str(ROOT)]
sys.modules.setdefault(PACKAGE, package)


def module(name):
    return importlib.import_module(f"{PACKAGE}.{name}")


class Plain:
    def __init__(self, text=""):
        self.text = text


class At:
    def __init__(self, qq="user-a", name="作者"):
        self.qq, self.name = qq, name


class Image:
    def __init__(self, file="", url="", path=""):
        self.file, self.url, self.path = file, url, path


class Reply:
    def __init__(self, sender_id="bot", chain=None, message_str="", id="query-1"):
        self.sender_id, self.chain, self.message_str = sender_id, chain, message_str
        self.id = id


class Result:
    def __init__(self, text):
        self.text = text

    def use_t2i(self, value):
        assert value is False
        return self


class Event:
    def __init__(
        self,
        text="公式",
        chain=None,
        group="group-a",
        sender="user-a",
        platform="qq-1",
        platform_name="test",
    ):
        self.text, self.chain = text, chain or []
        self.group, self.sender, self.platform = group, sender, platform
        self.platform_name = platform_name
        self.stopped = False
        self.call_llm = True

    def get_message_str(self):
        return self.text

    def get_messages(self):
        return self.chain

    def get_self_id(self):
        return "bot"

    def get_platform_id(self):
        return self.platform

    def get_platform_name(self):
        return self.platform_name

    def get_group_id(self):
        return self.group

    def get_sender_id(self):
        return self.sender

    def should_call_llm(self, value):
        self.call_llm = value

    def stop_event(self):
        self.stopped = True

    def plain_result(self, text):
        return Result(text)


def service_module():
    astrbot = types.ModuleType("astrbot")
    api = types.ModuleType("astrbot.api")
    api.logger = types.SimpleNamespace(warning=lambda *a, **k: None)
    event = types.ModuleType("astrbot.api.event")
    event.AstrMessageEvent = Event
    event.filter = types.SimpleNamespace(CustomFilter=object)
    star = types.ModuleType("astrbot.api.star")
    star.StarTools = object
    components = types.ModuleType("astrbot.api.message_components")
    components.Image, components.Reply, components.Plain = Image, Reply, Plain
    components.At = At
    with patch.dict(
        sys.modules,
        {
            "astrbot": astrbot,
            "astrbot.api": api,
            "astrbot.api.event": event,
            "astrbot.api.star": star,
            "astrbot.api.message_components": components,
        },
    ):
        return module("services.wca_photo")


async def messages(generator):
    return [result.text async for result in generator]
