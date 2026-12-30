"""Fetch energy (daily, hourly), tariffs and room temperatures into the encrypted store."""

from __future__ import annotations

import logging
import time
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from . import room30
from .api import SCALE_SECONDS, ApiError, IntuisClient, chunk_ranges
from .budget import CallCapReached
from .enedis import CATCH_UP_GAP, day_ranges
from .model import (
    IGNORE,
    Columns,
    Home,
    parse_home_columns,
    parse_homes,
    parse_measure_columns,
    to_local_day,
    total,
)
from .storage import Store

if TYPE_CHECKING:
    from collections.abc import Callable

    from .rattrapage import Tally

log = logging.getLogger(__name__)

DAY = 86400
EARLIEST_YEAR = 2015
# The backend files the same energy under a different measure type depending on the
# era of the installation (seen on a real account):
#   - tariffs set in the app (2025+):  sum_energy_elec$1 / $2 (peak / off-peak), $0 base
#   - before tariffs (2024):           sum_energy_elec
#   - oldest data (2022-2023):         sum_energy_elec_heating (rooms)
#                                       sum_energy_elec_hot_water (water heater module)
# "ALL" fetches every family and keeps, per room and period, the LARGEST value: the
# families describe the same energy, so adding them would count it twice.
TARIFFS = "sum_energy_elec$0,sum_energy_elec$1,sum_energy_elec$2"
TYPE_FAMILIES = (TARIFFS, "sum_energy_elec", "sum_energy_elec_heating", "sum_energy_elec_hot_water")
ALL = "ALL"
MEASURE_TYPES = (TARIFFS, "sum_energy_elec", "sum_energy_elec$0")
STRATEGIES = [("home", ALL)] + [("home", t) for t in MEASURE_TYPES] + [("room", t) for t in MEASURE_TYPES]
# Room temperature (measured) and setpoint, one column each.
TEMPERATURES = "temperature,sp_temperature"
HOURLY_DAYS_BACKFILL = 365
HOURLY_DAYS_SYNC = 4
HOURLY_LATE_DAYS = 30  # a longer stop is caught up by such periods: one refused does not hold the others back
TEMPS_NIGHTS = 30  # nights a refused period (temperatures, hourly energy) is asked again, while the others answer
REFUSED_PER_NIGHT = 2  # a refusal takes up to 5 calls and 150 s (api.py): the other periods wait for the next night
TEMPS_PENDING_DAYS = 365  # longest period noted for an outage; a longer one goes on in the next period
# A month whose days fall short of its total by no more than this is complete (the two scales of the
# same backend agree within rounding and late values). Also the tolerance of the data audit (#532)
# when it compares two scales of one series (collector/audit.py).
MONTH_GAP_WH = 100.0
MONTH_GAP_SHARE = 0.05

Series = dict[str, list[tuple[int, float]]]
ColSeries = dict[str, list[tuple[int, Columns]]]


