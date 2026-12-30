"""Command line: python -m collector <command>.

discover    Connexion + inventaire de la maison (pièces, modules, catégories)
sync        Récupère les derniers jours (ou tout l'historique au premier lancement)
backfill    Force la récupération de tout l'historique disponible
verify      Déchiffre les données locales et affiche un résumé
comparer SOURCE COPIE  Vérifie qu'une copie de data/ a les mêmes fichiers et totaux (#23), comptes seulement
export-csv  Exporte les données déchiffrées en CSV
demo        Génère des données de démonstration chiffrées (phrase « demo »)
fixtures    Jeux de démo nommés (cas limites) pour les tests E2E, dans web/dist (#353)
restore-backup FICHIER  Restaure dans data/ une sauvegarde chiffrée téléchargée depuis l'appli
import-ha FICHIER  Verse un export Home Assistant (statistiques) dans l'archive chiffrée
snapshot    Relevé horaire de l'état des pièces, chiffré dans un dossier (workflow « Relevé horaire »)
volets      Verse un relevé des volets envoyé par le NAS (workflow « Volets », #200)
meross-diagnostic  Ce que voit le cloud Meross des prises : comptes et codes seulement (#700, workflow Diagnostic)
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import os
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx

from . import redact
from .api import IntuisClient
from .appliances import meta_flag as appliance_note_flag
from .budget import METER, CallCapReached, caps_from_env
from .claude_budget import ENV_FILE, LEDGER, IABlocked, open_ledger, write_alert_file
from .cold import cold_alerts, cold_config, cold_unreadable, letters_moved, write_cold_file
from .config import Settings
from .daynote import meta_flag as day_note_flag
from .errors import SourceError
from .insights import plugs_measured
from .panel import cut_stops
from .programmation import meta_flag as settings_flag
from .questions import meta_flag as questions_flag
from .reglages import HOUSEHOLD_SETTINGS as HOUSEHOLD_SETTINGS  # read by the tests (#641)
from .reglages import (
    LINKY_CONSENT_DAYS,
    Sources,
    _flag,
    _warn,
    electric_panel,
    floor_plan,
    household_setting,
    household_setting_set,
    shared_contract,
    shared_offpeak,
    stopped_config,
    wood_config,
    write_device_file,
    write_refused_file,
    write_renew_file,
)
from .reglages import PLAIN_SUFFIX as PLAIN_SUFFIX  # read by the tests (#641)
from .reglages import ContractError as ContractError  # read by the tests (#641)
from .reglages import parse_contract as parse_contract  # read by the tests (#641)
from .resume import _call_lines, _cold_label, _failure_summary, _job_summary
from .resume import _format_lines as _format_lines  # read by the tests (#641)
from .review import meta_flag as review_flag
from .schema import FormatError
from .standby import write_standby_file
from .storage import Store, meta_extras
from .sync import Syncer
from .tariff import meta_flag as tariff_note_flag
from .texte import nombre
from .unusual import write_unusual_file, yesterday
from .weekly import meta_flag as week_note_flag


def _client(s: Settings) -> IntuisClient:
    s.require("username", "password", "client_id", "client_secret")
    return IntuisClient(s)


def cmd_discover(s: Settings, args: argparse.Namespace) -> None:
    syncer = Syncer(_client(s), store=None, overrides=s.room_categories)  # type: ignore[arg-type]
    raw = syncer.client.homesdata()
    if args.save_raw:
        Path(args.save_raw).write_text(json.dumps(raw, indent=2, ensure_ascii=False))
        print(f"Réponse brute enregistrée dans {args.save_raw} (contient des identifiants : ne pas commiter)")
    home = syncer.home()
    print(f"Maison : {home.name}  (fuseau {home.timezone}, passerelle {'trouvée' if home.bridge_id else 'ABSENTE'})")
    for r in home.rooms:
        print(f"  - {r.name:<28} id={r.id:<14} modules={','.join(r.module_types) or '-':<12} → {r.category}")
    print("\nSi une pièce est mal classée, définir INTUIS_ROOM_CATEGORIES, ex. :")
    print('  INTUIS_ROOM_CATEGORIES={"<id>": "water_heater"}   (valeurs : heating, water_heater, ignore)')


def cmd_diagnose(s: Settings, args: argparse.Namespace) -> None:
    from .diagnose import compatibility_report, history, history_deep, inventory, probe_history, run

    if args.qualite:  # S-1.32 #336: counts read from the encrypted archive, no API call
        cmd_quality(s, args.rapport)
        return
    if args.inventory:  # S-1.19: every configured source, Intuis optional
        has_intuis = all((s.username, s.password, s.client_id, s.client_secret))
        inventory(s, IntuisClient(s) if has_intuis else None)
        return
    client = _client(s)
    if args.report:  # S-10.4 #144: a text to paste into the « Compatibilité » issue template
        print(compatibility_report(client))
        return
    if args.probe_history:
        probe_history(client)
    elif args.history:
        history(client)
        history_deep(client)
    else:
        run(client, status_only=args.status)


def cmd_quality(s: Settings, rapport: str | None = None) -> None:
    """Data-quality report of data/ (counts only, safe for a public log), then the audit of the
    dates and overlaps (#532): counts here, the detail encrypted into `rapport` when given."""
    from .audit import REPORT_NAME, audit, public_lines, write_report
    from .crypto import DecryptError
    from .quality import report, stopped_of

    s.require("passphrase")
    if not (s.data_dir / "keyinfo.json").is_file():
        raise SystemExit("Bilan qualité : aucune archive chiffrée (keyinfo.json absent).")
    try:
        store = Store(s.data_dir, s.passphrase)
        # #346 / #440: a room switched off on purpose is not missing (the secret, else the old
        # plaintext variable #459, else the archive)
        try:
            lines = report(store, stopped_of(store, household_setting("STOPPED_ROOMS_JSON")))
        except ValueError:  # an unreadable day key (#532): the audit below names how many, and where
            lines = ["Bilan qualité : impossible, une date illisible dans l'archive (voir l'audit ci-dessous)."]
    except DecryptError as err:
        raise SystemExit("Bilan qualité : déchiffrement impossible (DATA_PASSPHRASE ?).") from err
    try:
        checked = audit(store)
    except Exception as err:  # noqa: BLE001 - #532: the audit never takes the quality report down with it
        print(
            "\n".join(
                [
                    *lines,
                    "",
                    f"Audit des données (#532) : impossible ({type(err).__name__}) ; le bilan ci-dessus reste valable.",
                ]
            )
        )
        if rapport:
            # #550: the workflow then sends the report as an artifact; say here why there is none,
            # and stop red at this step rather than at the upload, which would not say why.
            raise SystemExit(
                f"Audit des données : impossible ({type(err).__name__}), pas de rapport chiffré "
                f"({REPORT_NAME}) à envoyer ; le bilan qualité ci-dessus reste valable."
            ) from None
        return
    lines += public_lines(checked)
    if rapport:
        write_report(checked, store, Path(rapport))
        lines.append(
            f"Détail chiffré avec la clé des données : {REPORT_NAME} (à ouvrir dans l'appli, État des données)."
        )
    print("\n".join(lines))


def cmd_snapshot(s: Settings, args: argparse.Namespace) -> None:
    """S-13.2: one homestatus request, encrypted into --out. Never writes to data/."""
    from .roomstate import take

    s.require("passphrase")
    store = Store(s.data_dir, s.passphrase)
    # Token + homestatus (+ homesdata before the first collection, + one retry): 4 at most.
    raw = os.environ.get("MAX_CALLS_INTUIS_HOURLY", "").strip()
    METER.reset({"intuis": int(raw) if raw.isdigit() else 4})
    take(_client(s), store, Path(args.out), presence=_flag("ROOM_STATE_PRESENCE"))
    print(f"Relevé chiffré enregistré ({METER.calls.get('intuis', 0)} appels Intuis)")


def _room_states(s: Settings, store: Store, syncer: Syncer, sources: Sources) -> list[str]:
    """S-13.2: hourly snapshots downloaded by the workflow -> daily hours per room. Never fatal.
    Returns rows for the job summary (counts only)."""
    folder = os.environ.get("ROOM_STATE_DIR", "").strip()
    if not folder or syncer.last_home is None:
        return []
    from .roomstate import coverage, merge_snapshots, module_rooms, read_snapshots

    home = syncer.last_home
    try:
        snaps, bad = read_snapshots(Path(folder), s.passphrase) if Path(folder).is_dir() else ([], 0)
        stats = merge_snapshots(
            store,
            snaps,
            home.timezone,
            module_rooms(syncer.last_homesdata, home.water_heaters),
            presence=_flag("ROOM_STATE_PRESENCE"),
        )
    except Exception as err:  # never lose the night's energy data because of this optional step
        sources.failed("releve-horaire", f"agrégation impossible ({type(err).__name__})")
        _warn(f"Relevé horaire non agrégé : {type(err).__name__}")
        return []
    if stats["calls"]:
        METER.calls["intuis-horaire"] = stats["calls"]
    got, expected = coverage(store, datetime.now(ZoneInfo(home.timezone)).date().isoformat())
    note = f"{got} relevés sur {expected} heures (7 derniers jours)"
    if snaps or got:
        sources.ok("releve-horaire", note)
    else:
        sources.failed("releve-horaire", "aucun relevé horaire reçu (workflow « Relevé horaire » actif ?)")
    print(
        f"Relevé horaire : {stats['snapshots']} relevés lus, {stats['added']} ajoutés, "
        f"{stats['duplicates']} déjà comptés, {stats['pending']} du jour en cours, {bad} illisibles ; {note}"
    )
    return [f"| Relevé horaire des pièces | {note} |"]


def _alert_stops(store: Store, rooms: list[dict]) -> list[dict]:
    """The rooms whose silence is expected: declared stopped (#440), or cut at the panel (#1054).
    For the nightly alerts only: `meta.stopped_rooms` keeps the declared ones."""
    panel = electric_panel(store.meta.get("electric_panel"), warn=False)
    return [*(stopped_config(warn=False) or []), *cut_stops(panel, rooms)]


def _devices(store: Store, syncer: Syncer, sources: Sources) -> tuple[list[str], list[str] | None]:
    """v1.5 (#214, #216, #276, #278): one homestatus read → daily status of the Intuis modules,
    firmware changes, gateway restarts and Wi-Fi, Tempo colour of the gateway. Never fatal.
    Returns rows for the job summary and lines for the optional alert issue (counts, module
    types and dates only), None when the modules were not read (#1174: not judged)."""
    from .api import ApiError
    from .devices import boots_since, collect_status
    from .roomstate import module_rooms

    home = syncer.last_home
    if home is None or "intuis" in METER.capped:
        return [], None
    try:
        payload = syncer.client.homestatus(home.id)
        counts = collect_status(
            store,
            syncer.last_homesdata,
            payload,
            home.timezone,
            module_rooms(syncer.last_homesdata, home.water_heaters),
            # #440, #1054: no alert for a room switched off on purpose or cut at the panel
            stopped=_alert_stops(store, [{"id": r.id, "category": r.category} for r in home.rooms]),
        )
    except (ApiError, FormatError, CallCapReached, httpx.HTTPError) as err:
        sources.error("appareils", err)
        _warn(f"État des appareils Intuis non relevé : {redact.safe_message(err)}")
        return [], None
    except Exception as err:  # never lose the night's energy data because of this optional step
        sources.failed("appareils", f"erreur {type(err).__name__}")
        _warn(f"État des appareils Intuis non relevé ({type(err).__name__})")
        return [], None
    boots = boots_since(store, 7, datetime.now(UTC).timestamp(), home.timezone)
    unreachable = nombre(counts["unreachable"], "module injoignable", "modules injoignables")
    note = (
        f"{nombre(counts['modules'], 'module')}, {unreachable}, "
        f"{nombre(counts['firmware'], 'mise à jour de firmware détectée', 'mises à jour de firmware détectées')}, "
        f"passerelle redémarrée {boots} fois (7 j)"
    )
    sources.ok("appareils", note)
    print(f"Appareils Intuis : {note}")
    if counts["unreachable"]:
        _warn(f"{nombre(counts['unreachable'], 'module Intuis injoignable', 'modules Intuis injoignables')}")
    # an answer without a single module says nothing of them either
    return [f"| Appareils Intuis | {note} |"], counts["alerts"] if counts["modules"] else None


def _silent_rooms(store: Store, syncer: Syncer) -> list[str] | None:
    """#346: rooms without a daily reading for 48 h while the others have theirs (alert issue); None
    when it could not be checked."""
    from .devices import silent_rooms

    try:
        home = syncer.last_home
        rooms = [{"id": r.id, "category": r.category} for r in home.rooms] if home else store.meta.get("rooms") or []
        lines = silent_rooms(store, rooms, stopped=_alert_stops(store, rooms))
    except Exception as err:  # optional: never lose the night's data because of it
        _warn(f"Pièces sans relevé non vérifiées ({type(err).__name__})")
        return None
    for line in lines:
        _warn(line)
    return lines


def _weather(s: Settings, store: Store, home, sources: Sources, keep: dict | None = None) -> str | None:
    """Outdoor temperatures: the Netatmo station if configured, else Open-Meteo. Never fatal.
    `keep["station"]` receives the logged-in Station client (inventory, S-1.19)."""
    first = store.first_day()
    if not first:
        return None
    failure = None
    if s.netatmo_client_id and s.netatmo_refresh_token:
        from .station import Station, StationError

        sources.credential("netatmo", s.netatmo_refresh_token)
        try:
            station = Station(
                store,
                s.netatmo_client_id,
                s.netatmo_client_secret,
                s.netatmo_refresh_token,
                noise=_flag("STATION_NOISE"),  # S-11.4 (#220): opt-in, daily noisy hours only
            )
            if keep is not None:
                keep["station"] = station
            station.collect(home.timezone, first)
            from .station import health_note

            sources.ok("netatmo", health_note(station.health))
            _wind(store, home, sources)
            return "netatmo"
        except (StationError, httpx.HTTPError, FormatError, CallCapReached) as err:
            sources.error("netatmo", err)
            failure = redact.safe_message(err)
    if home.latitude is None or home.longitude is None:
        if failure:
            _warn(failure)
        _warn("Coordonnées de la maison inconnues : pas de météo")
        return None
    from .weather import open_meteo, station_provides_outdoor

    # #1068: a fallback is only announced, and reported "ok", when a call is really made.
    if station_provides_outdoor(store.doc("weather")):
        _warn(
            f"{failure or 'Station Netatmo non configurée'} — pas de repli sur Open-Meteo :"
            " les températures extérieures viennent de la station"
        )
        return store.doc("weather").get("source")
    if failure:
        _warn(f"{failure} — repli sur Open-Meteo")
    try:
        open_meteo(store, home.latitude, home.longitude, home.timezone, first)
        sources.ok("open-meteo")
        return store.doc("weather").get("source")
    except (SourceError, httpx.HTTPError, FormatError, CallCapReached) as err:
        # S-1.16 #261: never str() of an httpx error (its URL holds the home's coordinates).
        sources.error("open-meteo", err)
        _warn(f"Météo Open-Meteo indisponible : {redact.safe_message(err)}")
        return store.meta.get("weather_source")


def _wind(store: Store, home, sources: Sources) -> None:
    """S-3.12 (#221): wind and rain from Open-Meteo when the station gives the temperatures (no
    anemometer on the account). Never fatal, never marks the station as failing."""
    if home.latitude is None or home.longitude is None:
        return
    from .weather import open_meteo_wind

    try:
        open_meteo_wind(store, home.latitude, home.longitude, home.timezone, store.first_day() or "")
    except (SourceError, httpx.HTTPError, FormatError, CallCapReached) as err:
        _warn(f"Vent Open-Meteo indisponible : {redact.safe_message(err)}")


def _linky(s: Settings, store: Store, tz: str, sources: Sources) -> None:
    """Daily totals then the 30-min load curve (S-1.11). Never fatal."""
    from .enedis import LinkyError, collect, collect_curve, token_dates

    first = store.first_day() or ""
    sources.credential("linky", s.enedis_token)
    try:
        collect(store, s.enedis_token, s.enedis_prm, first, tz)
        sources.ok("linky")
    except (LinkyError, httpx.HTTPError, FormatError, CallCapReached) as err:
        sources.error("linky", err)
        _warn(redact.safe_message(err))
    except Exception as err:  # noqa: BLE001 - #838: never lose the night (the type only, never the message)
        sources.failed("linky", f"erreur {type(err).__name__}")
        _warn(f"Linky non relevé (erreur {type(err).__name__})")
    issued, expires = token_dates(s.enedis_token)
    sources.expiry("linky", expires, issued, LINKY_CONSENT_DAYS)
    if sources.state["linky"].get("auth_expired") or "linky" in METER.capped:
        return  # same token (or no call left): the curve would fail too
    _linky_index(s, store, tz, first)
    try:
        n = collect_curve(store, s.enedis_token, s.enedis_prm, first, tz)
        has_curve = any(store.doc(f"{y}.linky30").get("curve") for y in store.linky_curve_years())
        note = (
            None
            if n or has_curve
            else ("aucune mesure : activez la collecte de la courbe de charge dans votre espace Enedis")
        )
        sources.ok("linky-30min", note)
    except (LinkyError, httpx.HTTPError, FormatError, CallCapReached) as err:
        # Usually no consent for the load curve: the daily totals are unaffected.
        sources.failed("linky-30min", redact.safe_message(err), err=err)
        _warn(f"{redact.safe_message(err)} — la consommation quotidienne Linky n'est pas affectée")
    except Exception as err:  # noqa: BLE001 - #838: never lose the night (the type only, never the message)
        sources.failed("linky-30min", f"erreur {type(err).__name__}")
        _warn(f"Courbe Linky non relevée (erreur {type(err).__name__})")


def _linky_index(s: Settings, store: Store, tz: str, first: str) -> None:
    """S-1.28 (#277): meter index per rate period. Best effort: never marks Linky as failing."""
    from .enedis import LinkyError, collect_index

    try:
        n = collect_index(store, s.enedis_token, s.enedis_prm, first, tz)
        print(f"Linky : {n} index par cadran")
    except (LinkyError, httpx.HTTPError, FormatError, CallCapReached) as err:
        _warn(f"Index Linky par cadran non relevés : {redact.safe_message(err)}")
    except Exception as err:  # noqa: BLE001 - #838: never lose the night (the type only, never the message)
        _warn(f"Index Linky par cadran non relevés (erreur {type(err).__name__})")


def _solar(store: Store, sources: Sources) -> None:
    """#204 + #356: the solar profile of the location typed in the app (secret HOME_LOCATION_JSON).
    Never fatal; nothing of the location is ever printed (collector/solar.py registers it with
    redact before anything else, and its errors carry no value)."""
    from .solar import LocationError, PvgisError, collect

    raw = os.environ.get("HOME_LOCATION_JSON", "").strip()
    if not raw:
        return
    try:
        sources.ok("pvgis", collect(store, raw))
    except LocationError as err:
        # the reason is a fixed text of the code (never a value of the secret)
        sources.failed("pvgis", f"localisation ignorée ({err})")
        _warn(f"Secret HOME_LOCATION_JSON ignoré ({err}) : pas de profil solaire")
    except (PvgisError, FormatError, CallCapReached) as err:
        sources.error("pvgis", err)
        _warn(f"Profil solaire PVGIS non mis à jour : {redact.safe_message(err)}")


def _shelly(s: Settings, store: Store, tz: str, sources: Sources) -> None:
    """S-1.17: one counter reading per Shelly plug. Never fatal."""
    from .shelly import ShellyError, collect, note

    sources.credential("shelly", s.shelly_auth_key)
    try:
        sources.ok("shelly", note(collect(store, s.shelly_auth_key, s.shelly_server, tz)))
    except (ShellyError, FormatError, CallCapReached) as err:
        sources.error("shelly", err)
        _warn(redact.safe_message(err))
    except Exception as err:  # noqa: BLE001 - #838: never lose the night (the type only, never the message)
        sources.failed("shelly", f"erreur {type(err).__name__}")
        _warn(f"Prises Shelly non lues (erreur {type(err).__name__})")


MEROSS_SILENT_NIGHTS = 3


def _silent_nights(sources: Sources, counts) -> int:
    """V3: nights in a row (days, not runs) when the account has plugs and none gives its history:
    offline, or online and failing (a device without a meter does not count as an answer). Kept in
    the source's state; one history read starts over, and so does a night without a count (#871 L16:
    Meross not reached, no collection)."""
    st = sources.state.setdefault("meross", {})
    if counts.with_history or counts.plugs <= counts.unmetered:
        st.pop("silent", None)
        return 0
    nights, last = st.get("silent", [0, None])
    today = sources.now[:10]
    if last != today:
        yesterday = (date.fromisoformat(today) - timedelta(days=1)).isoformat()
        nights = nights + 1 if last == yesterday else 1
    st["silent"] = [nights, today]
    return nights


def _meross(s: Settings, store: Store, tz: str, sources: Sources) -> str:
    """#701: the finished days of each Meross plug, one login per collection. Never fatal: any failure
    is the source's error in the state of the sources, and the collection goes on. Returns the row of
    the job summary (counts, or the safe message of the failure)."""
    from . import meross

    sources.credential("meross", f"{s.meross_email}\n{s.meross_password}")
    try:
        counts = meross.collect(store, s.meross_email, s.meross_password, tz, s.meross_api_base)
    except (meross.MerossError, FormatError, CallCapReached) as err:
        sources.error("meross", err)
        _warn(redact.safe_message(err))
        return f"| Prises Meross | échec : {redact.safe_message(err)} |"
    except Exception as err:  # noqa: BLE001 - the library may raise anything: never lose the night
        sources.failed("meross", f"erreur {type(err).__name__}")
        _warn(f"Prises Meross non lues ({type(err).__name__})")
        return f"| Prises Meross | échec : erreur {type(err).__name__} |"
    silent = _silent_nights(sources, counts)
    if silent >= MEROSS_SILENT_NIGHTS:
        message = f"aucune prise ne répond depuis {silent} nuits"
        sources.failed("meross", f"Meross : {message}")
        _warn(f"Meross : {message}")
        return f"| Prises Meross | échec : {message} |"
    note = meross.note(counts)
    sources.ok("meross", note)
    return f"| Prises Meross | {note} |"


def _ia(store: Store, key: str, sources: Sources, client=None, day: str | None = None) -> str:
    """#716: the AI step of the night (analysis of the month when due, #720 the explanation of `day`,
    the home's day before, when it is unusual, #721 the appliances of the month when due, #722 the review
    of the latest season or year when due, #727 the answers to the questions of the month the night after
    its analysis, #794 a new tariff, and #793 the week note; else a free
    check of the key). Never fatal. A key
    refused by Anthropic (401, 403, no credit) opens the renewal alert; a transient failure (429, 5xx,
    network) does not. Returns the row of the job summary (no value)."""
    from .claude import key_refused
    from .insights import nightly

    sources.credential("ia", key)  # a new key starts a new lifetime (hash only)
    done: list[str] = []  # the steps ended before a failure (#821): the key answered, the text is kept

    def after(state: str, unchecked: str) -> str:
        """The row's text: what the night did, then the failure; « clé non vérifiée » only when no
        request answered (#821)."""
        return f"clé valide, {', '.join(done)} ; puis {state}" if done else unchecked

    try:
        note = nightly(store, client=client, day=day, done=done)
    except IABlocked as err:
        # #729: a budget cap or the breaker held the request; the night goes on (no amount in the log).
        sources.failed("ia", str(err))
        _warn(f"IA : {err}")
        return f"| IA | {after(str(err), str(err))} |"
    except CallCapReached as err:
        sources.error("ia", err)
        _warn(redact.safe_message(err))
        return f"| IA | {after("plafond d'appels atteint", "clé non vérifiée (plafond d'appels atteint)")} |"
    except Exception as err:  # noqa: BLE001 - never lose a night of data because of the optional AI step
        # S-1.16 #263: the type only (an SDK message may quote the request or the answer).
        refused = key_refused(err)
        sources.failed("ia", f"erreur {type(err).__name__}", auth=refused)
        kind = f"erreur {type(err).__name__}"
        state = after("clé refusée", "clé refusée") if refused else after(kind, f"clé non vérifiée ({kind})")
        _warn(f"IA : {state}")
        return f"| IA | {state} |"
    sources.ok("ia", note)
    print(f"IA : {note}")
    return f"| IA | {note} |"


