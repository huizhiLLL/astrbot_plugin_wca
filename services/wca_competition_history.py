from ..clients.cubing_competitions import CubingCompetitionNames
from ..core.wca_bindings import normalize_wca_id, resolve_bound_wca_search_input
from ..core.wca_person_lookup import WCAPersonLookupService


class WCACompetitionHistoryService:
    def __init__(self, query, bindings, selection):
        self.query = query
        self.bindings = bindings
        self.selection = selection
        self.cubing_names = CubingCompetitionNames()
        self.lookup = WCAPersonLookupService(query)

    async def handle(self, event, selected=None, *, command_args: str | None = None):
        def plain(text):
            return event.plain_result(text).use_t2i(False)

        if selected is None:
            value, missing, _ = resolve_bound_wca_search_input(
                event, self.bindings, command_args=command_args
            )
            if missing == "target":
                yield plain("被艾特的选手还没绑定 WCAID 哦")
                return
            if not value:
                yield plain("用法：/wca参赛 <姓名或WCAID>；绑定后也可以直接查自己。")
                return
            result = await self.lookup.resolve_unique(
                value, preferred_wca_id=normalize_wca_id(value)
            )
            if result.status == "ambiguous":
                prompt = await self.selection.send(
                    event, self.lookup, result.persons or [], "/wca参赛 <WCAID>", "competition_history"
                )
                if prompt is not None:
                    yield prompt
                return
            selected = result.picked
        info = self.lookup.get_person_info(selected or {})
        person_id = normalize_wca_id(str(info.get("wca_id") or ""))
        if not person_id:
            yield plain("没找到这位 WCA 选手哦")
            return

        url = f"{self.query.API_BASE}/persons/{person_id}/competitions"
        rows = await self.query._fetch_json(url)
        if not isinstance(rows, list):
            yield plain("WCA 参赛记录暂时查不到，晚点再试吧")
            return
        seen = set()
        records = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            cid, name = row.get("id"), row.get("name")
            if not isinstance(cid, str) or not cid or cid in seen or not isinstance(name, str) or not name:
                continue
            seen.add(cid)
            date = str(row.get("start_date") or "")
            records.append((date, name, cid))
        if not records:
            yield plain("没有查到有效的参赛记录" if rows else "还没有已公示的 WCA 参赛记录哦")
            return
        names = await self.cubing_names.get_names()
        records.sort(reverse=True)
        size = 25
        pages = (len(records) + size - 1) // size
        for i in range(0, len(records), size):
            title = f"{info.get('name') or person_id}（{person_id}）｜已公示参赛 {len(records)} 场"
            if pages > 1:
                title += f"｜{i // size + 1}/{pages}"
            lines = [
                f"{date or '日期未知'}  {names.get(cid.casefold(), name)}"
                for date, name, cid in records[i:i + size]
            ]
            yield plain("\n".join([title, *lines]))