class Syncer:
    def __init__(self, client: IntuisClient, store: Store, overrides: dict[str, str] | None = None) -> None:
        self.client = client
        self.store = store
        self.overrides = overrides or {}
        self.strategy: tuple[str, str] | None = None
        self.tariff_days = 0
        self.temp_days = 0
        # #1137: the periods whose temperatures were refused, kept in the meta:
        # [begin, end, nights asked again, last of these nights].
        self.temps_pending: list[list] = [list(p) for p in getattr(store, "meta", {}).get("temps_pending") or []]
        # the same for the hourly energy: of the first collection, or left by a stopped one
        self.hourly_pending: list[list] = [list(p) for p in getattr(store, "meta", {}).get("hourly_pending") or []]
        self.last_home: Home | None = None
        self.last_homesdata: dict = {}  # raw, for the module -> room map of the room states (E13)
        self.room30: room30.Stats | None = None  # S-1.26: last 30-min collection (counters)

    def home(self) -> Home:
        self.last_homesdata = self.client.homesdata()
        homes = parse_homes(self.last_homesdata, self.overrides)
        if not homes:
            raise ApiError("Aucune maison trouvée sur ce compte")
        if len(homes) > 1:
            # S-1.16 #264: a count only, never the name of the home (often a family name or an address).
            log.warning("Plusieurs maisons trouvées (%d), seule la première est collectée", len(homes))
        return homes[0]

    # ------------------------------------------------------------ low level
    def _fetch_cols(
        self,
        endpoint: str,
        mtype: str,
        home: Home,
        begin: int,
        end: int,
        scale: str,
        rooms: set[str] | None = None,
        with_modules: bool = True,
    ) -> ColSeries:
        """Per-room points with one column per requested type; water heaters read at module level.
        `rooms` limits the request to these rooms (S-1.26: resume per room)."""
        active = {r.id for r in home.rooms if r.category != IGNORE}
        if rooms is not None:
            active &= rooms
        heaters = {mid: sid for mid, sid in home.water_heaters.items() if sid in active} if with_modules else {}
        ids = [rid for rid in home.api_room_ids() if rid in active]
        out: ColSeries = {rid: [] for rid in ids}
        module_pts: ColSeries = {mid: [] for mid in heaters}
        step = SCALE_SECONDS[scale]
        if rooms is not None and not ids and not heaters:
            return out
        for b, e in chunk_ranges(begin, end, scale):
            if endpoint == "home":
                payload = self.client.home_measure(
                    home.id,
                    home.bridge_id,
                    ids,
                    measure_type=mtype,
                    scale=scale,
                    date_begin=b,
                    date_end=e,
                    module_ids=list(heaters) or None,
                )
                for rid, pts in parse_home_columns(payload, step, "rooms").items():
                    out.setdefault(rid, []).extend(pts)
                for mid, pts in parse_home_columns(payload, step, "modules").items():
                    if mid in module_pts:
                        module_pts[mid].extend(pts)
            else:
                for rid in ids:
                    payload = self.client.room_measure(
                        home.id, rid, measure_type=mtype, scale=scale, date_begin=b, date_end=e
                    )
                    out[rid].extend(parse_measure_columns(payload.get("body", []), step))
        # A water heater shows up at room level (older installations) or only at module
        # level (Aqua Manager): per period, keep the larger of the two, never the sum.
        for mid, pts in module_pts.items():
            sid = heaters[mid]
            merged = {ts: c for ts, c in out.get(sid, [])}
            for ts, c in pts:
                if ts not in merged or total(c) > total(merged[ts]):
                    merged[ts] = c
            out[sid] = sorted(merged.items(), key=lambda p: p[0])
        return out

    def _fetch_with(self, strategy: tuple[str, str], home: Home, begin: int, end: int, scale: str = "1day") -> Series:
        """Totals per room and period: one family, or the max over all families (ALL)."""
        endpoint, mtype = strategy
        if mtype != ALL:
            cols = self._fetch_cols(endpoint, mtype, home, begin, end, scale)
            return {rid: [(ts, total(c)) for ts, c in pts] for rid, pts in cols.items()}

        def key(ts: int) -> object:
            return to_local_day(ts, home.timezone) if scale == "1day" else ts

        best: dict[str, dict[object, tuple[int, float]]] = {}
        for family in TYPE_FAMILIES:
            cols = self._fetch_cols(endpoint, family, home, begin, end, scale)
            nonzero = 0
            for rid, pts in cols.items():
                slots = best.setdefault(rid, {})
                for ts, c in pts:
                    v = total(c)
                    k = key(ts)
                    if k not in slots or v > slots[k][1]:
                        slots[k] = (ts, v)
                    nonzero += bool(v)
                    if family == TARIFFS and scale == "1day" and v:
                        self._store_tariffs(home, rid, ts, c)
            log.info("  %s (%s) : %d points non nuls", family, scale, nonzero)
        return {rid: sorted(slots.values()) for rid, slots in best.items()}

    def _store_tariffs(self, home: Home, rid: str, ts: int, cols: Columns) -> None:
        day = to_local_day(ts, home.timezone)
        values = [round(c or 0.0, 1) for c in (list(cols) + [None, None, None])[:3]]
        self.store.put(day[:4], "tariffs", rid, day, values)
        self.tariff_days += 1

    # ------------------------------------------------------------ strategy
    def detect_strategy(self, home: Home, now: int) -> tuple[str, str]:
        """Pick the first endpoint/type combination that returns non-zero data."""
        if self.strategy:
            return self.strategy
        errors = []
        for strategy in STRATEGIES:
            try:
                data = self._fetch_with(strategy, home, now - 60 * DAY, now)
            except ApiError as err:
                errors.append(f"{strategy}: {err}")
                continue
            if any(v for pts in data.values() for _ts, v in pts):
                log.info("Méthode retenue : %s %s", *strategy)
                self.strategy = strategy
                return strategy
            log.info("Méthode %s %s : aucune donnée", *strategy)
        if len(errors) == len(STRATEGIES):
            raise ApiError("Aucune méthode de mesure ne répond :\n  " + "\n  ".join(errors))
        log.warning("Aucune consommation sur les 60 derniers jours, méthode par défaut")
        self.strategy = STRATEGIES[0]
        return self.strategy

    # ------------------------------------------------------------ merging
    def _merge(self, home: Home, data: Series) -> int:
        """Real daily values; one arriving for a day estimated from the monthly total replaces
        the estimate and clears its flag (#269)."""
        n = 0
        for rid, pts in data.items():
            for ts, wh in pts:
                day = to_local_day(ts, home.timezone)
                if wh or not self._unproven_zero(day[:4], "daily", rid, day):
                    n += self.store.merge_real(rid, day, round(wh, 1))
        return n

    def _unproven_zero(self, doc: str, section: str, rid: str, key: str) -> bool:
        """#1150: a zero over an archived value, on a night when one measure family alone was read (the others
        were refused, see `detect_strategy`): the energy may be filed under another, the value stays."""
        alone = self.strategy is not None and self.strategy[1] != ALL
        return alone and bool(self.store.doc(doc).get(section, {}).get(rid, {}).get(key))

    def _hourly(self, home: Home, strategy: tuple[str, str], begin: int, end: int) -> int | None:
        """Hourly energy, stored per local hour "YYYY-MM-DDTHH". Best effort. None when the request failed."""
        try:
            data = self._fetch_with(strategy, home, begin, end, scale="1hour")
        except ApiError as err:
            log.warning("Données horaires indisponibles : %s", err)
            return None
        tz = ZoneInfo(home.timezone)
        n = 0
        for rid, pts in data.items():
            # When the clocks go back, two UTC hours share the same local hour: it is energy,
            # so they are added, never the second written over the first (#267).
            hours: dict[str, float] = {}
            for ts, wh in pts:
                hour = datetime.fromtimestamp(ts, tz).strftime("%Y-%m-%dT%H")
                hours[hour] = hours.get(hour, 0.0) + wh
            for hour, wh in hours.items():
                if not wh and self._unproven_zero(f"{hour[:4]}.hourly", "hourly", rid, hour):
                    continue
                self.store.put(f"{hour[:4]}.hourly", "hourly", rid, hour, round(wh, 1))
                n += bool(wh)
        log.info("Horaire : %d heures non nulles", n)
        return n

    def _fill_from_monthly(self, home: Home, strategy: tuple[str, str], begin: int, end: int) -> int:
        """Some periods keep monthly totals but lost daily values (seen in 2024). When a
        month's total exceeds the sum of its days, spread the difference over the days
        without data, and mark them as estimated so the app can say so."""
        try:
            data = self._fetch_with(strategy, home, begin, end, scale="1month")
        except ApiError as err:
            log.warning("Totaux mensuels indisponibles : %s", err)
            return 0
        filled = 0
        for rid, pts in data.items():
            for ts, month_wh in pts:
                month = to_local_day(ts, home.timezone)[:7]
                year_daily = self.store.year(int(month[:4])).get(rid, {})
                days = {d: v for d, v in year_daily.items() if d.startswith(month)}
                have = sum(days.values())
                gap = month_wh - have
                if gap <= max(MONTH_GAP_WH, MONTH_GAP_SHARE * month_wh):
                    continue
                # Never before yesterday: today's values are still arriving.
                limit = to_local_day(int(time.time()) - DAY, home.timezone)
                missing = [d for d in _month_days(month) if d <= limit and not days.get(d)]
                if not missing:
                    continue
                share = round(gap / len(missing), 1)
                for d in missing:
                    self.store.merge(rid, d, share)
                    self.store.put(d[:4], "estimated", rid, d, 1)
                filled += len(missing)
                log.info("  %s : %d jours estimés à partir du total mensuel", month, len(missing))
        return filled

    def _temperatures(self, home: Home, begin: int, end: int, missing: bool = False) -> int | None:
        """Daily room temperature and setpoint. Best effort: not every account answers. None when the
        request failed. `missing`: only the days the archive does not have."""
        try:
            cols = self._fetch_cols("home", TEMPERATURES, home, begin, end, "1day")
        except ApiError as err:
            log.info("Températures des pièces indisponibles : %s", str(err)[:120])
            return None
        n = 0
        today = datetime.now(ZoneInfo(home.timezone)).strftime("%Y-%m-%d")
        for rid, pts in cols.items():
            for ts, c in pts:
                measured, setpoint = (list(c) + [None, None])[:2]
                if measured is None:
                    continue
                day = to_local_day(ts, home.timezone)
                if missing and day in self.store.doc(day[:4]).get("temps", {}).get(rid, {}):
                    continue
                sp = None if setpoint is None else round(setpoint, 1)
                self.store.put(day[:4], "temps", rid, day, [round(measured, 1), sp])
                self.store.note_mean(rid, day, today)
                n += 1
        log.info("Températures : %d jours-pièces", n)
        self.temp_days += n
        return n

    # ------------------------------------------------------------ entry points
    def run(self, days: int = 35, backfill: bool = False, save: bool = True) -> list[str]:
        home = self.last_home = self.home()
        now = int(time.time())
        strategy = self.detect_strategy(home, now)
        first = self.store.last_day() is None
        if backfill or first:
            # Only the first collection starts the water heater from scratch. A later backfill
            # writes over the days received and keeps the others: the hourly series is only served
            # for a year and a run stopped by the call cap would leave the heater empty (#1130).
            if first:
                for sid in set(home.water_heaters.values()):
                    self.store.delete_room(sid)
            self._backfill(home, strategy, now)
            hourly = strategy[0] == "home" and self._year_of_hours(home, strategy, now)
            self._room30(home, strategy, now, backfill=True)
        else:
            # Re-download a few weeks: the backend fills values in late (up to a day). After a longer stop
            # of the collection, go on from what the archive holds: neither series leaves a hole.
            begin = _resume(self.store.last_day(), now - days * DAY, home.timezone)
            self._merge(home, self._fetch_with(strategy, home, begin, now))
            answered = self._temperatures(home, begin, now) is not None
            if not answered:
                self._note_outage(begin, now)
            hourly = strategy[0] == "home" and self._recent_hours(home, strategy, now)
            self._room30(home, strategy, now)
            if answered:  # else the source is down: no request, and no night counted
                self._ask_again(home, self.temps_pending, lambda b, e: self._temperatures(home, b, e, missing=True))
        if hourly:
            self._ask_again(home, self.hourly_pending, lambda b, e: self._hourly(home, strategy, b, e))
        return self.save(home) if save else []

    def _year_of_hours(self, home: Home, strategy: tuple[str, str], now: int) -> bool:
        """A backfill (#1190): the usual days, then the year before them noted by periods, as after a stop: in
        one go, a single old day refused lost the whole year, never asked again. False when the usual days were
        refused: they are noted too, and nothing more is asked tonight."""
        usual = now - HOURLY_DAYS_SYNC * DAY
        answered = self._hourly(home, strategy, usual, now) is not None
        self.hourly_pending = []  # the whole year is asked again
        self._note_hours(home, now - HOURLY_DAYS_BACKFILL * DAY, usual if answered else now)
        return answered

    def _note_hours(self, home: Home, begin: int, end: int) -> None:
        """Notes the days from `begin` to `end`, both included, by periods of HOURLY_LATE_DAYS."""
        zone = ZoneInfo(home.timezone)
        day, stop = (datetime.fromtimestamp(ts, zone).date() for ts in (begin, end + DAY))
        while day < stop:  # whole local days: no hour is cut between two periods
            to = min(day + timedelta(days=HOURLY_LATE_DAYS), stop)
            self.hourly_pending.append(
                [int(datetime.combine(d, datetime.min.time(), zone).timestamp()) for d in (day, to)]
            )
            day = to

    def _recent_hours(self, home: Home, strategy: tuple[str, str], now: int) -> bool:
        """The usual days first; those a stopped collection left before them are noted, and asked apart: an old
        day Intuis refuses must not hold the recent ones back. False when the usual days were refused.
        Nothing is noted until a newer day is stored: the next night starts from the same last day."""
        usual = now - HOURLY_DAYS_SYNC * DAY
        # what is noted needs no second note (a first collection whose usual days were refused stored no hour)
        noted = [to_local_day(int(period[1]), home.timezone) for period in self.hourly_pending]
        last = max([self._last_hourly_day() or "", *noted])
        if self._hourly(home, strategy, usual, now) is None:
            return False
        late = max(_resume(last, usual, home.timezone), now - HOURLY_DAYS_BACKFILL * DAY)
        if late < usual and (self._last_hourly_day() or "") > last:
            self._note_hours(home, late, usual)
        return True

    def _last_hourly_day(self) -> str | None:
        """The last day with an hour stored, whatever the room (they are all asked at once)."""
        for year in reversed(self.store.hourly_years()):
            hours = [max(h) for h in self.store.doc(f"{year}.hourly").get("hourly", {}).values() if h]
            if hours:
                return max(hours)[:10]
        return None

    def _note_outage(self, begin: int, end: int) -> None:
        """#1150: the nightly request only covers the last weeks: an outage longer than that would leave
        a hole. The refused days are noted, one period per outage (or year of it), asked again once the
        source answers."""
        if not (self.temp_days or self.store.meta.get("has_temps") or self.temps_pending):
            return  # an account that never served them has nothing to wait for
        for period in self.temps_pending:
            if period[0] <= begin <= period[1] and end - period[0] <= TEMPS_PENDING_DAYS * DAY:
                period[:] = [period[0], end]
                return
        self.temps_pending.append([begin, end])

    def _ask_again(self, home: Home, pending: list[list], ask: Callable[[int, int], int | None]) -> None:
        """#1137: one request per refused period, after the rest of the night. For the temperatures, only
        the days missing are added: the last one of a refused night stops at its hour. A period refused
        TEMPS_NIGHTS nights while the recent days answer is given up (#1150). It goes behind the others, and
        REFUSED_PER_NIGHT refusals end the night (#1190): a year of them would outlast the collection."""
        today = to_local_day(int(time.time()), home.timezone)
        refusals = 0
        try:
            for period in list(pending):
                begin, end, nights, last = [*period, 0, None][:4]
                nights += last != today
                answered = ask(begin, end) is not None
                pending.remove(period)
                if not answered and nights < TEMPS_NIGHTS:
                    pending.append([begin, end, nights, today])
                refusals += not answered
                if refusals >= REFUSED_PER_NIGHT:
                    break
        except CallCapReached:
            log.warning("Jours en retard : plafond d'appels Intuis atteint, reprise à la prochaine collecte")

    def _room30(self, home: Home, strategy: tuple[str, str], now: int, backfill: bool = False) -> None:
        """S-1.26: per-room 30-min energy, temperature and setpoint, history resumed night after
        night (collector/room30.py). Never fatal, and never stops the collection at the Intuis cap."""
        today = datetime.fromtimestamp(now, ZoneInfo(home.timezone)).date()
        try:
            self.room30 = room30.collect(
                self.store, home, self._fetch_cols, strategy[0], today, room30.env_calls(backfill)
            )
        except CallCapReached:
            log.warning("30 min : plafond d'appels Intuis atteint, reprise à la prochaine collecte")

    def save(self, home: Home, extra: dict | None = None) -> list[str]:
        keep = {k: self.store.meta[k] for k in ("weather_source", "has_linky", "has_station") if k in self.store.meta}
        if self.temps_pending:
            keep["temps_pending"] = self.temps_pending
        if self.hourly_pending:
            keep["hourly_pending"] = self.hourly_pending
        progress = self.store.doc(room30.PROGRESS).get("progress", {})
        if progress:  # S-1.26: counters only (rooms whose history is complete, oldest day reached)
            keep["room30_history"] = {
                "rooms": len(progress),
                "done": sum(1 for p in progress.values() if p.get("done")),
                "oldest": min(p.get("to", "9999") for p in progress.values()),
            }
        meta_extra = {
            "has_tariffs": bool(self.tariff_days or self.store.meta.get("has_tariffs")),
            "has_temps": bool(self.temp_days or self.store.meta.get("has_temps")),
            **keep,
            **(extra or {}),
        }
        self.store.update_coverage()
        return self.store.save(
            {"id": home.id, "name": home.name, "timezone": home.timezone},
            keep_gone_rooms(self.store, [asdict(r) for r in home.rooms]),
            meta_extra,
        )

    def _backfill(self, home: Home, strategy: tuple[str, str], now: int) -> None:
        """Walk back one year at a time until two consecutive years return nothing."""
        empty_streak = 0
        end = now
        refused: list[list[int]] = []
        while empty_streak < 2:
            begin = end - 365 * DAY
            if time.gmtime(begin).tm_year < EARLIEST_YEAR:
                break
            data = self._fetch_with(strategy, home, begin, end)
            count = sum(1 for pts in data.values() for _ts, v in pts if v)
            if count:
                empty_streak = 0
                self._merge(home, data)
                if self._temperatures(home, begin, end) is None:
                    refused.append([begin, end])
                self._fill_from_monthly(home, strategy, begin, end)
            else:
                empty_streak += 1
            log.info(
                "Historique %s → %s : %d jours non nuls",
                time.strftime("%Y-%m-%d", time.gmtime(begin)),
                time.strftime("%Y-%m-%d", time.gmtime(end)),
                count,
            )
            end = begin
        self.temps_pending = refused  # a whole backfill asked every period again

    def catch_up(self, home: Home, missing: dict[str, set[str]], kinds: dict[str, str], tally: Tally) -> None:
        """#569: ask Intuis again, at the day scale, the room-days the archive does not have
        (`missing`, from the quality report: neither a value nor an estimate, room not stopped),
        one request per measure family and per run of days, and add them. Only a non-zero value is
        added (a zero may be a placeholder of the backend, merge_real); a day already present —
        real or estimated — is never asked again nor rewritten, and its tariffs neither."""
        endpoint, mtype = self.strategy or self.detect_strategy(home, int(time.time()))
        families = TYPE_FAMILIES if mtype == ALL else (mtype,)
        zone = ZoneInfo(home.timezone)
        missing = {rid: set(days) for rid, days in missing.items() if days and rid in kinds}
        every = sorted({datetime.fromisoformat(d).date() for days in missing.values() for d in days})
        for start, end in day_ranges(every, 1000, gap=CATCH_UP_GAP):
            lo, hi = start.isoformat(), end.isoformat()
            rooms = {rid for rid, days in missing.items() if any(lo <= d < hi for d in days)}
            # the bucket of a local day is stamped at its local midnight: start half a day before
            begin = int(datetime.combine(start, datetime.min.time(), zone).timestamp()) - DAY // 2
            stop = int(datetime.combine(end, datetime.min.time(), zone).timestamp())
            answers = [
                (family, self._fetch_cols(endpoint, family, home, begin, stop, "1day", rooms=rooms))
                for family in families
            ]
            # #569 B1: a day counts as asked only once every family has answered (a cap or an
            # error before that leaves the range uncounted, never « the source gave nothing »)
            for rid in rooms:
                for d in sorted(x for x in missing[rid] if lo <= x < hi):
                    tally.asked(kinds[rid], d, rid)  # #581: which room, for the encrypted meta
            best: dict[tuple[str, str], float] = {}
            tariffs: dict[tuple[str, str], tuple[int, Columns]] = {}
            for family, cols in answers:
                for rid, pts in cols.items():
                    for ts, c in pts:
                        day = to_local_day(ts, home.timezone)
                        if day not in missing.get(rid, ()):
                            continue
                        v = total(c)
                        best[(rid, day)] = max(v, best.get((rid, day), 0.0))
                        if family == TARIFFS and v:  # the same rule as the nightly collection (_fetch_with)
                            tariffs[(rid, day)] = (ts, c)
            for (rid, day), v in sorted(best.items()):
                if v <= 0:
                    continue
                self.store.merge(rid, day, round(v, 1))
                if (rid, day) in tariffs and day not in self.store.doc(day[:4]).get("tariffs", {}).get(rid, {}):
                    self._store_tariffs(home, rid, *tariffs[(rid, day)])
                missing[rid].discard(day)
                tally.added(kinds[rid], day)


