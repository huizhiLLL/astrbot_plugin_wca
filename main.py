from astrbot.api import AstrBotConfig, logger
from astrbot.api.event import AstrMessageEvent, filter
from astrbot.api.star import Context, Star, register

from .clients.one_api import OneRecordHandler, PersonalRecordAPIClient
from .clients.cuberoot_live_api import CubeRootLiveAPIClient
from .core.one_bindings import OneBindingStore
from .core.reaction_feedback import CommandReactionFeedback
from .core.wca_bindings import WCABindingStore, strip_first_command_token
from .core.wca_query import (
    WCAQuery,
    WCACommandService,
    WCABindCommandService,
)
from .core.wca_live_query import WCALiveCommandService, WCALiveQuery
from .services.wca_cross_platform import (
    OneBindCommandService,
    WCAOneService,
    WCAPRPKService,
    WCAPRService,
)
from .services.wca_competition_history import WCACompetitionHistoryService
from .services.wca_friends import WCAFriendsService
from .services.wca_help import WCACubeHelpService
from .services.wca_nemesis import WCANemesisService, WCAVersionService
from .services.wca_pic import WCAPicService
from .services.wca_pk import WCAPKService
from .services.one_pk import OnePKService
from .services.pktwo import PKTwoService
from .services.wca_recent_competitions import RecentCompetitionsService
from .services.wca_photo import PhotoCommandFilter, PhotoFollowUpFilter, WCAPhotoService
from .services.wca_selection import WCASelectionFilter, WCASelectionService


