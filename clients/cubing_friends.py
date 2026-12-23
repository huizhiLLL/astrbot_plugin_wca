from dataclasses import dataclass

import aiohttp

from ..core.wca_bindings import normalize_wca_id


@dataclass(frozen=True, slots=True)
class CubingFriend:
    wca_id: str
    name: str
    shared: int


class CubingFriendsClient:
    BASE_URL = "https://wca-api.cubing.com/person"
    DISPLAY_LIMIT = 10

    @staticmethod
    def parse(payload, person_id: str) -> list[CubingFriend]:
        rows = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(rows, list):
            raise ValueError("invalid Cubing met-persons response")
        friends = {}
        for row in rows:
            if not isinstance(row, dict):
                continue
            friend_id = normalize_wca_id(row.get("personId"))
            count = row.get("sharedCompetitions")
            if not friend_id or friend_id == person_id or type(count) is not int or count <= 0:
                continue
            raw_name = row.get("personName")
            name = " ".join(raw_name.split()) if isinstance(raw_name, str) else ""
            if friend_id not in friends or count > friends[friend_id].shared:
                friends[friend_id] = CubingFriend(friend_id, name or friend_id, count)
        if rows and not friends:
            raise ValueError("no valid rows in Cubing met-persons response")
        return sorted(friends.values(), key=lambda friend: -friend.shared)

    async def get_friends(self, person_id: str) -> list[CubingFriend] | None:
        person_id = normalize_wca_id(person_id)
        if not person_id:
            raise ValueError("invalid WCA ID")
        params = {"sort": "shared", "offset": 0, "limit": self.DISPLAY_LIMIT}
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=8)) as session:
            async with session.get(f"{self.BASE_URL}/{person_id}/met-persons", params=params) as response:
                if response.status == 404:
                    return None
                response.raise_for_status()
                return self.parse(await response.json(), person_id)