def cmd_sync(s: Settings, args: argparse.Namespace, backfill: bool = False) -> None:
    s.require("passphrase")
    store = Store(s.data_dir, s.passphrase)
    syncer = Syncer(_client(s), store, s.room_categories)
    sources = Sources(store.meta.get("sources"))
    # S-1.14: a backfill stopped by the call cap goes on at the next collection.
    backfill = backfill or bool(store.meta.get("backfill_pending"))
    first_run = backfill or store.last_day() is None
    METER.reset(caps_from_env(backfill=first_run))
    open_ledger(store)  # #729: spending so far (#1185: of a night not saved too), caps, rearming (IA_REARMER)
    pending = False
    try:
        syncer.run(days=args.days, backfill=backfill, save=False)
        sources.ok("intuis")
    except CallCapReached as err:
        if syncer.last_home is None:
            _failure_summary(err)
            raise
        # Clean stop: keep what was fetched, resume tomorrow.
        sources.error("intuis", err)
        _warn(redact.safe_message(err))
        pending = first_run
    except Exception as err:
        sources.failed("intuis", redact.safe_message(err), err=err)
        _failure_summary(err)
        raise
    home = syncer.last_home
    kept: dict = {}
    source = _weather(s, store, home, sources, kept)
    extra = {"weather_source": source} if source else {}
    if s.enedis_token and s.enedis_prm and store.first_day():
        _linky(s, store, home.timezone, sources)
    if s.shelly_auth_key and s.shelly_server:
        _shelly(s, store, home.timezone, sources)
    meross_rows = []
    if s.meross_email and s.meross_password:
        meross_rows.append(_meross(s, store, home.timezone, sources))
    catch_up, catch_up_doc = _catch_up(s, store, syncer, kept) if _flag("RATTRAPAGE") else ([], None)
    _solar(store, sources)
    rs_rows = _room_states(s, store, syncer, sources)
    dev_rows, unreachable = _devices(store, syncer, sources)
    dev_alerts = list(unreachable or [])
    rs_rows += dev_rows + meross_rows
    station_note = sources.state.get("netatmo", {}).get("note") if s.netatmo_refresh_token else None
    if station_note and "pile" in station_note:
        # one line per count: a module silent no more does not make the low battery new (#1190)
        dev_alerts += [f"Station Netatmo : {part}" for part in station_note.split(" ; ")]
    silent = _silent_rooms(store, syncer)
    dev_alerts += silent or []
    write_device_file(dev_alerts, judged=unreachable is not None and silent is not None)
    intuis_contract = _intuis_contract(syncer)
    if intuis_contract:
        extra["intuis_contract"] = intuis_contract
    if store.doc("roomstate").get("rooms"):
        extra["has_roomstate"] = True
    if store.doc("linky").get("daily"):
        extra["has_linky"] = True
    if plugs_measured(store, "shelly"):  # #821: the rule `plug_series` reads, one place
        extra["has_shelly"] = True
    if plugs_measured(store, "meross"):
        extra["has_meross"] = True  # #701: the app reads meross.enc.json only when it has days
    if store.doc("ha").get("daily"):
        extra["has_ha"] = True
    if store.doc("station").get("daily"):
        extra["has_station"] = True
    if store.doc("solar").get("roofs"):
        extra["has_solar"] = True  # #356: the profile itself stays in solar.enc.json
    # #794: read before the AI step, so that a tariff changed today is explained this very night
    for key, value in (
        ("contract", shared_contract(store.meta.get("contract"))),
        ("offpeak", shared_offpeak(store.meta.get("offpeak"))),
    ):
        store.meta.pop(key, None)
        if value:
            store.meta[key] = extra[key] = value  # encrypted meta only, never a line of the log
    ia_key = os.environ.get("ANTHROPIC_API_KEY")
    if ia_key:
        day = yesterday(datetime.now(ZoneInfo(home.timezone)).date())  # #720: the day #725 judges
        rs_rows.append(_ia(store, ia_key, sources, day=day))
    extra.update(day_note_flag(store))  # #720: the app reads daynotes.enc.json only when it has texts
    extra.update(appliance_note_flag(store))  # #721: electromenager.enc.json, read only when it has a text
    extra.update(review_flag(store))  # #722: bilan.enc.json, read only when it has a text
    extra.update(questions_flag(store))  # #727: questions-ia.enc.json, read only when it has an answer
    extra.update(settings_flag(store))  # #792: reglages-ia.enc.json, read only when it has a proposal
    extra.update(tariff_note_flag(store))  # #794: tarif.enc.json, read only when it has a text
    extra.update(week_note_flag(store))  # #793: semaine.enc.json, read only when it has a text
    if store.meta.get("ia_budget") or LEDGER.state["days"] or LEDGER.state.get("breaker"):
        # #729: encrypted meta only; the log and the issue get counts
        extra["ia_budget"] = LEDGER.snapshot(configured=bool(ia_key))
    write_alert_file(LEDGER.alert_lines(), configured=bool(ia_key))
    sources.forget_removed()
    extra["sources"] = sources.state
    _note_failures(store, sources, home.timezone)
    if pending:
        extra["backfill_pending"] = True
    if catch_up_doc or store.meta.get("catch_up"):
        extra["catch_up"] = catch_up_doc or store.meta["catch_up"]  # #569: kept from night to night
    plan = floor_plan(store.meta.get("floor_plan"))
    if plan:
        extra["floor_plan"] = plan  # #202: encrypted meta only, never a line of the log
    panel = electric_panel(store.meta.get("electric_panel"))
    if panel:
        extra["electric_panel"] = panel  # #1054: encrypted meta only, too
    alerts = sources.alerts()
    for alert in alerts:
        _warn(alert)
    write_renew_file(alerts)
    # S-12.5: prolonged cold in the rooms chosen (repository secret, #497), pseudonyms only.
    stopped = stopped_config()
    if stopped or household_setting_set("STOPPED_ROOMS_JSON"):
        extra["stopped_rooms"] = stopped  # #346: shown by the app, set from ⚙ Mon logement
    wood = wood_config()
    if wood is not None or household_setting_set("WOOD_JSON"):
        extra["wood"] = wood or {"purchases": []}  # #366: the stove's wood, set from ⚙ Mon logement
    fires = _stove_fires(store, home, stopped)
    if fires:
        extra["stove_fires"] = fires  # #469: encrypted meta only, never a line of the log
    cold_raw = household_setting("COLD_ALERT_JSON")
    cold = cold_config(cold_raw, _warn)
    unreadable = cold_unreadable(cold_raw)
    # the rooms the letters of the open issue name: kept while the setting cannot be read (#1190)
    before = store.meta.get("cold_alert") or store.meta.get("cold_alert_before")
    if cold:
        extra["cold_alert"] = cold
    elif unreadable and before:
        extra["cold_alert_before"] = before
    stops = _alert_stops(store, [{"id": r.id, "category": r.category} for r in home.rooms])
    cold_lines, cold_counts, cold_silent = cold_alerts(store, cold, stopped=stops)
    moved = letters_moved(before, cold)
    write_cold_file(cold_lines, cold_counts, cold_silent, unreadable=unreadable, moved=moved)
    changed = syncer.save(home, extra)
    write_refused_file(store.refused)
    write_unusual_file(_unusual_yesterday(store, home.timezone))
    write_standby_file(_standby_drift(store, home.timezone))
    print("Fichiers modifiés : " + (", ".join(changed) if changed else "aucun"))
    print(f"Couverture : {store.first_day()} → {store.last_day()}")
    for line in _call_lines():
        print(line)
    print(_cold_label(cold, cold_counts))
    for line in catch_up:
        print(line)
    _job_summary(store, syncer, changed, rs_rows)
    if _flag("STATION_INVENTORY"):
        _station_inventory(kept.get("station"))