@register("wca", "huizhiLLL", "WCA成绩查询与拍照查公式插件", "1.2.3")
class WCAPlugin(Star):
    """WCA 与 one 成绩查询插件"""

    def __init__(self, context: Context, config: AstrBotConfig):
        super().__init__(context)
        self.config = config
        self.wca_query: WCAQuery | None = None
        self.wca_bindings = WCABindingStore()
        self.one_bindings = OneBindingStore()
        self.wca_command_service: WCACommandService | None = None
        self.wca_live_command_service: WCALiveCommandService | None = None
        self.wca_bind_command: WCABindCommandService | None = None
        self.one_bind_command: OneBindCommandService | None = None
        self.wca_pic: WCAPicService | None = None
        self.wca_pk: WCAPKService | None = None
        self.one_pk: OnePKService | None = None
        self.pktwo_service: PKTwoService | None = None
        self.recent_competitions: RecentCompetitionsService | None = None
        self.wca_nemesis: WCANemesisService | None = None
        self.wca_version: WCAVersionService | None = None
        self.one_client: PersonalRecordAPIClient | None = None
        self.one_handler: OneRecordHandler | None = None
        self.cube_help_service: WCACubeHelpService | None = None
        self.one_service: WCAOneService | None = None
        self.pr_service: WCAPRService | None = None
        self.prpk_service: WCAPRPKService | None = None
        self.nemesis_api_base = "https://wca.huizhi.ink"
        self.command_reaction_feedback = CommandReactionFeedback(
            enabled=bool(config.get("enable_command_reaction", True)),
            emoji_id=int(config.get("command_reaction_emoji_id", 181)),
        )
        self.selection_service = WCASelectionService()
        self.wca_friends: WCAFriendsService | None = None
        self.competition_history_service: WCACompetitionHistoryService | None = None
        self.photo_service = WCAPhotoService(
            self.command_reaction_feedback,
            node_path=str(config.get("photo_node_path", "node")),
        )

    async def initialize(self):
        """插件初始化"""
        try:
            # 纯 API 模式，无需本地数据库
            self.wca_query = WCAQuery()
            self.competition_history_service = WCACompetitionHistoryService(
                self.wca_query, self.wca_bindings, self.selection_service
            )
            self.wca_friends = WCAFriendsService(
                self.wca_query, self.wca_bindings, self.selection_service,
                self.command_reaction_feedback,
            )
            self.wca_command_service = WCACommandService(
                self.wca_query, self.wca_bindings
            )
            self.wca_live_command_service = WCALiveCommandService(
                WCALiveQuery(self.wca_query, CubeRootLiveAPIClient()),
                self.wca_bindings,
            )
            self.wca_bind_command = WCABindCommandService(
                self.wca_query, self.wca_bindings
            )
            self.wca_pic = WCAPicService(
                self.wca_query,
                self.context,
                self.wca_bindings,
                self.command_reaction_feedback,
            )
            self.wca_pk = WCAPKService(
                self.wca_query, self.command_reaction_feedback, self.wca_bindings
            )
            self.recent_competitions = RecentCompetitionsService(
                reaction_feedback=self.command_reaction_feedback
            )
            self.wca_nemesis = WCANemesisService(
                self.wca_query,
                self.nemesis_api_base,
                self.command_reaction_feedback,
                self.wca_bindings,
            )
            self.wca_version = WCAVersionService(
                self.nemesis_api_base,
                self.command_reaction_feedback,
            )
            self.one_client = PersonalRecordAPIClient()
            self.one_handler = OneRecordHandler(self.one_client)
            self.one_pk = OnePKService(
                self.one_client,
                self.one_handler,
                self.command_reaction_feedback,
                self.one_bindings,
            )
            self.pktwo_service = PKTwoService(
                self.wca_query,
                self.one_client,
                self.one_handler,
                self.command_reaction_feedback,
            )
            self.cube_help_service = WCACubeHelpService(
                self.context,
                self.command_reaction_feedback,
            )
            self.one_service = WCAOneService(
                self.one_client,
                self.one_handler,
                self.one_bindings,
            )
            self.one_bind_command = OneBindCommandService(
                self.one_client,
                self.one_handler,
                self.one_bindings,
            )
            self.pr_service = WCAPRService(
                self.wca_query,
                self.one_client,
                self.one_handler,
                self.command_reaction_feedback,
                self.wca_bindings,
                self.one_bindings,
            )
            self.prpk_service = WCAPRPKService(
                self.wca_query,
                self.one_client,
                self.one_handler,
                self.command_reaction_feedback,
                self.wca_bindings,
                self.one_bindings,
            )
            for service in (self.wca_command_service, self.wca_live_command_service, self.wca_pic, self.wca_nemesis):
                service.selection = self.selection_service
            logger.info("WCA 插件初始化完成")

        except Exception as e:
            logger.error(f"WCA 插件初始化失败: {e}")

    @filter.custom_filter(WCASelectionFilter, priority=10)
    async def wca_selection_follow_up(self, event: AstrMessageEvent):
        """引用选手列表发送序号，继续原来的查询。"""
        event.should_call_llm(False)
        try:
            selected, command, error = self.selection_service.resolve(event)
            if error:
                await event.send(event.plain_result(error).use_t2i(False))
                return
            handlers = {
                "wca": self.wca_command_service.handle,
                "wcalive": self.wca_live_command_service.handle,
                "wcapic": self.wca_pic.handle,
                "nemesis": self.wca_nemesis.handle,
                "nemesis_list": self.wca_nemesis.handle_list,
            }
            if command == "competition_history":
                handler = self.competition_history_service.handle
            elif command == "friends":
                handler = self.wca_friends.handle
            else:
                handler = handlers[command]
            async for result in handler(event, selected=selected):
                await event.send(result)
        finally:
            event.stop_event()

    @filter.custom_filter(PhotoCommandFilter)
    async def photo_command(self, event: AstrMessageEvent):
        """引用一张魔方照片，返回各适用类别的首选公式。"""
        async for result in self.photo_service.handle(event):
            yield result

    @filter.custom_filter(PhotoFollowUpFilter, priority=10)
    async def photo_follow_up(self, event: AstrMessageEvent):
        """引用公式查询结果发送类别编号，展开更多公式。"""
        try:
            async for result in self.photo_service.handle_follow_up(event):
                await event.send(result)
        finally:
            # 先发完所有页再结束事件，避免后续数字命令接管或截断结果。
            event.stop_event()

    @filter.command("cube帮助", alias={"CUBE帮助"})
    async def cube_help_command(self, event: AstrMessageEvent):
        """显示魔方相关命令帮助"""
        if not self.cube_help_service:
            yield event.plain_result(
                "哎呀，初始化帮助页出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.cube_help_service.handle(event):
            yield result

    @filter.command("wca", alias={"WCA"})
    async def wca_command(self, event: AstrMessageEvent):
        """查询 WCA 选手信息，或兼容输入法插空格的参赛子命令。"""
        parts = strip_first_command_token(event.message_str).split(maxsplit=1)
        if parts and parts[0] == "参赛":
            async for result in self._show_wca_competitions(event, parts[1] if len(parts) > 1 else ""):
                yield result
            return
        if not self.wca_command_service:
            yield event.plain_result(
                "哎呀，初始化 WCA 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.wca_command_service.handle(event):
            yield result

    @filter.command("wca参赛", alias={"WCA参赛"})
    async def wca_competitions_command(self, event: AstrMessageEvent):
        """查询选手已公示的 WCA 参赛记录。"""
        async for result in self._show_wca_competitions(event):
            yield result

    async def _show_wca_competitions(self, event: AstrMessageEvent, command_args: str | None = None):
        if not self.competition_history_service:
            yield event.plain_result("参赛查询还没初始化好，请稍后再试").use_t2i(False)
            return
        async for result in self.competition_history_service.handle(event, command_args=command_args):
            yield result

    @filter.command("wcalive", alias={"WCALIVE"})
    async def wca_live_command(self, event: AstrMessageEvent):
        """查询包含近期未公示成绩的 WCA 选手个人记录"""
        if not self.wca_live_command_service:
            yield event.plain_result(
                "哎呀，初始化 WCA 实时查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.wca_live_command_service.handle(event):
            yield result

    @filter.command("wca绑定", alias={"WCA绑定"})
    async def wca_bind(self, event: AstrMessageEvent):
        """绑定 QQ 与 WCAID"""
        if not self.wca_bind_command:
            yield event.plain_result(
                "哎呀，初始化 WCA 绑定出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.wca_bind_command.handle(event):
            yield result

    @filter.command("wcapic", alias={"WCAPIC"})
    async def wcapic_command(self, event: AstrMessageEvent):
        """个人记录图片：\n
        /wcapic [WCAID/姓名]\n
        /wcapic 2026LIHU01 /wcapic 李华
        """
        if not self.wca_pic:
            yield event.plain_result(
                "哎呀，初始化 WCA 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return

        async for result in self.wca_pic.handle(event):
            yield result

    @filter.command("one", alias={"ONE"})
    async def one_command(self, event: AstrMessageEvent):
        """查询 one 平台个人成绩"""
        if not self.one_service:
            yield event.plain_result(
                "哎呀，初始化 one 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.one_service.handle(event):
            yield result

    @filter.command("one绑定", alias={"ONE绑定"})
    async def one_bind(self, event: AstrMessageEvent):
        """绑定 QQ 与 oneID"""
        if not self.one_bind_command:
            yield event.plain_result(
                "哎呀，初始化 one 绑定出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.one_bind_command.handle(event):
            yield result

    @filter.command("pr", alias={"PR"})
    async def pr_command(self, event: AstrMessageEvent):
        """跨平台 PR 查询"""
        if not self.pr_service:
            yield event.plain_result(
                "哎呀，初始化 PR 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.pr_service.handle(event):
            yield result

    @filter.command("prpk", alias={"PRPK"})
    async def prpk_command(self, event: AstrMessageEvent):
        """跨平台 PR PK 查询"""
        if not self.prpk_service:
            yield event.plain_result(
                "哎呀，初始化 PRPK 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.prpk_service.handle(event):
            yield result

    @filter.command("魔友", alias={"最亲密魔友", "wca魔友", "WCA魔友"})
    async def wca_friends_command(self, event: AstrMessageEvent):
        """查询同场参加 WCA 比赛次数最多的选手。"""
        if not self.wca_friends:
            yield event.plain_result("魔友查询还没初始化好，请稍后再试").use_t2i(False)
            return
        async for result in self.wca_friends.handle(event):
            yield result

    @filter.command("宿敌")
    async def wca_nemesis_command(self, event: AstrMessageEvent):
        """宿敌查询：\n
        /宿敌 [WCAID/姓名]\n
        /宿敌 2026LIHU01 /宿敌 李华
        """
        if not self.wca_nemesis:
            yield event.plain_result(
                "哎呀，初始化 WCA 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.wca_nemesis.handle(event):
            yield result

    @filter.command("宿敌ls", alias={"宿敌LS"})
    async def wca_nemesis_list_command(self, event: AstrMessageEvent):
        """宿敌列表查询：\n
        /宿敌ls [WCAID/姓名]\n
        /宿敌ls 2026LIHU01 /宿敌ls 李华
        """
        if not self.wca_nemesis:
            yield event.plain_result(
                "哎呀，初始化 WCA 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.wca_nemesis.handle_list(event):
            yield result

    @filter.command("版本")
    async def wca_version_command(self, event: AstrMessageEvent):
        """数据库版本查询：\n
        /版本
        返回宿敌后端当前使用的数据库导出日期
        """
        if not self.wca_version:
            yield event.plain_result(
                "哎呀，初始化版本查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.wca_version.handle(event):
            yield result

    @filter.command("wcapk", alias={"WCAPK"})
    async def wca_pk_command(self, event: AstrMessageEvent):
        """wcapk:\n
        /wcapk <选手1> <选手2>\n
        填写 WCAID 或姓名（姓名需唯一匹配）
        """
        if not self.wca_pk:
            yield event.plain_result(
                "哎呀，初始化 WCA 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.wca_pk.handle(event):
            yield result

    @filter.command("onepk", alias={"ONEPK"})
    async def one_pk_command(self, event: AstrMessageEvent):
        """onepk:\n
        /onepk <选手1> <选手2>\n
        填写 one 用户名或 ID（姓名需完全匹配）
        """
        if not self.one_pk:
            yield event.plain_result(
                "哎呀，初始化 one 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.one_pk.handle(event):
            yield result

    @filter.command("pktwo", alias={"PKTWO"})
    async def pktwo_command(self, event: AstrMessageEvent):
        """pktwo:\n
        /pktwo <姓名>\n
        /pktwo <WCAID> <oneID>\n
        比较同一选手在 WCA 与 one 两个平台的成绩
        """
        if not self.pktwo_service:
            yield event.plain_result(
                "哎呀，初始化双平台对比出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.pktwo_service.handle(event):
            yield result

    @filter.command("近期比赛")
    async def recent_competitions_command(self, event: AstrMessageEvent):
        """近期比赛查询：\n
        /近期比赛
        列出近期在中国举办的比赛（包含正在和即将要举办的）
        """
        if not self.recent_competitions:
            yield event.plain_result(
                "哎呀，初始化 WCA 查询出错啦，请稍后再试哦！"
            ).use_t2i(False)
            return
        async for result in self.recent_competitions.handle(event):
            yield result

    async def terminate(self):
        """插件销毁"""
        await self.photo_service.close()
        if self.one_client:
            await self.one_client.close()
        return