def _resume(last: str | None, usual: int, tz: str) -> int:
    """Where a nightly request begins: the usual window, or the day before the last one stored when it is
    older (that day and the one before may have been read incomplete)."""
    if not last:
        return usual
    midnight = datetime.combine(datetime.fromisoformat(last) - timedelta(days=1), datetime.min.time(), ZoneInfo(tz))
    return min(usual, int(midnight.timestamp()))


def _month_days(month: str) -> list[str]:
    y, m = int(month[:4]), int(month[5:7])
    d = datetime(y, m, 1, tzinfo=UTC)
    out = []
    while d.month == m:
        out.append(d.strftime("%Y-%m-%d"))
        d += timedelta(days=1)
    return out


def keep_gone_rooms(store: Store, rooms: list[dict]) -> list[dict]:
    """#440: the rooms of the meta, plus those Intuis no longer lists (radiators taken down and
    dissociated in the Intuis app, room deleted) that still have days in the archive: their entry
    of the previous meta is kept as it was (same id, name and category), so that their history
    stays visible and comparable instead of losing its name. Nothing is requested for them (the
    measure requests follow homesdata), and nothing of the archive is ever deleted here."""
    ids = {r.get("id") for r in rooms}
    with_data = {rid for y in store.years() for rid, days in store.year(y).items() if days}
    gone = [
        r
        for r in store.meta.get("rooms") or []
        if isinstance(r, dict) and r.get("id") not in ids and r.get("id") in with_data
    ]
    return [*rooms, *gone]