def _unusual_yesterday(store: Store, tz: str, today: date | None = None) -> str | None:
    """#725: the home's day before, when it is unusual (collector/unusual.py), else None. After the
    save, so the rooms of the meta are those of this night. Never fatal: the alert is optional."""
    from .unusual import unusual_day

    try:
        day = yesterday(today or datetime.now(ZoneInfo(tz)).date())
        found = unusual_day(store, day)
    except Exception as err:  # noqa: BLE001 - never lose a night of data because of the alert
        _warn(f"Jour inhabituel non évalué (erreur {type(err).__name__})")
        return None
    print("Veille : jour inhabituel" if found else "Veille : jour ordinaire ou non jugé")
    return day if found else None


def _standby_drift(store: Store, tz: str, today: date | None = None) -> dict | None:
    """#724: the standby of the last nights against the 30 days before (collector/standby.py), None
    when not judged (no Linky curve, a night missing). Never fatal, never a value in the log."""
    from .standby import store_drift

    try:
        found = store_drift(store, tz, today or datetime.now(ZoneInfo(tz)).date())
    except Exception as err:  # noqa: BLE001 - never lose a night of data because of the alert
        _warn(f"Veille non évaluée (erreur {type(err).__name__})")
        return None
    if found is None:
        print("Veille : dérive non jugée")
    else:
        print("Veille : en hausse" if found["drifting"] else "Veille : stable")
    return found


