import aiohttp
from astrbot.api import logger

from ..clients.cubing_friends import CubingFriendsClient
from ..core.wca_bindings import normalize_wca_id, resolve_bound_wca_search_input
from ..core.wca_person_lookup import WCAPersonLookupService


class WCAFriendsService:
    def __init__(self, query, bindings, selection, reaction_feedback):
        self.query = query
        self.lookup = WCAPersonLookupService(query)
        self.bindings = bindings
        self.selection = selection
        self.reaction_feedback = reaction_feedback
        self.client = CubingFriendsClient()

    async def handle(self, event, selected=None):
        event.should_call_llm(False)

        def plain(text):
            return event.plain_result(text).use_t2i(False)

        if selected is None:
            value, missing, _ = resolve_bound_wca_search_input(event, self.bindings)
            if missing == "target":
                yield plain("被艾特的选手还没绑定 WCAID 哦")
                return
            if not value:
                yield plain("用法：/魔友 <姓名或 WCAID>；绑定后直接发 /魔友 查自己。")
                return
            await self.reaction_feedback.send_processing_reaction(event)
            person_id = normalize_wca_id(value)
            if not person_id:
                result = await self.lookup.resolve_unique(value)
                if result.status == "ambiguous":
                    prompt = await self.selection.send(
                        event, self.lookup, result.persons or [], "/魔友 <WCAID>", "friends"
                    )
                    if prompt is not None:
                        yield prompt
                    return
                selected = result.picked
        else:
            person_id = None

        info = self.lookup.get_person_info(selected)
        person_id = person_id or normalize_wca_id(info.get("wca_id"))
        if not person_id:
            yield plain("没找到这位 WCA 选手哦")
            return

        try:
            friends = await self.client.get_friends(person_id)
        except (aiohttp.ClientError, TimeoutError, ValueError) as exc:
            logger.warning(f"粗饼同场魔友查询失败（{person_id}）：{exc}")
            yield plain("粗饼的同场数据暂时查不到，晚点再试吧")
            return
        if friends is None:
            yield plain(f"粗饼暂未收录这位选手：{person_id}")
            return
        if not friends:
            yield plain(f"{person_id} 暂无同场参赛记录")
            return

        name = info.get("name")
        if not name:
            profile = await self.query._fetch_json(f"{self.query.API_BASE}/persons/{person_id}")
            name = self.lookup.get_person_info(profile).get("name")
        name = " ".join(name.split()) if isinstance(name, str) else ""
        name = name.translate(str.maketrans("()", "（）")).replace(" （", "（")
        title = f"{name} （{person_id}）" if name else f"（{person_id}）"
        lines = [f"{title}｜最亲密魔友："]
        limit = self.client.DISPLAY_LIMIT
        rank = 1
        previous = None
        for index, friend in enumerate(friends[:limit], 1):
            if friend.shared != previous:
                rank = index
                previous = friend.shared
            lines.append(f"{rank}. {friend.name}（{friend.wca_id}） · {friend.shared} 场")
        yield plain("\n".join(lines))