def _catch_up(s: Settings, store: Store, syncer: Syncer, kept: dict) -> tuple[list[str], dict | None]:
    """#569: case « rattrapage » of the collection: add the missing days each source still keeps,
    never a present one (collector/rattrapage.py). Returns the public lines (counts only) and the
    new meta["catch_up"] (what was asked and given back, per series and month)."""
    from .quality import stopped_of
    from .rattrapage import meta_doc, public_lines, run

    if syncer.last_home is None:
        return [], None
    linky = (s.enedis_token, s.enedis_prm) if s.enedis_token and s.enedis_prm else None
    today = datetime.now(ZoneInfo(syncer.last_home.timezone)).date().isoformat()
    try:
        # #346: a room switched off on purpose has no missing day (the secret, else the archive)
        stopped = stopped_of(store, household_setting("STOPPED_ROOMS_JSON", warn=False))
        tally = run(store, syncer, syncer.last_home, stopped, kept.get("station"), linky, today)
    except Exception as err:  # noqa: BLE001 - #569 C1: never lose the night's data because of the catch-up
        # the type only (S-1.16), as for the AI step; what was added before stays, the meta is unchanged
        _warn(f"Rattrapage interrompu ({type(err).__name__})")
        return [f"Rattrapage des jours manquants (#569) : interrompu ({type(err).__name__}), rien n'est compté."], None
    return public_lines(tally), meta_doc(store.meta.get("catch_up"), tally, today)


def _stove_fires(store: Store, home, stopped: list[dict]) -> dict | None:
    """#469: the evenings the stove burnt, read in the per-room half hours (collector/stove.py);
    None without half hours. Every heated room may witness but those switched off on purpose."""
    from .model import HEATING
    from .stove import detect_fires, room30_of

    if home is None:
        return None
    try:
        r30 = room30_of(store)
        if not r30:
            return None
        off = {s["room"] for s in stopped}
        candidates = [r.id for r in home.rooms if r.category == HEATING and r.id not in off]
        outdoor = store.doc("weather").get("outdoor", {}) or {}
        return detect_fires(r30, candidates, outdoor, home.latitude, home.longitude, home.timezone)
    except Exception as err:  # optional: never lose the night's data because of it
        _warn(f"Flambées du poêle non lues ({type(err).__name__})")  # the type only, no value
        return None


def _note_failures(store: Store, sources: Sources, tz: str) -> None:
    """#280: the sources that failed tonight, kept per day for the incident log (names of
    sources only). Never fatal."""
    from .devices import note_failures

    try:
        note_failures(store, sources.state, sources.now, tz)
    except Exception as err:  # the journal is a convenience, never a reason to lose the night
        _warn(f"Journal des incidents non mis à jour ({type(err).__name__})")


def _intuis_contract(syncer: Syncer) -> dict | None:
    """#278: tariff option and power known by the Intuis app (encrypted meta, never printed)."""
    from .devices import intuis_contract

    try:
        return intuis_contract(syncer.last_homesdata)
    except Exception:  # optional: an unexpected shape never stops the collection
        return None


def _station_inventory(station) -> None:
    """S-1.19: inventory of the Netatmo station, after the collection, with the ACCESS token the
    collection already obtained. No new login: the rotating refresh token was renewed (and saved,
    then committed by the workflow) by the collection itself. Names and counts only; never fatal."""
    from .diagnose import inventory_station

    if station is None or not station.access:
        print("Inventaire de la station : ignoré (station non configurée ou collecte de la station en échec)")
        return
    try:
        inventory_station(station.access, http=station.http)
    except Exception as err:  # optional diagnostic: never fails the collection, never echoes a message
        print(f"Inventaire de la station : interrompu ({type(err).__name__})")


def cmd_insights(s: Settings, args: argparse.Namespace) -> None:
    from .insights import generate

    s.require("passphrase")
    store = Store(s.data_dir, s.passphrase)
    open_ledger(store)  # #729: the same caps and breaker as the collection
    before = json.dumps(LEDGER.state, sort_keys=True)
    written = False
    try:
        written = generate(store, force=args.force)
    finally:  # the spending is kept even when the analysis is refused or blocked
        if written or json.dumps(LEDGER.state, sort_keys=True) != before:
            kept = meta_extras(store.meta)
            kept["ia_budget"] = LEDGER.snapshot()
            store.save(store.meta.get("home", {}), store.meta.get("rooms", []), kept)
    if written:
        print(store.doc("insights")["markdown"])


def cmd_import_ha(s: Settings, args: argparse.Namespace) -> None:
    """S-1.18: Home Assistant export → daily aggregates in data/ha.enc.json (counts printed only)."""
    from .homeassistant import ImportFormatError, import_file

    s.require("passphrase")
    store = Store(s.data_dir, s.passphrase)
    if not store.meta:
        raise SystemExit("Aucune donnée dans data/ : lancez d'abord une collecte.")
    tz = store.meta.get("home", {}).get("timezone") or "Europe/Paris"
    try:
        counts = import_file(store, Path(args.file), tz)
    except (ImportFormatError, UnicodeDecodeError, OSError) as err:
        why = str(err) if isinstance(err, ImportFormatError) else type(err).__name__
        raise SystemExit(f"Import refusé : {why}") from None
    print(f"{counts['sensors']} capteurs, {counts['days']} jours agrégés, {counts['skipped']} sans jour complet.")
    if counts.get("partial_kept"):
        print(f"{counts['partial_kept']} jours incomplets ignorés : la valeur déjà importée est conservée.")
    if args.dry_run or not counts["sensors"]:
        print("Rien n'est écrit.")
        return
    sources = Sources(store.meta.get("sources"))
    sources.ok("home-assistant", f"import manuel : {counts['sensors']} capteurs")
    keep = meta_extras(store.meta)
    changed = store.save(
        store.meta.get("home", {}), store.meta.get("rooms", []), {**keep, "has_ha": True, "sources": sources.state}
    )
    print("Fichiers modifiés : " + (", ".join(changed) if changed else "aucun"))
    print("Contrôle puis commit de data/ (fichiers chiffrés uniquement).")


def cmd_rekey(s: Settings, args: argparse.Namespace) -> None:
    from .crypto import Kdf
    from .rekey import default_backup, rekey, strength_bits, verdict

    s.require("passphrase")
    kdf = {"argon2id": Kdf.argon2id(), "pbkdf2": Kdf.pbkdf2(), None: None}[args.kdf]
    new = os.environ.get("NEW_DATA_PASSPHRASE", "")
    if not new and kdf is None:
        raise SystemExit("Variable manquante : NEW_DATA_PASSPHRASE (ou --kdf pour ne changer que la dérivation)")
    if new:
        bits = strength_bits(new)
        print(f"Robustesse estimée de la nouvelle phrase : {bits:.0f} bits — {verdict(bits)}")
        if bits < 50 and not args.force:
            raise SystemExit("Phrase trop faible : choisissez-en une plus longue (ou --force).")
    backup = Path(args.sauvegarde) if args.sauvegarde else default_backup(s.data_dir)
    kept = os.environ.get(ENV_FILE, "").strip()  # #1190: the spending of a night not saved, sealed with the old key
    files = rekey(s.data_dir, s.passphrase, new or s.passphrase, kdf, backup, Path(kept) if kept else None)
    # Counts only: the totals compared stay out of the (public) log.
    print(f"{len(files)} fichiers rechiffrés, relus et totaux identiques. Copie d'avant : {backup}/")
    if new:
        print("Mettez maintenant la nouvelle phrase dans le secret DATA_PASSPHRASE.")


def cmd_compare(s: Settings, args: argparse.Namespace) -> None:
    from .compare import compare_before, compare_dirs

    s.require("passphrase")
    files, years = compare_dirs(Path(args.source), Path(args.copie), s.passphrase)
    # Counts only: the log is public (#23).
    print(f"{files} fichiers déchiffrés et identiques, totaux identiques sur {years} années.")
    if getattr(args, "avant", None):
        changed = compare_before(Path(args.avant), Path(args.copie), s.passphrase)
        print(f"Destination d'avant : aucun fichier perdu, {changed} années aux totaux changés par la copie.")


def cmd_strength(s: Settings, args: argparse.Namespace) -> None:
    from .rekey import strength_bits, verdict

    s.require("passphrase")
    bits = strength_bits(s.passphrase)
    print(f"Robustesse estimée : {bits:.0f} bits — {verdict(bits)}")


def cmd_verify(s: Settings, args: argparse.Namespace) -> None:
    s.require("passphrase")
    store = Store(s.data_dir, s.passphrase)
    print(f"Maison : {store.meta.get('home', {}).get('name')}  — mise à jour {store.meta.get('updated')}")
    lines = verify_lines(store.totals())
    old = verify_lines({y: c for y, c in store.file_totals().items() if c})
    for line in lines:
        print(line)
    # Compared as printed (kWh): the two totals add the same tenths of Wh in another order, and
    # floats differ in their last bits even without such a day (revue de fin de v2.3).
    if lines != old:
        # #550: some day is in two year files or in the file of another year (audit: deux-fichiers,
        # mauvais-fichier). The lines above count it as the app does; these are what verify
        # printed before, to compare with a figure noted then.
        print("  Un jour dans deux fichiers d'année (ou dans le fichier d'une autre année) : compté une fois,")
        print("  dans l'année du jour, comme l'appli. Totaux fichier par fichier (verify avant la v2.3) :")
        for line in old:
            print("  " + line)


def verify_lines(totals: dict[int, dict[str, float]]) -> list[str]:
    """One line per year: Wh per category, in kWh."""
    lines = []
    for y, cats in totals.items():
        lines.append(f"  {y} : " + ", ".join(f"{c} {v / 1000:.0f} kWh" for c, v in sorted(cats.items())))
    return lines


def csv_text(value: str) -> str:
    """Text cell neutralised against spreadsheet formulas (#235, same rule as web/src/csv.ts)."""
    return f"'{value}" if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


def cmd_export(s: Settings, args: argparse.Namespace) -> None:
    s.require("passphrase")
    store = Store(s.data_dir, s.passphrase)
    rooms = {r["id"]: r for r in store.meta.get("rooms", [])}
    rows = [["date", "piece", "categorie", "kwh"]]
    # #550: a day in two year files is one line, the value of the file of its own year (as the app)
    cells = sorted((day[:4], rid, day, wh) for rid, days in store.daily().items() for day, wh in days.items())
    for _, rid, day, wh in cells:
        room = rooms.get(rid, {"name": rid, "category": "?"})
        rows.append([day, csv_text(room["name"]), room["category"], f"{wh / 1000:.3f}".replace(".", ",")])
    if args.output == "-":
        csv.writer(sys.stdout, delimiter=";").writerows(rows)
    else:
        with open(args.output, "w", newline="", encoding="utf-8") as fh:
            csv.writer(fh, delimiter=";").writerows(rows)


def cmd_restore_backup(s: Settings, args: argparse.Namespace) -> None:
    from .backup import BackupError, leftovers, missing_months, read_bundle, restore, set_aside_dir

    s.require("passphrase")
    try:
        created = read_bundle(Path(args.file)).get("created", "?")
        kept, stale, newer = leftovers(Path(args.file), s.data_dir)  # before the restore moves them
        names = restore(Path(args.file), s.data_dir, s.passphrase, dry_run=args.dry_run)
        missing = missing_months(Path(args.file), s.passphrase)
    except BackupError as err:
        raise SystemExit(f"Restauration refusée : {err}") from err
    verb = "seraient écrits" if args.dry_run else "écrits"
    print(f"Sauvegarde du {created} : {len(names)} fichiers vérifiés avec DATA_PASSPHRASE, {verb} dans {s.data_dir}/")
    for name in names:
        print(f"  {name}")
    if kept:
        print(f"Absents de la sauvegarde, laissés dans {s.data_dir}/ : {', '.join(kept)}")
    aside = set_aside_dir(s.data_dir)
    moved = "seraient déplacés" if args.dry_run else "déplacés"
    if stale:
        print(f"Absents de la sauvegarde et illisibles avec sa clé, {moved} dans {aside}/ : {', '.join(stale)}")
    if newer:
        print(f"Mois plus récents que la sauvegarde ou oubliés par elle, {moved} dans {aside}/ : {', '.join(newer)}")
    if missing:
        print(f"Sauvegarde incomplète, mois annoncés mais absents, non restaurés : {', '.join(missing)}")
    if not args.dry_run:
        print("Contrôle : python -m collector verify (mêmes totaux que dans l'appli).")


def cmd_demo(s: Settings, args: argparse.Namespace) -> None:
    from .demo import generate

    out = Path(args.output)
    for f in out.glob("*.json"):
        f.unlink()
    today = date.fromisoformat(args.today) if args.today else None
    print("Fichiers : " + ", ".join(generate(out, args.passphrase, today=today)))


def cmd_fixtures(s: Settings, args: argparse.Namespace) -> None:
    from .fixtures import build

    today = date.fromisoformat(args.today) if args.today else None
    print("Fixtures : " + ", ".join(build(Path(args.output), args.names, today=today)))


def cmd_volets(s: Settings, args: argparse.Namespace) -> None:
    """#200: one day of shutter readings sent by the NAS (workflow « Volets »)."""
    from .volets import VoletsError, receive

    s.require("passphrase")
    secret = os.environ.get("VOLETS_PRIVATE_KEY", "")
    redact.register(secret)
    store = Store(s.data_dir, s.passphrase)
    tz = store.meta.get("home", {}).get("timezone") or "Europe/Paris"
    cert = Path(args.certificat) if args.certificat else None
    try:
        summary, rec = receive(
            store,
            os.environ.get("VOLETS_JOUR", ""),
            os.environ.get("VOLETS_JOURNAL", ""),
            os.environ.get("VOLETS_ERREUR", ""),
            secret,
            cert,
            tz,
        )
    except VoletsError as err:
        raise SystemExit(f"::error::Relevé des volets refusé, rien n'est enregistré : {err}") from err
    print(summary)
    # A failure reported by the NAS is saved, then made visible: the workflow fails after the commit.
    if rec.get("err") and args.alerte:
        Path(args.alerte).write_text(summary + "\n", encoding="utf-8")


def cmd_meross_diagnostic(s: Settings, args: argparse.Namespace) -> None:
    """#700: one login to the Meross cloud, a report of counts and codes; nothing written in data/,
    no DATA_PASSPHRASE. The library meross_iot is optional (requirements-meross.txt, D107)."""
    from .meross_diag import run

    print(run(s.meross_email, s.meross_password, s.meross_api_base))


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(
        prog="collector", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument("-v", "--verbose", action="store_true")
    sub = p.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("discover")
    d.add_argument("--save-raw", metavar="FICHIER")
    dg = sub.add_parser("diagnose", help="diagnostic anonyme (sans noms ni valeurs)")
    dg.add_argument("--history", action="store_true", help="profondeur d'historique par échelle")
    dg.add_argument("--status", action="store_true", help="seulement les noms des champs de homestatus")
    dg.add_argument(
        "--probe-history", action="store_true", help="types de mesure candidats pour l'historique des fenêtres (S-13.1)"
    )
    dg.add_argument(
        "--inventory",
        action="store_true",
        help="inventaire des champs, types de mesure, échelles et profondeur par source (S-1.19)",
    )
    dg.add_argument(
        "--report",
        action="store_true",
        help="rapport de compatibilité anonyme, à coller dans le gabarit d'issue « Compatibilité » (S-10.4)",
    )
    dg.add_argument(
        "--qualite",
        action="store_true",
        help="bilan qualité de l'archive chiffrée, par mois : nombres seulement (S-1.32, DATA_PASSPHRASE)",
    )
    dg.add_argument(
        "--rapport",
        metavar="DOSSIER",
        help="avec --qualite : écrit le détail de l'audit (#532), chiffré avec la clé des données, dans ce dossier",
    )
    sn = sub.add_parser("snapshot", help="relevé horaire chiffré de l'état des pièces (S-13.2)")
    sn.add_argument("--out", required=True, metavar="DOSSIER")
    for name in ("sync", "backfill"):
        sp = sub.add_parser(name)
        sp.add_argument("--days", type=int, default=35, help="jours re-téléchargés à chaque sync (défaut 35)")
    vo = sub.add_parser("volets", help="verser un relevé des volets envoyé par le NAS (#200, workflow Volets)")
    vo.add_argument("--certificat", default="scripts/nas/volets-certificat.pem", metavar="FICHIER")
    vo.add_argument("--alerte", metavar="FICHIER", help="écrit ici le message quand le NAS signale un échec")
    sub.add_parser(
        "meross-diagnostic",
        help="prises Meross : ce que voit le cloud, comptes et codes seulement (#700, MEROSS_EMAIL / MEROSS_PASSWORD)",
    )
    sub.add_parser("verify")
    rk = sub.add_parser("rekey", help="changer la phrase de passe (NEW_DATA_PASSPHRASE) ou la dérivation (--kdf)")
    rk.add_argument("--force", action="store_true")
    rk.add_argument("--kdf", choices=["argon2id", "pbkdf2"], help="nouvelle dérivation (#139), défaut : inchangée")
    rk.add_argument("--sauvegarde", metavar="DOSSIER", help="copie des fichiers d'avant (défaut : data-avant-rekey/)")
    cp = sub.add_parser("comparer", help="vérifier qu'une copie de data/ a les mêmes fichiers et totaux (#23)")
    cp.add_argument("source", metavar="SOURCE")
    cp.add_argument("copie", metavar="COPIE")
    cp.add_argument("--avant", metavar="DOSSIER", help="data/ de la destination avant la copie : aucun fichier perdu")
    sub.add_parser("strength", help="robustesse estimée de DATA_PASSPHRASE")
    ins = sub.add_parser("insights", help="analyse du mois rédigée par Claude (ANTHROPIC_API_KEY)")
    ins.add_argument("--force", action="store_true")
    e = sub.add_parser("export-csv")
    e.add_argument("-o", "--output", default="-")
    rb = sub.add_parser("restore-backup", help="restaurer une sauvegarde chiffrée téléchargée depuis l'appli")
    rb.add_argument("file", metavar="FICHIER")
    rb.add_argument("--dry-run", action="store_true", help="vérifier sans rien écrire")
    ih = sub.add_parser("import-ha", help="verser un export Home Assistant dans l'archive chiffrée")
    ih.add_argument("file", metavar="FICHIER")
    ih.add_argument("--dry-run", action="store_true", help="vérifier sans rien écrire")
    dm = sub.add_parser("demo")
    dm.add_argument("-o", "--output", default="web/public/demo")
    dm.add_argument("--passphrase", default="demo")
    dm.add_argument("--today", help="AAAA-MM-JJ : regénérer la démo comme ce jour-là (données jusqu'à la veille)")
    fx = sub.add_parser("fixtures", help="jeux de démo nommés pour les tests E2E (#353), jamais publiés")
    fx.add_argument("-o", "--output", default="web/dist/demo-fixtures")
    fx.add_argument("names", nargs="*", metavar="NOM")
    fx.add_argument("--today", help="AAAA-MM-JJ : les fixtures comme ce jour-là (données jusqu'à la veille)")
    nf = sub.add_parser("notifier", help="notifications Web Push des alertes de la nuit (#800, VAPID_PRIVATE_KEY)")
    nf.add_argument("--essai", action="store_true", help="une notification d'essai au lieu des alertes")
    nf.add_argument("--emplacement", default="", metavar="N", help="avec --essai : ce seul appareil (vide : tous)")
    args = p.parse_args(argv)
    # S-1.16: defence in depth for the public logs (every log record, uncaught exceptions and,
    # in GitHub Actions, stdout / stderr are redacted). The first defence is errors.SourceError.
    redact.install()
    logging.basicConfig(level=logging.INFO if args.verbose else logging.WARNING, format="%(levelname)s %(message)s")
    # httpx logs each request URL at INFO: query strings (Shelly key, Linky PRM, coordinates) stay
    # out of public logs.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    s = Settings.from_env()
    redact.register(*s.secret_values())
    if args.cmd == "notifier":
        from . import push

        return push.notify(trial=args.essai, only=int(args.emplacement) if args.emplacement.strip().isdigit() else None)
    {
        "discover": cmd_discover,
        "diagnose": cmd_diagnose,
        "sync": cmd_sync,
        "backfill": lambda s, a: cmd_sync(s, a, backfill=True),
        "verify": cmd_verify,
        "rekey": cmd_rekey,
        "comparer": cmd_compare,
        "strength": cmd_strength,
        "insights": cmd_insights,
        "export-csv": cmd_export,
        "demo": cmd_demo,
        "fixtures": cmd_fixtures,
        "restore-backup": cmd_restore_backup,
        "import-ha": cmd_import_ha,
        "snapshot": cmd_snapshot,
        "volets": cmd_volets,
        "meross-diagnostic": cmd_meross_diagnostic,
    }[args.cmd](s, args)


if __name__ == "__main__":
    main()
